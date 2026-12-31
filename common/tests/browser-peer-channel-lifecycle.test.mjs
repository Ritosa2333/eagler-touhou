import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

// Execute the production EM_JS boundary; no browser/game or network is started.
const source=readFileSync(new URL('../platform/web/netplay/BrowserPeerBridge.inc',import.meta.url),'utf8');
const start=source.indexOf('EM_JS(int, eagler_peer_connect,'),begin=source.indexOf('{',start);
const end=source.indexOf('\n});',begin);
assert(start>=0&&end>begin);

function fixture(PeerConnection, flags=0){
  class Socket {
    static OPEN=1;static CONNECTING=0;static CLOSING=2;
    readyState=1;send(){}close(){this.readyState=3;}
  }
  const heap=new Uint8Array(256),global={};
  heap.set(new TextEncoder().encode('wss://fixture.invalid/?room=test&run=1'),0);
  heap.set(new TextEncoder().encode('th12'),100);
  const timers=new Map();let timerId=0;
  const environment={globalThis:global,HEAPU8:heap,Module:{eaglerOptions:{}},
    location:{href:'https://fixture.invalid/'},WebSocket:Socket,TextDecoder,URL,
    Uint8Array,ArrayBuffer,Blob,RTCPeerConnection:PeerConnection,
    setTimeout:fn=>{timers.set(++timerId,fn);return timerId;},clearTimeout:id=>timers.delete(id),
    setInterval:()=>1,clearInterval(){}};
  const connect=runInNewContext('(relayUrlPtr,tagPtr,localPlayer,playerCount,stageSpectatorHistory)=>'+source.slice(begin,end+2),environment);
  assert.equal(connect(0,100,0,2,flags),1);
  const state=global.__eaglerPeerTransport;
  const pc={connectionState:'connected',iceConnectionState:'connected',signalingState:'stable',
    sctp:{state:'connected'},close(){},async getStats(){return new Map();}};
  const peer={pc,primary:{pc},controlOpen:true,inputOpen:true};state.peers.set(1,peer);
  let received=0;state.receivePeerData=()=>received++;
  state.setRoute('rtc');
  const channel=kind=>({label:'th12-'+kind,readyState:'open',bufferedAmount:17,close(){this.readyState='closed';}});
  return {state,peer,pc,channel,global,timers,received:()=>received};
}

test('retired incoming channels and delayed path reports cannot mutate a new generation',async()=>{
  class PeerConnection {
    signalingState='stable';
    close(){this.signalingState='closed';}
  }
  const f=fixture(PeerConnection), s=f.state;
  try {
    s.localPlayer=1;
    s.peers.clear();
    await s.ensurePeer(0);
    const retired=s.peers.get(0), incoming=retired.pc.ondatachannel;
    const channel=f.channel('input');
    incoming({channel});
    let finish;
    s.selectedCandidateSummary=pc=>pc===retired.pc?
      new Promise(resolve=>{finish=resolve;}):Promise.resolve(null);
    const report=s.updateRtcPath();
    s.rtcReplaceCapable=true;
    await s.replaceRtcTransport({type:'rtc-replacing',generation:1});
    await s.replaceRtcTransport({type:'rtc-replace',generation:1});
    const current=s.peers.get(0), input=f.channel('input');
    current.pc.ondatachannel({channel:input});
    f.global.__eaglerNetplayPath='direct';
    finish({path:'turn'});
    await report;
    incoming({channel:f.channel('input')});
    assert.equal(current.inputDc,input);
    assert.equal(f.global.__eaglerNetplayPath,'direct');
    assert.equal(retired.pc.ondatachannel,null);
    assert.equal(channel.onmessage,null);
  }finally{s.close();}
});

