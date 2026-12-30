import {authoredSourcesPlugin} from './authored-sources.mjs';
import {Multiplayer as Th075Multiplayer} from '../../../ports/th075-mp/web/sdl-runtime/multiplayer.mjs';
/** Actual main native-global/path contracts through fake ports, not live RTC. */
import {test, beforeAll as before, afterAll as after} from 'vitest';import assert from 'node:assert/strict';import {build} from 'esbuild';import {mkdtemp,rm} from 'node:fs/promises';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
let dir,createGameplayNetwork;
before(async()=>{dir=await mkdtemp(resolve('.cache/gameplay-network-'));const outfile=resolve(dir,'model.mjs');await build({entryPoints:['app/models/gameplay-network.ts'],outfile,bundle:true,format:'esm',platform:'node',logLevel:'silent',plugins: [authoredSourcesPlugin(resolve())]});({createGameplayNetwork}=await import(pathToFileURL(outfile).href));});after(async()=>{if(dir)await rm(dir,{recursive:true,force:true});});
function fixture(){
 const updates=new Set(),timeouts=new Map(),intervals=new Map();let serial=0,time=0,doc={};
 const state={epoch:1,game:'th10',launched:true,runtimeInfo:null};const peer={inputOpen:false,controlOpen:false,pc:{connectionState:'connected',iceConnectionState:'connected'}};
 const transport={peers:new Map([[1,peer]]),relay:{readyState:0},failed:false,error:'',rtcReadySent:false};
 const target={Module:{eaglerOptions:{netplayMode:'lan'}},__th10PeerTransport:transport,__eaglerNetplayTransport:'rtc',__eaglerNetplayPath:'direct',__eaglerNetplayLanActive:false};
 const context={product:'th10mp',runtimeVariant:'multiplayer',spectator:false,replayViewer:false,roomCode:'ABCD',player:0,playerCount:2,inputDelay:2,adonisMode:2,adonisSupported:true};
 const runtime={getSnapshot:()=>state,getMidiEventContext:()=>({epoch:state.epoch,document:doc,target}),subscribe(fn){updates.add(fn);return()=>updates.delete(fn);}};
 const model=createGameplayNetwork({runtime,context:()=>context,english:()=>true,translate:(key,p)=>`${key}:${JSON.stringify(p??{})}`,now:()=>time,timers:{setTimeout(fn,ms){const id=++serial;timeouts.set(id,{fn,ms});return id;},clearTimeout(id){timeouts.delete(id);},setInterval(fn,ms){const id=++serial;intervals.set(id,{fn,ms});return id;},clearInterval(id){intervals.delete(id);}}});
 return{model,state,target,context,transport,peer,timeouts,intervals,notify(){for(const fn of updates)fn();},advance(ms){time+=ms;},poll(){for(const[id,{fn}]of[...timeouts]){timeouts.delete(id);fn();}},replace(){doc={};for(const fn of updates)fn();}};
}
function rtcStats({rttSeconds=.077,localType='host',remoteType='srflx',candidates=true}={}){
 const pairId=`pair-${localType}-${remoteType}`,pair={type:'candidate-pair',id:pairId,localCandidateId:'local',remoteCandidateId:'remote'};
 if(rttSeconds!=='missing')pair.currentRoundTripTime=rttSeconds;
 const reports=[['transport',{type:'transport',selectedCandidatePairId:pairId}],[pairId,pair]];
 if(candidates)reports.push(['local',{type:'local-candidate',candidateType:localType,protocol:'udp',address:'192.0.2.1'}],['remote',{type:'remote-candidate',candidateType:remoteType,protocol:'udp',address:'198.51.100.2'}]);
 return new Map(reports);
}
test('room/native transport connection is not ready until all actual input and control channels open',async()=>{const f=fixture();let done=false;const waiting=f.model.waitForGameplayPath({isCurrent:()=>true}).then(()=>done=true);await Promise.resolve();assert.equal(done,false);assert.equal([...f.timeouts.values()][0].ms,250);f.peer.inputOpen=true;f.poll();await Promise.resolve();assert.equal(done,false);f.peer.controlOpen=true;f.poll();await waiting;assert.equal(done,true);f.model.dispose();});
test('TH128 cover accepts only a managed first presentation of the matching role, not generic transport status',async()=>{
 for(const spectator of [false,true]){
  const f=fixture();Object.assign(f.state,{game:'th128',runtimeVariant:'multiplayer',firstFrame:false,runtimeInfo:{netplayTransport:'rtc'}});
  Object.assign(f.context,{product:'th128mp',spectator});delete f.target.Module;
  let done=false;const waiting=f.model.waitForGameplayPath({isCurrent:()=>true}).then(()=>done=true);void waiting.catch(()=>{});
  try{
   f.state.th128RoomPath=spectator?'spectator-relay':'rtc';f.poll();await Promise.resolve();assert.equal(done,false);
   f.state.firstFrame=true;f.state.th128RoomPath=spectator?'relay':'spectator-relay';f.poll();await Promise.resolve();assert.equal(done,false);
   f.state.th128RoomPath=spectator?'spectator-relay':'rtc';f.poll();await Promise.resolve();assert.equal(done,true);await waiting;
  }finally{f.model.dispose();}
 }
});
const playback={version:1,run:'run_1',revision:1,min:0,position:600,received:1200,edge:1190,target:900,paused:false,seeking:true,following:false,ended:false,nodes:[]};
test('TH075 native first-match reports release the shared spectator loading cover',async()=>{
 const f=fixture(),heap=new Uint32Array(64);
 f.state.game='th075';f.state.firstFrame=true;f.context.product='th075mp';f.context.spectator=true;
 f.target.__th075PeerTransport=f.transport;f.target.__eaglerNetplayTransport='spectator';f.transport.relay.readyState=1;
 const native=new Th075Multiplayer({core:{HEAPU32:heap,_th075_mp_playback_state:()=>4,_th075_mp_playback_marks:()=>128},
  options:{netplaySpectator:true},emit(event,fields){f.state.runtimeInfo=fields;}});
 native.playbackRun='th075_67484';native.playbackRevision=0;
 let done=false;const waiting=f.model.waitForGameplayPath({isCurrent:()=>true}).then(()=>done=true);void waiting.catch(()=>{});
 try{
  heap.set([0,66,501,66,0,0,0,1,0,411],1);heap.set([0,0,1],32);
  native.reportPlayback();f.poll();await Promise.resolve();
  assert.deepEqual(f.state.runtimeInfo.spectatorPlayback.nodes,[{id:1,kind:'match',frame:0,stage:1,bossSlots:0}]);
  assert.equal(done,true,'a playing first match must clear the Launcher cover');await waiting;
  heap.set([0,200,600,200,0,0,0,2,181,510],1);heap.set([181,1,1],35);
  native.reportPlayback();assert.deepEqual(f.state.runtimeInfo.spectatorPlayback.nodes.map(n=>n.id),[1,182]);
  heap.set([600,620,800,620,0,0,0,1,600,710],1);heap.set([600,0,2],32);
  native.reportPlayback();assert.deepEqual(f.state.runtimeInfo.spectatorPlayback.nodes,[{id:601,kind:'match',frame:600,stage:2,bossSlots:0}]);
 }finally{f.model.dispose();}
});
test('relay and spectator use actual launched relay socket rather than room probes',async()=>{for(const spectator of [false,true]){const f=fixture();f.context.spectator=spectator;f.state.runtimeInfo={spectatorPlayback:{...playback,seeking:false,position:900}};f.target.__eaglerNetplayTransport='relay';let done=false;const wait=f.model.waitForGameplayPath({isCurrent:()=>true}).then(()=>done=true);f.poll();await Promise.resolve();assert.equal(done,false);f.transport.relay.readyState=1;f.poll();await wait;assert.equal(done,true);f.model.dispose();}});
test('cooperative spectator loading cover waits for a valid completed native restore',async()=>{
 const f=fixture();f.context.spectator=true;f.target.__eaglerNetplayTransport='relay';f.transport.relay.readyState=1;
 let done=false;const wait=f.model.waitForGameplayPath({isCurrent:()=>true}).then(()=>done=true);
 await Promise.resolve();assert.equal(done,false,'an open receiver has not restored a world');
 f.state.runtimeInfo={spectatorPlayback:{...playback,seeking:false,position:2000}};f.poll();await Promise.resolve();assert.equal(done,false,'invalid reports cannot open the loading cover');
 f.state.runtimeInfo={spectatorPlayback:{...playback}};f.poll();await Promise.resolve();assert.equal(done,false,'initial fixed-target reconstruction stays covered');
 f.state.runtimeInfo={spectatorPlayback:{...playback,revision:2,position:800}};f.poll();await Promise.resolve();assert.equal(done,false);
 f.state.runtimeInfo={spectatorPlayback:{...playback,revision:3,position:900,seeking:false}};f.poll();await wait;assert.equal(done,true,'historical playback need not follow live');f.model.dispose();
});
test('TH09 readiness retains its own native timeline path',async()=>{const f=fixture();f.state.game='th09';f.context.product='th09mp';f.context.spectator=true;f.target.__th09PeerTransport=f.transport;f.target.__eaglerNetplayTransport='relay';f.transport.relay.readyState=1;await f.model.waitForGameplayPath({isCurrent:()=>true});f.model.dispose();});
for (const game of ['th14','th075']) test(`${game} exposes spectator frames during live catch-up`,async()=>{
 const f=fixture();f.state.game=game;f.context.product=game+'mp';f.context.spectator=true;
 f.target['__'+game+'PeerTransport']=f.transport;
 f.target.__eaglerNetplayTransport='spectator';f.transport.relay.readyState=1;
 f.state.runtimeInfo={spectatorPlayback:{...playback,following:game==='th075',position:0}};
 let done=false;const waiting=f.model.waitForGameplayPath({isCurrent:()=>true}).then(()=>done=true);
 await Promise.resolve();assert.equal(done,false);
 f.state.firstFrame=true;f.poll();await Promise.resolve();assert.equal(done,false,'an idle callback without a simulated frame is not presentation');
 f.state.runtimeInfo={spectatorPlayback:{...playback,following:game==='th075'}};f.poll();await waiting;
 assert.equal(done,true);f.model.dispose();
});
test('ordinary runtime module does not expose MP diagnostics even selected MP metadata exists',()=>{const f=fixture();f.target.Module.eaglerOptions.netplayMode='';f.model.refresh();assert.equal(f.model.readNativeSnapshot(),null);assert.deepEqual(f.model.getSnapshot().diagnostics,{});assert.equal(f.model.getSnapshot().playerStatusVisible,false);f.model.dispose();});
test('a room checks for early failures but rechecks the route and starts its timeout at the first frame', async () => {
  const f = fixture();
  f.state.roomInputPending = true;
  f.peer.inputOpen = f.peer.controlOpen = true;
  const waiting = f.model.waitForGameplayPath({isCurrent: () => true});
  f.advance(121000);
  f.poll();
  assert.equal(f.timeouts.size, 1, 'a route opening before presentation does not finish the wait');
  f.peer.inputOpen = false;
  f.state.firstFrame = true;
  f.poll();
  f.advance(119999);
  f.poll();
  assert.equal(f.timeouts.size, 1, 'a lost route must reopen, with its own timeout');
  f.peer.inputOpen = true;
  f.poll();
  await waiting;
  assert.equal(f.timeouts.size, 0);

  f.state.firstFrame = false;
  const failed = f.model.waitForGameplayPath({isCurrent: () => true});
  f.transport.failed = true;
  f.transport.error = 'channel failed before first frame';
  f.poll();
  await assert.rejects(failed, /channel failed before first frame/);
  assert.equal(f.timeouts.size, 0);
  f.model.dispose();
});

