import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

// Execute the production EM_JS boundary; no browser/game or network is started.
const source=readFileSync(new URL('../platform/web/netplay/BrowserPeerBridge.inc',import.meta.url),'utf8');
const start=source.indexOf('EM_JS(int, eagler_peer_connect,'),begin=source.indexOf('{',start);
const end=source.indexOf('\n});',begin);
assert(start>=0&&end>begin);

function fixture({route='rtc',stageHistory=1}={}){
  const sockets=[],sent=[];
  class Socket {
    static OPEN=1;static CONNECTING=0;static CLOSING=2;
    constructor(url){this.url=url;this.readyState=1;this.closes=[];sockets.push(this);}
    send(value){if(typeof value==='string')sent.push(JSON.parse(value));}
    close(code,reason){this.readyState=3;this.closes.push([code,reason]);this.onclose?.({code,reason});}
  }
  const heap=new Uint8Array(256),global={};
  heap.set(new TextEncoder().encode('wss://fixture.invalid/?room=test&run=1'),0);
  heap.set(new TextEncoder().encode('th13mp'),100);
  const timers={set:0,cleared:0,intervals:0,clearedIntervals:0};
  const environment={globalThis:global,HEAPU8:heap,Module:{eaglerOptions:{netplayAllowWebsocketFallback:route==='relay'}},
    location:{href:'https://fixture.invalid/'},WebSocket:Socket,TextDecoder,URL,
    Uint8Array,ArrayBuffer,Blob,
    setTimeout:()=>++timers.set,clearTimeout(){timers.cleared++;},
    setInterval:()=>++timers.intervals,clearInterval(){timers.clearedIntervals++;}};
  const connect=runInNewContext('(relayUrlPtr,tagPtr,localPlayer,playerCount,stageSpectatorHistory)=>'+source.slice(begin,end+2),environment);
  assert.equal(connect(0,100,0,2,stageHistory),1);
  const state=global.__eaglerPeerTransport;
  const pc={connectionState:'connected',iceConnectionState:'connected',signalingState:'stable',
    sctp:{state:'connected'},close(){this.closed=true;},async getStats(){return new Map();}};
  const dc=kind=>({label:'th13mp-'+kind,readyState:'open',bufferedAmount:0,close(){this.readyState='closed';}});
  const peer={pc,primary:{pc},controlOpen:true,inputOpen:true,inputDc:dc('input'),controlDc:dc('control')};
  state.peers.set(1,peer);
  state.setRoute(route);
  assert.equal(state.route,route);
  return {state,peer,pc,sockets,timers,Socket,global,sent};
}

test('seat 0 keeps its relay lane open for spectator history until the run is released',()=>{
  const f=fixture();try{
    assert.equal(f.state.route,'rtc');
    assert.equal(f.state.relay?.readyState,f.Socket.OPEN);
    assert.equal(f.state.signal?.readyState,f.Socket.OPEN);
    const signal=f.state.signal,relay=f.state.relay;
    f.state.releaseRelayPresence();
    assert.equal(f.state.relayReleased,true);
    assert.deepEqual(signal.closes,[[1000,'run complete']]);
    assert.deepEqual(relay.closes,[[1000,'run complete']]);
    assert.equal(f.state.signal,null);
    assert.equal(f.state.relay,null);
  }finally{f.state.close();}
});

test('releasing the run keeps the peer data channels and the gameplay state intact',()=>{
  const f=fixture();try{
    f.state.releaseRelayPresence();
    assert.equal(f.state.disconnected,false);
    assert.equal(f.state.failed,false);
    assert.equal(f.state.closed,false);
    assert.equal(f.peer.inputDc.readyState,'open');
    assert.equal(f.peer.controlDc.readyState,'open');
    assert.notEqual(f.pc.closed,true);
    assert.equal(f.state.peers.size,1);
  }finally{f.state.close();}
});

test('a released seat never reopens signaling and drops queued signals',()=>{
  const f=fixture();try{
    const before=f.sockets.length;
    f.state.releaseRelayPresence();
    f.state.sendSignal({type:'spectator-stop'});
    f.state.openSignal();
    f.state.scheduleSignalReconnect();
    f.state.openRelay();
    assert.equal(f.sockets.length,before);
    assert.equal(f.state.pendingSignals.length,0);
    assert.equal(f.state.signalReconnectTimer,null);
    assert.equal(f.state.rtcHealthTimer,null);
    f.state.releaseRelayPresence();
    assert.equal(f.sockets.length,before);
  }finally{f.state.close();}
});

test('a terminal disconnect during signal backoff must not create another socket',()=>{
  const f=fixture();
  try {
    const {state,sockets}=f;
    state.signal.close(1006,'interrupted');
    const before=sockets.length;
    assert.ok(state.signalReconnectTimer);
    state.fail('peer left');
    assert.equal(sockets.length,before);
    assert.equal(state.signalReconnectTimer,null);
    assert.equal(state.pendingSignals.length,0);
    assert.equal(state.rtcHealthTimer,null);
  }finally{f.state.close();}
});

test('a released run cancels a pending replacement handshake and drops late events',()=>{
  const f=fixture();
  try {
    const {state}=f;
    state.rtcReplaceCapable=true;
    state.signal.close(1006,'interrupted');
    state.requestRtcReplacement();
    const waiting=state.signal,late=waiting.onopen;
    assert.ok(state.signalConnectTimer);
    assert.ok(state.rtcReplaceTimer);
    state.releaseRelayPresence();
    late();
    assert.equal(waiting.onmessage,null);
    assert.equal(state.signalConnectTimer,null);
    assert.equal(state.rtcReplaceTimer,null);
    assert.equal(state.isRecovering(),false);
    assert.equal(f.peer.inputDc.readyState,'open');
  }finally{f.state.close();}
});