test('a late answer from a retired peer cannot be sent under the new generation',async()=>{
  const f=fixture(), s=f.state;
  try {
    let finish,entered;
    const waiting=new Promise(resolve=>{entered=resolve;});
    const sent=[];
    s.sendSignal=message=>sent.push(message);
    f.pc.setRemoteDescription=async()=>{};
    f.peer.pendingCandidates=[];
    f.pc.createAnswer=()=>new Promise(resolve=>{finish=resolve;entered();});
    f.pc.setLocalDescription=async description=>{f.pc.localDescription=description;};
    const pending=s.handleSignal({from:1,description:{type:'offer'}});
    await waiting;
    s.rtcReplaceCapable=true;
    await s.replaceRtcTransport({type:'rtc-replacing',generation:1});
    finish({type:'answer',sdp:'old answer'});
    await pending;
    assert.equal(f.pc.localDescription,undefined);
    assert.deepEqual(sent,[]);
  }finally{s.close();}
});

test('old progress checks cannot restart a replacement peer',async()=>{
  const f=fixture(), s=f.state;
  try {
    let finish,requests=0;
    f.pc.connectionState='disconnected';
    s.peerProgressSnapshot=async()=>({traffic:0});
    s.requestPeerIceRestart=()=>++requests;
    await s.schedulePeerRecovery(1);
    const timer=f.timers.get(f.peer.recoveryTimer);
    s.peerProgressSnapshot=()=>new Promise(resolve=>{finish=resolve;});
    const check=timer();
    s.peers.set(1,{pc:{close(){}}});
    finish({traffic:0});
    await check;
    assert.equal(requests,0);
  }finally{s.close();}
});

test('a delayed primary offer keeps its connection after TURN becomes active',async()=>{
  let primary,finishOffer;
  class PeerConnection {
    signalingState='stable';
    constructor(){primary=this;}
    createDataChannel(label){return {label,readyState:'connecting',bufferedAmount:0,close(){}};}
    createOffer(){return new Promise(resolve=>{finishOffer=resolve;});}
    async setLocalDescription(description){this.localDescription=description;}
    close(){this.signalingState='closed';}
  }
  const f=fixture(PeerConnection);
  try {
    f.state.peers.delete(1);
    const signals=[];f.state.sendSignal=message=>signals.push(message);
    const pending=f.state.ensurePeer(1);
    const peer=f.state.peers.get(1);
    const turn={localDescription:{type:'offer',sdp:'turn'},
      async setLocalDescription(){throw Error('The primary SDP reached the TURN connection');}};
    peer.pc=turn;
    const offer={type:'offer',sdp:'primary'};
    finishOffer(offer);
    await pending;
    assert.equal(primary.localDescription,offer);
    assert.equal(turn.localDescription.sdp,'turn');
    assert.equal(signals.at(-1).description,offer);
  }finally{f.state.close();}
});

for(const phase of ['offer','local-description'])for(const rejected of [false,true])test('a retired ICE restart discards delayed '+phase+(rejected?' failure':' completion'),async()=>{
  const f=fixture();
  let finish,entered;
  const waiting=new Promise(resolve=>{entered=resolve;});
  const delayed=()=>new Promise((resolve,reject)=>{finish=rejected?reject:resolve;entered();});
  const offer={type:'offer',sdp:'old-restart'};
  try{
    const signals=[];f.state.sendSignal=message=>signals.push(message);
    f.peer.restartAttempts=0;
    f.pc.createOffer=phase==='offer'?delayed:async()=>offer;
    f.pc.setLocalDescription=phase==='local-description'?delayed:async description=>{f.pc.localDescription=description;};
    const pending=f.state.restartPeerIce(1);
    await waiting;
    const replacement={connectionState:'connected',signalingState:'stable',
      localDescription:{type:'offer',sdp:'current'},
      async setLocalDescription(){throw Error('The retired restart reached the current connection');},close(){}};
    f.peer.pc=replacement;f.peer.restartInFlight=false;
    finish(rejected?Error('retired negotiation failed'):phase==='offer'?offer:undefined);
    await pending;
    assert.equal(signals.length,0);
    assert.equal(replacement.localDescription.sdp,'current');
    assert.equal(f.peer.restartWatchdog,undefined);
  }finally{f.state.close();}
});