test('a presented room hands off an open route immediately and preserves native failure while connecting', async () => {
  const f = fixture();
  f.state.roomInputPending = true;
  f.peer.inputOpen = f.peer.controlOpen = true;
  let frames = 0;
  const waiting = f.model.waitForGameplayPath({isCurrent: () => true, onFirstFrame() {frames++;}});
  assert.equal(frames, 0);
  f.state.firstFrame = true;
  f.notify();
  assert.equal(f.timeouts.size, 0);
  await waiting;
  assert.equal(frames, 1);
  f.peer.inputOpen = false;
  const failed = f.model.waitForGameplayPath({isCurrent: () => true});
  f.state.error = 'native renderer failed';
  f.notify();
  await assert.rejects(failed, /native renderer failed/);
  assert.equal(f.timeouts.size, 0);
  f.model.dispose();
});

test('failed path rejects original failure, timeout is120s and room/document replacement cancels',async()=>{
 const a=fixture();a.transport.failed=true;a.transport.error='channel failed';await assert.rejects(a.model.waitForGameplayPath({isCurrent:()=>true}),/channel failed/);a.model.dispose();
 const b=fixture();const timeout=b.model.waitForGameplayPath({isCurrent:()=>true});b.advance(120000);b.poll();await assert.rejects(timeout,/gameplayPathTimeout/);b.model.dispose();
 const c=fixture();const old=c.model.waitForGameplayPath({isCurrent:()=>true});c.replace();c.poll();await assert.rejects(old,{name:'AbortError',message:'EAGLER_RUNTIME_SESSION_SUPERSEDED'});c.model.dispose();
});
test('readiness disconnect overlay uses original connectedOnce and exact channel state',()=>{const f=fixture();f.peer.inputOpen=f.peer.controlOpen=true;f.model.refresh();assert.equal(f.model.getSnapshot().connection.hidden,true);f.peer.inputOpen=false;f.model.refresh();assert.equal(f.model.getSnapshot().connection.reconnecting,true);assert.equal(f.model.getSnapshot().returnToRoom,true);f.context.replayViewer=true;f.model.refresh();assert.equal(f.model.getSnapshot().connection,null);assert.equal(f.model.getSnapshot().playerStatusVisible,false);f.model.dispose();});
test('quality follows the selected RTC pair and does not show stale RTT on relay',async()=>{
 const f=fixture();let stats=rtcStats();f.peer.pc.getStats=async()=>stats;
 await f.model.sampleQuality();f.model.refresh();assert.equal(f.model.getSnapshot().playerStatus[0].text,'P2 direct 77ms');assert.equal(f.model.getSnapshot().playerStatus[0].variationMs,null);assert.match(f.model.getSnapshot().diagnostics.runtimeNetplayQualityDiag,/77ms/);
 await f.model.sampleQuality();await f.model.sampleQuality();f.model.refresh();assert.equal(f.model.getSnapshot().playerStatus[0].variationMs,0,'zero variation is displayed only after sufficient real samples');
 for(const [next,route,rttMs] of [[rtcStats({localType:'relay',remoteType:'host',rttSeconds:.088}),'turn',88],[rtcStats({localType:'srflx',remoteType:'relay',rttSeconds:.099}),'turn',99],[rtcStats({localType:'host',remoteType:'srflx',rttSeconds:.1}),'direct',100]]){
  stats=next;await f.model.sampleQuality();f.model.refresh();const snapshot=f.model.getSnapshot();assert.equal(snapshot.playerStatus[0].route,route);assert.equal(snapshot.playerStatus[0].rttMs,rttMs);assert.match(snapshot.diagnostics.runtimeNetplayRouteDiag, new RegExp(`"route":"${route}"`),'diagnostics and the HUD use the selected pair route');assert.equal(f.target.__eaglerNetplayPath,'direct','the selected pair overrides the unchanged global path');
 }
 for(const rttSeconds of [null,'missing']){
  stats=rtcStats({rttSeconds});await f.model.sampleQuality();f.model.refresh();
  const snapshot=f.model.getSnapshot(),status=snapshot.playerStatus[0];assert.equal(status.route,'direct');assert.equal(status.rttMs,null);assert.equal(status.variationMs,null);assert.equal(status.text,'P2 direct --ms');assert.doesNotMatch(status.text,/0ms/);assert.match(snapshot.diagnostics.runtimeNetplayQualityDiag,/"rtt":"--"/);
 }
 stats=rtcStats({rttSeconds:.045,localType:'unknown',remoteType:'unknown',candidates:false});await f.model.sampleQuality();f.model.refresh();
 const unknown=f.model.getSnapshot();assert.equal(unknown.playerStatus[0].route,'rtc','missing candidates use the unknown RTC route');assert.equal(unknown.playerStatus[0].rttMs,45);assert.match(unknown.diagnostics.runtimeNetplayRouteDiag,/"route":"rtc"/);
 f.target.__eaglerNetplayTransport='relay';f.transport.relay.readyState=1;f.model.refresh();
 const relay=f.model.getSnapshot();assert.equal(relay.playerStatus[0].route,'relay');assert.equal(relay.playerStatus[0].rttMs,null);assert.equal(relay.playerStatus[0].text,'P2 relay --ms');assert.match(relay.diagnostics.runtimeNetplayRouteDiag,/"route":"relay"/);assert.doesNotMatch(relay.diagnostics.runtimeNetplayQualityDiag||'',/45ms|100ms|77ms/,'switching to relay clears the previous RTC RTT');f.model.dispose();
});
test('quality ignores a late report from a replaced peer connection on the same transport',async()=>{
 const f=fixture(),oldPc=f.peer.pc;oldPc.getStats=async()=>rtcStats({rttSeconds:.05});await f.model.sampleQuality();f.model.refresh();assert.equal(f.model.getSnapshot().playerStatus[0].text,'P2 direct 50ms');
 let resolveStats;oldPc.getStats=()=>new Promise(resolve=>resolveStats=resolve);const stale=f.model.sampleQuality();
 const replacement={connectionState:'connected',iceConnectionState:'connected',getStats:async()=>rtcStats({rttSeconds:.044})};f.peer.pc=replacement;
 resolveStats(rtcStats({rttSeconds:9,localType:'relay',remoteType:'relay'}));await stale;f.model.refresh();assert.equal(f.model.getSnapshot().playerStatus[0].route,'direct');assert.equal(f.model.getSnapshot().playerStatus[0].rttMs,null);assert.doesNotMatch(f.model.getSnapshot().diagnostics.runtimeNetplayQualityDiag||'',/9000ms/);
 await f.model.sampleQuality();f.model.refresh();assert.equal(f.model.getSnapshot().playerStatus[0].route,'direct');assert.equal(f.model.getSnapshot().playerStatus[0].rttMs,44);f.model.dispose();
});
test('quality ignores a late report after the runtime document is replaced',async()=>{
 const f=fixture();let resolveStats;f.peer.pc.getStats=()=>new Promise(resolve=>resolveStats=resolve);const stale=f.model.sampleQuality();f.replace();
 resolveStats(rtcStats({rttSeconds:9,localType:'relay',remoteType:'relay'}));await stale;f.model.refresh();
 const status=f.model.getSnapshot().playerStatus[0];assert.equal(status.rttMs,null);assert.doesNotMatch(f.model.getSnapshot().diagnostics.runtimeNetplayQualityDiag||'',/9000ms/);f.model.dispose();
});
test('disposal rejects pending wait and retires both original250ms/1000ms intervals',async()=>{const f=fixture();assert.deepEqual([...f.intervals.values()].map(x=>x.ms),[250,1000]);const wait=f.model.waitForGameplayPath({isCurrent:()=>true});f.model.dispose();await assert.rejects(wait,{name:'AbortError',message:'EAGLER_RUNTIME_SESSION_SUPERSEDED'});assert.equal(f.timeouts.size,0);assert.equal(f.intervals.size,0);});