test('relay-routed gameplay keeps its lane: release is a no-op outside the RTC route',()=>{
  const f=fixture({route:'relay'});try{
    const relay=f.state.relay;
    assert.equal(relay.readyState,f.Socket.OPEN);
    f.state.releaseRelayPresence();
    assert.equal(f.state.relayReleased,false);
    assert.equal(relay.readyState,f.Socket.OPEN);
    assert.equal(f.state.relay,relay);
  }finally{f.state.close();}
});

test('the team exit ends relay gameplay without making the next crash report about this run',()=>{
  const {state,global}=fixture({route:'relay'});
  try {
    const reports=[];
    const host={
      ...global,console:{warn(){},error(){}},URL,URLSearchParams,Error,TextEncoder,
      location:new URL('https://fixture.invalid/runtime/th12/multiplayer/th12.html'),
      document:{readyState:'loading',addEventListener(){}},navigator:{},performance:{},innerWidth:640,innerHeight:480,devicePixelRatio:1,
      setInterval(){},addEventListener(){},fetch:async()=>({ok:false}),
      __eaglerCrashReportHostV1:{show:report=>reports.push(report)},
    };
    host.window=host.parent=host;
    runInNewContext(readFileSync(new URL('../browser/runtime-crash-reporter.js',import.meta.url),'utf8'),host);
    const reporter=host.__eaglerCrashReporterV1;
    state.relay.close(1001,'run abandoned');
    assert.equal(state.disconnected,true);
    assert.equal(state.failed,false);
    reporter.fatal(new Error(state.error),{source:'sdl-runtime'});
    assert.equal(reports.length,0);
    assert.equal(reporter.report(),undefined);
    assert.equal(state.error,'WebSocket relay session ended');

    // The retained document can report a real error on a later launch.
    state.close();
    const next=fixture();
    try {
      host.__eaglerPeerTransport=next.state;
      next.state.fail('RTC peer P2 control channel error');
      reporter.fatal(new Error(next.state.error),{source:'sdl-runtime'});
      assert.equal(reports.length,1);
      assert.equal(reports[0].errors.length,1);
      assert.equal(reports[0].errors[0].error.message,'RTC peer P2 control channel error');
    }finally{next.state.close();}
  }finally{state.close();}
});

test('other relay closures keep their diagnostics and late socket callbacks cannot end the current run',()=>{
  for (const [code,reason] of [[1011,'run abandoned'],[1001,'unexpected shutdown'],[1001,'run abandoned ']]) {
    const {state}=fixture({route:'relay'});
    try {
      const old=state.relay;
      state.relay=null;
      state.openRelay();
      old.close(1001,'run abandoned');
      assert.equal(state.disconnected,false);
      state.relay.close(code,reason);
      assert.equal(state.disconnected,true);
      assert.equal(state.error,reason);
    }finally{state.close();}
  }
  const failed=fixture({route:'relay'});
  try {
    failed.state.relay.onerror();
    failed.state.relay.close(1001,'run abandoned');
    assert.equal(failed.state.error,'WebSocket relay error');
  }finally{failed.state.close();}

  const {state}=fixture();
  try {
    state.relay.close(1001,'run abandoned');
    assert.equal(state.disconnected,false);
  }finally{state.close();}
});

test('close() after release stays idempotent',()=>{
  const f=fixture();
  f.state.releaseRelayPresence();
  f.state.close();
  assert.equal(f.state.closed,true);
  assert.equal(f.state.peers.size,0);
});

test('an explicit departure signals the current RTC run once without closing it',()=>{
  const {state,sent,peer}=fixture();
  state.notifyRunDeparture();
  state.notifyRunDeparture();
  assert.equal(peer.inputDc.readyState,'open');
  assert.equal(state.disconnected,false);
  state.fail('channel closed during return');
  state.close();
  assert.deepEqual(sent,[{type:'peer-disconnected'}]);
});

test('recovery does not announce departure unless the player explicitly leaves',()=>{
  for(const recovering of [
    ({state})=>{state.rtcReplacing=true;},
    ({peer})=>{peer.recoveryPending=true;},
  ]) {
    const automatic=fixture();
    recovering(automatic);
    assert.equal(automatic.state.isRecovering(),true);
    automatic.state.close();
    assert.deepEqual(automatic.sent,[]);

    const manual=fixture();
    recovering(manual);
    manual.state.notifyRunDeparture();
    manual.state.notifyRunDeparture();
    assert.deepEqual(manual.sent,[{type:'peer-disconnected'}]);
    assert.equal(manual.state.pendingSignals.length,0);
    manual.state.close();
  }
});

test('closing or replacing a transport does not imply a player left',()=>{
  for (const prepare of [
    ({state})=>state.close(),
    ({state})=>state.releaseRelayPresence(),
    ({global})=>{global.__eaglerPeerTransport={};},
    ({state})=>state.signal.close(1006,'interrupted'),
    ({state})=>state.signal.onmessage({data:JSON.stringify({type:'peer-disconnected',from:1})}),
  ]) {
    const f=fixture();
    prepare(f);
    const count=f.sockets.length;
    f.state.notifyRunDeparture();
    f.state.close();
    assert.deepEqual(f.sent,[]);
    assert.equal(f.sockets.length,count);
  }
  const relay=fixture({route:'relay'});
  relay.state.notifyRunDeparture();
  relay.state.close();
  assert.deepEqual(relay.sent,[]);
});