for(const phase of ['offer','local-description'])test('an active ICE restart preserves its '+phase+' error',async()=>{
  const f=fixture();
  const failure=Error('active negotiation failed');
  try{
    f.peer.restartAttempts=0;
    f.pc.createOffer=async()=>{if(phase==='offer')throw failure;return {type:'offer',sdp:'restart'};};
    f.pc.setLocalDescription=async()=>{throw failure;};
    await assert.rejects(f.state.restartPeerIce(1),error=>error===failure);
  }finally{f.state.close();}
});

test('a replaced peer cannot publish a delayed initial local description',async()=>{
  let finishLocal,entered;
  const waiting=new Promise(resolve=>{entered=resolve;});
  class PeerConnection{
    signalingState='stable';
    createDataChannel(label){return {label,readyState:'connecting',bufferedAmount:0,close(){}};}
    async createOffer(){return {type:'offer',sdp:'retired'};}
    setLocalDescription(description){return new Promise(resolve=>{finishLocal=()=>{this.localDescription=description;resolve();};entered();});}
    close(){this.signalingState='closed';}
  }
  const f=fixture(PeerConnection);
  try{
    f.state.peers.delete(1);
    const signals=[];f.state.sendSignal=message=>signals.push(message);
    const pending=f.state.ensurePeer(1);
    await waiting;
    f.state.peers.set(1,f.peer);
    finishLocal();
    await pending;
    assert.equal(signals.length,0);
  }finally{f.state.close();}
});

for(const kind of ['control','input'])for(const event of ['error','close','open','message']){
  test(`replaced ${kind} channel's delayed ${event} cannot mutate its replacement`,()=>{
    const f=fixture();try{
      const old=f.channel(kind),current=f.channel(kind);
      f.state.setupChannel(1,old,kind);f.state.setupChannel(1,current,kind);
      if(event==='open'){
        current.readyState='connecting';f.peer[kind+'Open']=false;
        old.onopen();assert.equal(f.peer[kind+'Open'],false);
      }else if(event==='message'){
        old.onmessage({data:new Uint8Array([1,2,3]).buffer});assert.equal(f.received(),0);
      }else{
        if(event==='close')old.readyState='closed';
        old['on'+event]({error:{name:'RTCError',message:'old channel failed',errorDetail:'sctp-failure',sctpCauseCode:12}});
        assert.equal(f.peer[kind+'Open'],true);
      }
      assert.equal(f.state.disconnected,false);
      assert.equal(f.peer[kind+'Dc'],current);assert.equal(f.peer.primary[kind+'Dc'],current);
    }finally{f.state.close();}
  });
}

test('adaptive selection still owns the acceptance of late primary packets',()=>{
  const f=fixture();try{
    const primary=f.channel('control'),packets=[];
    f.state.setupChannel(1,primary,'control');
    f.peer.adaptive={receivePrimary:(...args)=>packets.push(args),close(){}};
    f.peer.pc={close(){}};f.peer.controlDc=f.channel('control');
    const data=new Uint8Array([4,5]).buffer;primary.onmessage({data});
    assert.equal(packets.length,1);assert.equal(packets[0][0],'control');assert.equal(packets[0][1],data);
    assert.equal(f.received(),0);assert.equal(f.state.disconnected,false);
  }finally{f.state.close();}
});

for(const kind of ['control','input'])test(`current ${kind} close still ends the connection`,()=>{
  const f=fixture();try{
    const dc=f.channel(kind);f.state.setupChannel(1,dc,kind);
    dc.readyState='closed';dc.onclose();
    assert.equal(f.peer[kind+'Open'],false);
    assert.equal(f.state.disconnected,true);assert.match(f.state.error,new RegExp(kind+' channel closed'));
    const diagnostic=f.state.channelEvents?.at(-1);assert.ok(diagnostic);
    assert.equal(diagnostic.peer,1);assert.equal(diagnostic.kind,kind);assert.equal(diagnostic.event,'close');
    assert.equal(diagnostic.channel.readyState,'closed');
  }finally{f.state.close();}
});