test('labels follow the selected NAT4 and Swarm routes', async () => {
 const f=fixture();
 let stats=rtcStats(), remote={type:'srflx',protocol:'udp',foundation:'48352next'};
 f.peer.pc.getStats=async()=>stats;
 f.peer.pc.sctp={transport:{iceTransport:{
  getRemoteCandidates:()=>[{type:'srflx',protocol:'udp',foundation:'48352next'}],
  getSelectedCandidatePair:()=>({remote}),
 }}};
 const label=async()=>{await f.model.sampleQuality();f.model.refresh();return f.model.getSnapshot().playerStatus[0].routeLabel;};
 assert.equal(await label(),'NAT4');
 remote={...remote,foundation:'48352'};
 assert.equal(await label(),undefined,'a prediction that lost ICE stays unlabeled');
 stats=rtcStats({remoteType:'relay'});remote={type:'relay',protocol:'udp',foundation:'3901'};
 assert.equal(await label(),undefined,'ordinary TURN stays TURN');
 f.context.swarmSelected=true;
 assert.equal(await label(),'Swarm');
 stats=rtcStats();remote={type:'srflx',protocol:'udp',foundation:'48352'};
 assert.equal(await label(),undefined,'a Swarm room can still connect directly');
 f.model.dispose();
});

test('native peer/path records preserve original array rejection and entry limits',()=>{const f=fixture();f.target.__eaglerNetplayRtcPaths=[[],{peer:1,path:'direct'},{peer:2,path:'turn'},{peer:3,path:'other'}];f.target.__eaglerNetplayLanPeers=[[],{player:0},{player:1},{player:2},{player:3}];const net=f.model.readNativeSnapshot();assert.deepEqual(net.rtcPaths.map(x=>x.peer),[1,2]);assert.deepEqual(net.lanPeers.map(x=>x.player),[0,1,2]);f.model.dispose();});