for(const kind of ['control','input'])test(`current ${kind} failure preserves RTC diagnostics and ends the connection`,()=>{
  const f=fixture();try{
    const dc=f.channel(kind);f.state.setupChannel(1,dc,kind);
    dc.onerror({error:{name:'RTCError',message:'SCTP transport failed',errorDetail:'sctp-failure',
      sctpCauseCode:12,receivedAlert:40,sentAlert:80}});
    assert.equal(f.state.disconnected,true);assert.match(f.state.error,new RegExp(kind+' channel error'));
    const diagnostic=f.state.channelEvents?.at(-1);assert.ok(diagnostic);
    assert.equal(diagnostic.peer,1);assert.equal(diagnostic.kind,kind);assert.equal(diagnostic.event,'error');
    assert.equal(diagnostic.error.name,'RTCError');assert.equal(diagnostic.error.message,'SCTP transport failed');
    assert.equal(diagnostic.error.errorDetail,'sctp-failure');assert.equal(diagnostic.error.sctpCauseCode,12);
    assert.equal(diagnostic.error.receivedAlert,40);assert.equal(diagnostic.error.sentAlert,80);
    assert.equal(diagnostic.channel.label,'th12-'+kind);assert.equal(diagnostic.channel.readyState,'open');
    assert.equal(diagnostic.channel.bufferedAmount,17);
    assert.equal(diagnostic.connection.connectionState,'connected');
    assert.equal(diagnostic.connection.iceConnectionState,'connected');
    assert.equal(diagnostic.connection.signalingState,'stable');assert.equal(diagnostic.connection.sctpState,'connected');
  }finally{f.state.close();}
});

test('channel diagnostics retain at most the last eight events',()=>{
  const f=fixture();try{
    const dc=f.channel('control');f.state.setupChannel(1,dc,'control');
    // Keep the transport alive to exercise collection independently of terminal
    // disconnect policy; the production callback and recorder both still run.
    f.state.fail=()=>{};
    for(let i=0;i<12;++i)dc.onerror({error:{name:'RTCError',message:'failure-'+i,errorDetail:'sctp-failure',sctpCauseCode:i}});
    assert.equal(f.state.channelEvents?.length,8);
    assert.equal(f.state.channelEvents[0].error.message,'failure-4');
    assert.equal(f.state.channelEvents.at(-1).error.message,'failure-11');
  }finally{f.state.close();}
});

test('late ICE for a retired startup connection cannot disconnect the active TURN path',async()=>{
  const f=fixture();try{
    f.pc.signalingState='closed';
    f.pc.remoteDescription={type:'offer'};
    let added=0;
    f.pc.addIceCandidate=async()=>{++added;throw Error('The peer connection is closed');};
    f.peer.pc={connectionState:'connected',signalingState:'stable',close(){}};
    f.state.signal.onmessage({data:JSON.stringify({
      type:'signal',from:1,candidate:{candidate:'candidate:late 1 UDP 1 192.0.2.1 40001 typ srflx',sdpMid:'0'}
    })});
    await f.state.signalTasks;
    assert.equal(f.state.disconnected,false);
    assert.equal(added,0);
  }finally{f.state.close();}
});

test('the original channels can open after TURN without replacing the active channels',()=>{
  const f=fixture();try{
    const turnPc={close(){}};
    f.peer.pc=turnPc;
    for(const kind of ['input','control']){
      const turn=f.channel(kind),original=f.channel(kind);
      f.peer[kind+'Dc']=turn;
      f.state.setupChannel(1,original,kind);
      original.onopen();
      assert.equal(f.peer[kind+'Dc'],turn);
      assert.equal(f.peer.primary[kind+'Dc'],original);
    }
    assert.equal(f.state.disconnected,false);
  }finally{f.state.close();}
});

test('an open inactive peer still receives ICE, and its errors stay local to it',async()=>{
  const f=fixture();try{
    f.pc.remoteDescription={type:'offer'};
    let added=0;
    f.pc.addIceCandidate=async()=>{++added;throw Error('Inactive peer rejected a candidate');};
    f.peer.pc={connectionState:'connected',signalingState:'stable',close(){}};
    f.state.signal.onmessage({data:JSON.stringify({
      type:'signal',from:1,candidate:{candidate:'candidate:late 1 UDP 1 192.0.2.1 40001 typ srflx',sdpMid:'0'}
    })});
    await f.state.signalTasks;
    assert.equal(f.state.disconnected,false);
    assert.equal(added,1);
  }finally{f.state.close();}
});