test('input recovery counters are shown independently of stable RTT and omitted when unsupported',()=>{
 const f=fixture();f.model.refresh();assert.equal(f.model.getSnapshot().diagnostics.runtimeNetplayRecoveryDiag,undefined);
 f.target.__eaglerNetplayInputRepairs=31;f.target.__eaglerNetplayMissingInputs=4;f.model.refresh();
 assert.match(f.model.getSnapshot().diagnostics.runtimeNetplayRecoveryDiag,/diagnostics.inputRecovery.*"repairs":31.*"missing":4/);
 f.context.spectator=true;f.model.refresh();assert.equal(f.model.getSnapshot().diagnostics.runtimeNetplayRecoveryDiag,undefined);f.model.dispose();
});

for (const spectator of [false,true]) test(`native stopped game exposes an actionable return for spectator=${spectator}`,async()=>{
 const f=fixture(); f.context.spectator=spectator; f.target.__eaglerNetplayFailed=true;
 f.target.__eaglerNetplayError='native simulation stopped'; f.model.refresh();
 assert.equal(f.model.getSnapshot().connection.ended,true);
 assert.equal(f.model.getSnapshot().connection.hidden,false);
 assert.equal(f.model.getSnapshot().returnToRoom,true);
 assert.equal(f.model.getSnapshot().calibrationEligible,false);
 assert.equal(f.model.readNativeSnapshot().error,'native simulation stopped');
 await assert.rejects(f.model.waitForGameplayPath({isCurrent:()=>true}),/native simulation stopped/);
 f.model.dispose();
});