for (const wait of [false,true]) test('only interactive pairs advertise wait on both RTC startup paths, wait='+wait,async()=>{
  const f=fixture(undefined,wait?4:0),s=f.state;
  const sent=[];
  s.signal.send=wire=>sent.push(JSON.parse(wire));
  try {
    s.maybeReportRtcReady();
    f.peer.adaptive={selectStartup:()=>true,close(){}};
    s.rtcStartupActive=true;
    s.signal.onmessage({data:JSON.stringify({type:'rtc-startup-select',serial:0})});
    await s.signalTasks;
    assert.deepEqual(sent.map(row=>row.type),['rtc-ready','rtc-startup-selected']);
    for(const row of sent) {
      assert.equal(row.rtcReplace,true);
      assert.equal(row.rtcWait,wait||undefined);
    }
  }finally{s.close();}
});

for(const local of [false,true]) for(const grant of [false,true]) test(
  'replacement timeout requires both local wait and relay permission, local='+local+' grant='+grant,async()=>{
    const f=fixture(undefined,local?4:0),s=f.state;
    const sent=[];
    s.signal.send=wire=>sent.push(JSON.parse(wire));
    s.rtcReplaceCapable=true;
    try{
      await s.replaceRtcTransport({type:'rtc-replacing',generation:1,rtcWait:grant});
      const expire=f.timers.get(s.rtcReplaceTimer);
      expire();
      assert.equal(s.disconnected,!(local&&grant));
      if(!local||!grant)return;
      assert.ok(s.isRecovering());
      expire();
      assert.deepEqual(sent,[{type:'rtc-replace-failed',generation:1}]);
      await s.replaceRtcTransport({type:'rtc-replaced',generation:1});
      assert.ok(s.isRecovering(),'late success cannot revive a failed attempt');
      await s.replaceRtcTransport({type:'rtc-replacing',generation:2,rtcWait:true});
      expire();
      assert.equal(sent.length,1,'an old timer must not end the new generation');
      s.notifyRunDeparture();
      assert.deepEqual(sent.at(-1),{type:'peer-disconnected'});
    }finally{s.close();}
  });

test('failed RTC setup retires once and the next generation uses the new TURN configuration',async()=>{
  let attempts=0,received;
  class PeerConnection {
    constructor(config){
      if (++attempts===1) throw Error('temporary RTC setup failure');
      received=config.iceServers;
    }
    close(){}
  }
  const f=fixture(PeerConnection,4),s=f.state;
  s.localPlayer=1;
  const sent=[];
  s.signal.send=wire=>sent.push(JSON.parse(wire));
  const signal=async row=>{s.signal.onmessage({data:JSON.stringify(row)});await s.signalTasks;};
  s.rtcReplaceCapable=true;
  try{
    await signal({type:'rtc-replacing',generation:1,rtcWait:true});
    await signal({type:'rtc-replace',generation:1,rtcWait:true});
    await signal({type:'rtc-replace',generation:1,rtcWait:true});
    await signal({type:'signal',generation:1,from:0});
    assert.equal(attempts,1);
    assert.ok(!s.disconnected&&s.isRecovering());
    assert.deepEqual(sent,[{type:'rtc-replace-failed',generation:1}]);
    const iceServers=[{urls:'turn:relay.invalid'}];
    await signal({type:'rtc-replacing',generation:2,rtcWait:true});
    await signal({type:'rtc-replace',generation:2,rtcWait:true,iceServers});
    assert.deepEqual(structuredClone(received),iceServers);
    const peer=s.peers.get(0);
    peer.inputOpen=peer.controlOpen=true;
    s.maybeReportRtcReady();
    assert.equal(sent.at(-1).generation,2);
    await signal({type:'rtc-replaced',generation:2});
    assert.ok(!s.disconnected&&!s.isRecovering());
  } finally{s.close();}
});

test('a pending offer cannot hold the next authorized attempt behind it',async()=>{
  let release,started;
  const offering=new Promise(resolve=>{started=resolve;});
  class PeerConnection {
    createDataChannel(label){return {label,close(){}};}
    createOffer(){return new Promise(resolve=>{release=resolve;started();});}
    close(){}
  }
  const f=fixture(PeerConnection,4),s=f.state;
  const signal=row=>s.signal.onmessage({data:JSON.stringify(row)});
  try{
    s.rtcReplaceCapable=true;
    signal({type:'rtc-replacing',generation:1,rtcWait:true});
    signal({type:'rtc-replace',generation:1,rtcWait:true});
    await offering;
    const pending=s.signalTasks;
    signal({type:'rtc-replacing',generation:2,rtcWait:true});
    await Promise.resolve();
    assert.equal(s.rtcGeneration,2);
    release({type:'offer'});
    await pending;
    assert.ok(s.rtcReplacing&&!s.disconnected&&!s.rtcFailureReported);
  }finally{release?.({type:'offer'});s.close();}
});

for(const event of ['peer-disconnected','rtc-replace-failed','close'])test('retry wait still ends on '+event,async()=>{
  const f=fixture(undefined,4),s=f.state;
  s.rtcReplaceCapable=true;
  try{
    await s.replaceRtcTransport({type:'rtc-replacing',generation:1,rtcWait:true});
    await s.replaceRtcTransport({type:'rtc-replaced',generation:1});
    assert.ok(s.isRecovering(),'completion before local ready must not reopen the route');
    if(event==='close')s.signal.onclose();
    else s.signal.onmessage({data:JSON.stringify({type:event,from:1,generation:1})});
    await s.signalTasks;
    assert.ok(s.disconnected&&!s.isRecovering());
  }finally{s.close();}
});

function roomReady(f) {
  const at = source.indexOf('EM_JS(int, eagler_peer_is_open,');
  const body = source.indexOf('{', at), finish = source.indexOf('\n});', body);
  assert.ok(at >= 0 && finish > body);
  return runInNewContext('() => ' + source.slice(body, finish + 2), {globalThis:f.global});
}

for (const kind of ['input', 'control']) test('waiting rooms pause before the ' + kind + ' close event', () => {
  const f = fixture(undefined, 4), s = f.state, ready = roomReady(f);
  try {
    for (const lane of ['input', 'control']) s.setupChannel(1, f.channel(lane), lane);
    assert.equal(ready(), 1);
    // Chromium exposes closing (or closed) before running the channel's close handler.
    const dc = f.peer[kind + 'Dc'];
    for (const status of ['closing', 'closed']) {
      dc.readyState = status;
      assert.ok(f.peer.inputOpen && f.peer.controlOpen);
      assert.equal(ready(), 0);
      assert.ok(!s.disconnected && !s.failed && !s.isRecovering());
    }
    const next = f.channel(kind);
    s.setupChannel(1, next, kind);
    dc.onclose();
    assert.equal(ready(), 1, 'a late event from the old channel cannot stall a replacement');
    next.onerror({error:{message:'current channel failed'}});
    assert.equal(ready(), 0);
    assert.ok(s.disconnected && !s.isRecovering());
  } finally { s.close(); }
});

test('a closing lane still permits departure and recovery signalling', async () => {
  const f = fixture(undefined, 4), s = f.state, ready = roomReady(f), sent = [];
  s.rtcReplaceCapable = true;
  s.signal.send = wire => sent.push(JSON.parse(wire).type);
  try {
    for (const lane of ['input', 'control']) s.setupChannel(1, f.channel(lane), lane);
    const input = f.peer.inputDc;
    input.readyState = 'closing';
    assert.equal(ready(), 0);
    input.readyState = 'closed';
    input.onclose();
    assert.ok(s.isRecovering() && !s.disconnected);
    s.notifyRunDeparture();
    assert.deepEqual(sent, ['rtc-replace-request', 'peer-disconnected']);
    s.signal.onmessage({data:JSON.stringify({type:'peer-disconnected',from:1})});
    await s.signalTasks;
    assert.ok(s.disconnected && !s.isRecovering());
    assert.equal(ready(), 0);
  } finally { s.close(); }
});
