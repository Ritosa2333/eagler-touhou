// Real shared relay + production shell. --fixtures substitutes the private
// canonical-state probe, whose native game code is linked from production objects.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {resolve,extname} from 'node:path';
import {launchRoomBrowser} from './browser.mjs';
import {createHash} from 'node:crypto';
import {repo, runtime, buildRoot} from './paths.mjs';
const relayRoot=resolve(process.env.TH15_RELAY_ROOT||resolve(repo,'services/relay/src'));
const fixtures=process.argv.includes('--fixtures');
const returnAudioOnly=process.argv.includes('--return-audio-only');
const lifecycleOnly=process.argv.includes('--lifecycle-only')||process.env.TH15_TEST_LIFECYCLE_ONLY==='1';
const uninterruptedFrames=Number(process.env.TH15_TEST_UNINTERRUPTED_FRAMES||0);
const uninterruptedOnly=process.argv.includes('--uninterrupted-only');
assert.ok(Number.isInteger(uninterruptedFrames)&&uninterruptedFrames>=0);
if(returnAudioOnly&&(fixtures||lifecycleOnly||uninterruptedOnly))throw Error('Return audio requires the production two-player scenario');
if(lifecycleOnly&&uninterruptedOnly)throw Error('Choose one focused spectator scenario');
if(uninterruptedFrames||uninterruptedOnly)assert.ok(fixtures&&uninterruptedFrames>0,'long-run comparison requires --fixtures and a positive TH15_TEST_UNINTERRUPTED_FRAMES');
// Chapter bonus tally counters are presentation. Retain the stage-clear gate.
const gameplay=values=>[...values.slice(0,7),...values.slice(8,12),values[13]&~0x1800,values[13]&0x100?values[14]:0];
const probes=resolve(buildRoot,'spectator-stage');
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const productionBuild=JSON.parse(await readFile(resolve(buildRoot,'build.json'),'utf8'));
const productionManifest=JSON.parse(await readFile(resolve(runtime,'manifest.json'),'utf8'));
const productionWasm=await readFile(resolve(runtime,'th15.wasm'));
const productionLoader=await readFile(resolve(runtime,'th15.mjs'));
const productionLoaderSha=sha256(await readFile(resolve(buildRoot,'th15.mjs')));
assert.equal(productionBuild.features?.multiplayer,true,'TH15_OUTPUT must be a multiplayer build');
assert.equal(sha256(productionWasm),productionBuild.sha256,'packaged Runtime WASM must match TH15_OUTPUT/build.json');
assert.equal(productionManifest.execution?.sha256,productionBuild.sha256,'production manifest must name TH15_OUTPUT WASM');
assert.equal(sha256(productionLoader),productionLoaderSha,'packaged Runtime loader must match TH15_OUTPUT loader');
assert.equal(productionManifest.execution?.loaderSha256,productionLoaderSha,'production manifest must name TH15_OUTPUT loader');
const fixtureBuild=fixtures?JSON.parse(await readFile(resolve(probes,'build.json'),'utf8')):null;
if(fixtures){
 assert.equal(fixtureBuild.productionWasm,productionBuild.sha256,'spectator fixture must link to this TH15_OUTPUT production WASM');
 assert.equal(fixtureBuild.productionLoaderSha256,productionLoaderSha,'spectator fixture must link to this TH15_OUTPUT loader');
 assert.equal(sha256(await readFile(resolve(probes,'th15.wasm'))),fixtureBuild.sha256,'spectator fixture WASM must match its build.json');
 assert.equal(sha256(await readFile(resolve(probes,'th15.mjs'))),fixtureBuild.loaderSha256,'spectator fixture loader must match its build.json');
}
const buildIdentity={productionWasm:productionBuild.sha256,productionLoader:productionLoaderSha,
 productionManifestWasm:productionManifest.execution.sha256,productionManifestLoader:productionManifest.execution.loaderSha256,
 fixtureWasm:fixtureBuild?.sha256??null,fixtureProductionWasm:fixtureBuild?.productionWasm??null};
const out=resolve(probes,process.env.TH15_TEST_EVIDENCE_NAME||(returnAudioOnly?'relay-return-audio':fixtures?'relay-fixture':'relay-production'));await mkdir(out,{recursive:true});let passReport=null;
const archive=await readFile(process.env.TH15_TEST_ARCHIVE);let options=[],relayLog='',browser;
assert.ok(process.env.TH15_TEST_SHARED_FONTS,'Set TH15_TEST_SHARED_FONTS');
const sharedFonts=resolve(process.env.TH15_TEST_SHARED_FONTS);
const relay=spawn(process.execPath,[resolve(relayRoot,'netplay-relay.mjs')],{cwd:relayRoot,windowsHide:true,
 env:{...process.env,EAGLER_NETPLAY_PUBLIC_NICKNAMES:'0',EAGLER_NETPLAY_RELAY_HOST:'127.0.0.1',EAGLER_NETPLAY_RELAY_PORT:'0',EAGLER_NETPLAY_STUN_URLS:''},stdio:['ignore','pipe','pipe']});
relay.stderr.on('data',b=>relayLog+=b);
const relayPort=await new Promise((yes,no)=>{const timer=setTimeout(()=>no(Error('Relay startup timeout '+relayLog)),15000);relay.stdout.on('data',b=>{relayLog+=b;const m=relayLog.match(/listening ws:\/\/127\.0\.0\.1:(\d+)/);if(m){clearTimeout(timer);yes(Number(m[1]));}});relay.once('exit',code=>{clearTimeout(timer);no(Error('Relay exited '+code+' '+relayLog));});});
const html=`<!doctype html><meta charset="utf-8"><style>body{margin:0}iframe{width:640px;height:480px;border:0}</style><script>
window.events=[];window.ready=new Set();window.__eaglerPrepareManagedRuntimeDataV1=async()=>({buffer:await(await fetch('/data')).arrayBuffer()});
addEventListener('message',e=>{if(e.data?.protocol==='eagler-touhou/1'){events.push(e.data);if(e.data.event==='ready')ready.add(e.data.epoch);}});
window.runtimeEpochs={};window.addRuntime=(seat,epoch=seat+1)=>{const f=document.createElement('iframe');f.id='p'+seat;runtimeEpochs[seat]=epoch;f.src='/runtime/th15.html?managedData=1&hosted=1&runtimeEpoch='+epoch;document.body.append(f);};
window.rpc=(seat,command,fields={})=>new Promise((yes,no)=>{const f=document.querySelector('#p'+seat),request=crypto.randomUUID();const timer=setTimeout(()=>{removeEventListener('message',listen);no(Error('RPC '+command+' timeout'));},60000);function listen(e){if(e.source===f.contentWindow&&e.data?.request===request){clearTimeout(timer);removeEventListener('message',listen);e.data.ok?yes(e.data):no(Error(e.data.error));}}addEventListener('message',listen);f.contentWindow.postMessage({protocol:'eagler-touhou/1',game:'th15',epoch:runtimeEpochs[seat]??seat+1,request,command,...fields},location.origin);});
window.launchRuntime=async (seat,launchSerial=1)=>{const o=await(await fetch('/options')).json();await rpc(seat,'configure',{music:'none',options:o[seat],sharedResources:['msgothic.ttc','unifont.otf'].map(name=>({path:'/'+name,url:'/shared/'+name}))});await rpc(seat,'launch',{launchSerial});};
</script>`;
const httpFailures=[];
const server=createServer(async(req,res)=>{let path='/';try{path=new URL(req.url,'http://localhost').pathname;
 if(path==='/'){res.setHeader('Content-Type','text/html');res.end(html);return;}
 if(path==='/data'){res.end(archive);return;}if(path==='/options'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(options));return;}
 if(path==='/shared/msgothic.ttc'||path==='/shared/unifont.otf'){res.end(await readFile(resolve(sharedFonts,path.slice(8))));return;}
 if(!path.startsWith('/runtime/')||path.includes('..')){httpFailures.push({path,status:404,reason:'not-a-runtime-route'});res.writeHead(404).end();return;}
 const name=path.slice(9),assetName=name==='th15-application.wasm'?'th15.wasm':name;
 const fixtureAsset=fixtures&&(/^th15\.(?:mjs|wasm)$/.test(name)||name==='th15-application.wasm');
 const file=resolve(fixtureAsset?probes:runtime,assetName);
 if(!file.startsWith(runtime+'\\')&&!file.startsWith(probes+'\\')&&!file.startsWith(runtime+'/')&&!file.startsWith(probes+'/'))throw Error('Unsafe path');
 res.setHeader('Content-Type',({'.mjs':'application/javascript','.wasm':'application/wasm','.json':'application/json','.html':'text/html','.css':'text/css'})[extname(file)]||'application/octet-stream');res.end(await readFile(file));
 }catch(e){httpFailures.push({path,status:404,reason:String(e)});res.writeHead(404).end(String(e));}});
await new Promise(yes=>server.listen(0,'127.0.0.1',yes));const base='http://127.0.0.1:'+server.address().port,sockets=[],reports=[],endpointIdentity=[],ownedContexts=new Set(),cleanupWarnings=[];
 async function wait(check,label,ms=15000){const until=Date.now()+ms;for(;;){const value=await check();if(value)return value;if(Date.now()>until)throw Error(label+' timeout '+relayLog);await new Promise(r=>setTimeout(r,20));}}
async function open(query){const ws=new WebSocket('ws://127.0.0.1:'+relayPort+'/?'+query),r={ws,messages:[],closed:false};sockets.push(ws);ws.addEventListener('message',e=>{if(typeof e.data==='string')r.messages.push(JSON.parse(e.data));});ws.addEventListener('close',()=>r.closed=true);await wait(()=>ws.readyState===1||r.closed,'lobby connect');assert.equal(ws.readyState,1);return r;}
const latest=r=>r.messages.findLast(m=>m.room)?.room;
async function send(r,message,predicate){const at=r.messages.length;r.ws.send(JSON.stringify(message));await wait(()=>r.messages.slice(at).some(m=>m.type==='error'||predicate(m)),'lobby '+message.type);const error=r.messages.slice(at).find(m=>m.type==='error');if(error)throw Error(error.error);return r.messages.slice(at).find(predicate);}
try{
 const rendererArgs=process.env.TH15_TEST_SOFTWARE_RENDERER==='1'?['--use-angle=swiftshader','--enable-unsafe-swiftshader']:['--enable-gpu','--use-gl=angle','--use-angle=d3d11'];
 browser=await launchRoomBrowser({args:['--autoplay-policy=no-user-gesture-required',...rendererArgs,'--disable-background-timer-throttling','--disable-renderer-backgrounding']});
 for(const count of returnAudioOnly?[2]:(process.env.TH15_TEST_PLAYER_COUNTS||'2,3').split(',').map(Number)){
  assert.ok(count===2||count===3);
  const room='th15mp-'+(7400+count),members=[],lobbies=[];
  for(let seat=0;seat<count;seat++){
   const client='spectator_lab_'+count+'_'+seat,member='spectator_member_'+count+'_'+seat;members.push({client,member});
   const lobby=await open(new URLSearchParams({room,lobby:client,member,intent:seat?'join':'create',players:String(count),difficulty:'1'}));lobbies.push(lobby);
   await send(lobby,{type:'take-seat',seat,loadout:seat},m=>m.room?.seats?.[seat]?.clientId===client);
  }
  const directory=await open('directory=1&member=stage_directory_'+count);await wait(()=>directory.messages.some(m=>m.type==='directory'),'directory');
  const snapshot=directory.messages.findLast(m=>m.type==='directory');assert.ok(snapshot.rooms.some(r=>r.code===String(7400+count)&&r.players===count&&r.phase==='lobby'&&!r.joinable),'full waiting room remains discoverable for observer admission');
  // The waiting-room observer occupies no seat; its Runtime joins only later.
  const viewerId='stage_waiting_'+count,viewerMember='stage_waiting_member_'+count;
  const observer=await open(new URLSearchParams({room,lobby:viewerId,member:viewerMember,intent:'join'}));lobbies.push(observer);
  await send(observer,{type:'spectate'},m=>m.room?.spectatorCount===1);assert.deepEqual(latest(observer).seats.slice(0,count).map(s=>s.clientId),members.map(m=>m.client));
  for(let seat=0;seat<count;seat++)await send(lobbies[seat],{type:'set-ready',ready:true},m=>m.room?.seats?.[seat]?.ready);
  await wait(()=>latest(lobbies[0]).seats.slice(0,count).every(s=>s?.ready),'all ready');
  const started=await send(lobbies[0],{type:'start',adonisMode:1,inputDelay:2,inputDelayAuto:false,predictionReserve:2},m=>m.type==='start');
  options=Array.from({length:count+1},(_,seat)=>({netplayMode:'lan',netplayUrl:'ws://127.0.0.1:'+relayPort+'/?'+new URLSearchParams({room,run:String(started.serial),member:seat<count?members[seat].member:viewerMember}),netplayPlayer:seat<count?seat:null,netplayPlayerCount:count,netplayDifficulty:1,netplaySeed:417,netplayLoadouts:Array.from({length:count},(_,character)=>({character,shot:0})),netplayInputDelay:2,netplayInputDelayAuto:false,netplayAdonisMode:1,netplayPredictionLimit:0,netplayPredictionReserve:2,netplaySpectator:seat===count,netplaySpectatorId:seat===count?viewerId:'',netplaySpectatorCount:1,netplayChallengeMode:false,thpracEnabled:false,renderScale:1}));
  // Each participant has its own browser context and renderer. Loading a new
  // WASM/font set must not block the existing players' or viewer's event loop.
  const contexts=[],pages=new Map(),epochs=new Map(),errors=[],endpoints=[];
  const closeContexts=async()=>{for(const context of contexts.splice(0)){ownedContexts.delete(context);try{await context.close();}catch(error){cleanupWarnings.push('browser context close: '+String(error));}}};
  const frame=seat=>pages.get(seat).frames().find(f=>f.url().includes('runtimeEpoch='+epochs.get(seat)));
  const add=async (seat,epoch=seat+1)=>{console.log('TH15 '+count+'p loading seat '+seat+' epoch '+epoch);epochs.set(seat,epoch);const context=await browser.createBrowserContext();contexts.push(context);ownedContexts.add(context);const page=await context.newPage();pages.set(seat,page);
   const endpoint={count,seat,runtimeEpoch:epoch,productionManifestWasm:productionBuild.sha256,productionManifestLoader:productionLoaderSha,
    expectedWasm:fixtures?fixtureBuild.sha256:productionBuild.sha256,expectedLoader:fixtures?fixtureBuild.loaderSha256:productionLoaderSha};endpoints.push(endpoint);endpointIdentity.push(endpoint);
   page.on('response',response=>{const path=new URL(response.url()).pathname;
    if(path==='/runtime/th15-application.wasm'||path==='/runtime/th15.wasm'){
     endpoint.wasmRequest=path;endpoint.wasmStatus=response.status();
     void response.buffer().then(bytes=>{endpoint.wasmBytes=bytes.length;endpoint.wasm=sha256(bytes);}).catch(error=>{endpoint.responseError=String(error);});
    }
    if(path==='/runtime/th15.mjs'){endpoint.loaderStatus=response.status();void response.buffer().then(bytes=>{endpoint.loaderBytes=bytes.length;endpoint.loader=sha256(bytes);}).catch(error=>{endpoint.responseError=String(error);});}
   });
   page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')console.log('browser:',m.text());});await page.goto(base,{waitUntil:'domcontentloaded',timeout:120000});await page.evaluate(({seat,epoch})=>addRuntime(seat,epoch),{seat,epoch});await page.waitForFunction(e=>ready.has(e),{timeout:120000},epoch);
   const f=frame(seat),endpointManifest=await f.evaluate(async()=>{const r=await fetch('./manifest.json');return r.ok?await r.json():null;});
   assert.equal(endpointManifest?.execution?.sha256,productionBuild.sha256,'seat '+seat+' served production manifest identity');
   assert.equal(endpointManifest?.execution?.loaderSha256,productionLoaderSha,'seat '+seat+' served production loader identity');
   if(fixtures)await frame(seat).evaluate(longRun=>{
    const start=Module._th15_mp_start;
    Module._th15_mp_start=()=>{
     if(!start())return 0;
     if(!Module._th15_spectator_lab_watch(longRun))throw Error('Could not install spectator frame callbacks');
     return 1;
    };
    Module.spectatorLabStates=new Map();Module.spectatorLabGroups=new Map();Module.spectatorLabRows=new Map();Module.spectatorLabTrace=frame=>{const p=Module._th15_spectator_lab_state()>>>2;Module.spectatorLabStates.set(frame,Array.from(Module.HEAPU32.subarray(p,p+16)));const g=Module._th15_spectator_lab_groups()>>>2;Module.spectatorLabGroups.set(frame,Array.from(Module.HEAPU32.subarray(g,g+6)));const r=Module._th15_spectator_lab_rows()>>>2;if(!longRun)Module.spectatorLabRows.set(frame,Array.from(Module.HEAPU32.subarray(r+1,r+1+Module.HEAPU32[r])));if(frame===Module.spectatorLabNext&&!Module._th15_spectator_lab_next())throw Error('Native next stage failed');};},uninterruptedFrames>0);
   await page.evaluate(s=>launchRuntime(s),seat);await wait(()=>endpoint.wasm&&endpoint.loader,'seat '+seat+' runtime binary identity');
   assert.equal(endpoint.wasmStatus,200,'seat '+seat+' WASM response must be HTTP 200 at '+endpoint.wasmRequest);
   assert.equal(endpoint.loaderStatus,200,'seat '+seat+' loader response must be HTTP 200');
   assert.equal(endpoint.wasm,endpoint.expectedWasm,'seat '+seat+' loaded expected WASM');assert.equal(endpoint.loader,endpoint.expectedLoader,'seat '+seat+' loaded expected loader');
   endpoint.productionManifestMatched=true;endpoint.loadedWasm=endpoint.wasm;endpoint.loadedLoader=endpoint.loader;
  };
  for(let seat=0;seat<count;seat++)await add(seat);
  console.log('TH15 '+count+'p players launched');
  const observing=setInterval(async()=>{try{console.log(JSON.stringify(await Promise.all(Array.from({length:count},(_,seat)=>frame(seat).evaluate(()=>{const p=Module._th15_mp_status()>>>2,c=Module._th15_mp_calibration_status()>>>2;return {status:Array.from(Module.HEAPU32.subarray(p,p+24)),calibration:Array.from(Module.HEAPU32.subarray(c,c+32)),phase:Module._th15_phase(),error:document.querySelector('#error').textContent,transport:globalThis.__eaglerPeerTransport?.route};})))));}catch{}},10000);
  try{await frame(0).waitForFunction(()=>{const p=Module._th15_mp_status()>>>2;return Module.HEAPU32[p+3]>=300||Module.HEAPU32[p+22]||globalThis.__eaglerNetplayFailed||document.querySelector('#error').textContent;},{timeout:60000});}finally{clearInterval(observing);}
  assert.equal(await frame(0).evaluate(()=>{const p=Module._th15_mp_status()>>>2;return Module.HEAPU32[p+22];}),0,await frame(0).evaluate(()=>{const p=Module._th15_spectator_lab_publication?.();return p?new TextDecoder().decode(Module.HEAPU8.subarray(p,Module.HEAPU8.indexOf(0,p))):'P1 optional spectator publication failed';}));
  for(let seat=0;seat<count;seat++)assert.equal(await frame(seat).$eval('#error',e=>e.textContent),'');
  await add(count);const viewer=frame(count);
  const read=f=>f.evaluate(()=>{const error=document.querySelector('#error').textContent;if(error)throw Error('Native spectator: '+error);const p=Module._th15_mp_spectator_state();return p?JSON.parse(new TextDecoder().decode(Module.HEAPU8.subarray(p,Module.HEAPU8.indexOf(0,p)))):null;});
  await wait(async()=>{const s=await read(viewer);return s&&s.position>=150;},'late native restore',60000);
  const initialViewerState=await read(viewer);console.log("TH15 normal viewer playback",initialViewerState.position);
  let playbackControlCount=0,controlsAtSourceTransition=null;
  const control=async(action,target,activeFrame=frame(count))=>{playbackControlCount++;const state=await read(activeFrame);return pages.get(count).evaluate(({count,state,action,target})=>rpc(count,'spectator-playback',{run:state.run,action,...(target===undefined?{}:{frame:target})}),{count,state,action,target});};
  assert.ok(initialViewerState&&!initialViewerState.paused&&!initialViewerState.seeking,'late viewer must start in playable history state');
  if(returnAudioOnly){
   // Returning while paused skips the next spectator tick. Reuse that
   // document at P1 and the previous P2 as a control with the same mixer.
   await control('pause');
   await wait(async()=>{const s=await read(viewer);return s.paused&&!s.seeking;},'pause before returning');
   const pausedAt=(await read(viewer)).position;
   await new Promise(r=>setTimeout(r,350));
   assert.equal((await read(viewer)).position,pausedAt);
   const nextRoom='th15mp-7412',participants=[count,1],next=[];
   for(const i of participants)await frame(i).evaluate(()=>{window.previousModule=Module;});
   await Promise.all([0,1,count].map(i=>pages.get(i).evaluate(i=>rpc(i,'return-room',{leaveRun:true,launchSerial:1}),i)));
   for(const [seat,index] of participants.entries()){
    const client='return_player_'+seat,member='return_member_'+seat;
    const lobby=await open(new URLSearchParams({room:nextRoom,lobby:client,member,intent:seat?'join':'create',players:'2',difficulty:'1'}));
    await send(lobby,{type:'take-seat',seat,loadout:seat},m=>m.room?.seats?.[seat]?.clientId===client);
    next.push({lobby,member});
    await frame(index).evaluate(()=>{
     // Music is disabled. Count real Web Audio starts, not the game's
     // requested volume or a context which can be running but silent.
     const pool=Module.eaglerSfxOutput,play=pool.start;
     window.effectStarts=0;
     pool.start=function(voice){const result=play.call(this,voice);if(voice.node)++window.effectStarts;return result;};
    });
   }
   for(const [seat,{lobby}] of next.entries())await send(lobby,{type:'set-ready',ready:true},m=>m.room?.seats?.[seat]?.ready);
   await wait(()=>latest(next[0].lobby).seats.slice(0,2).every(s=>s?.ready),'ready after spectator return');
   const run=await send(next[0].lobby,{type:'start',adonisMode:1,inputDelay:2,inputDelayAuto:false,predictionReserve:2},m=>m.type==='start');
   for(const [seat,index] of participants.entries()){
    const url=new URL(options[seat].netplayUrl);
    url.search=new URLSearchParams({room:nextRoom,run:String(run.serial),member:next[seat].member});
    options[index]={...options[seat],netplayUrl:url.href,netplaySpectatorCount:0};
   }
   await Promise.all(participants.map(i=>pages.get(i).evaluate(i=>launchRuntime(i,2),i)));
   const returnAudio=await Promise.all(participants.map(async i=>{
    const player=frame(i);
    await player.waitForFunction(()=>Module.HEAPU32[(Module._th15_mp_status()>>>2)+3]>=500,{timeout:70000});
    return player.evaluate(()=>({sameRuntime:window.previousModule===Module,frame:Module.HEAPU32[(Module._th15_mp_status()>>>2)+3],effects:window.effectStarts,
     context:Module.eaglerSfxOutput.context.state,error:document.querySelector('#error').textContent}));
   }));
   console.log('TH15 player audio after paused viewer return',JSON.stringify(returnAudio));
   for(const [seat,output] of returnAudio.entries()){
    assert.equal(output.error,'');assert.ok(output.sameRuntime);assert.equal(output.context,'running');
    assert.ok(output.effects>1,'P'+(seat+1)+' missing effects after spectator return');
   }
   assert.deepEqual(errors,[]);
   const row={count,pausedAt,returnAudio,endpoints};
   reports.push(row);console.log(JSON.stringify(row));
   await closeContexts();
   continue;
  }
  await new Promise(r=>setTimeout(r,350));const entryProgress=await read(viewer);
  assert.equal(entryProgress.paused,false,'late viewer history playback remains unpaused');assert.equal(entryProgress.seeking,false,'late viewer history playback is not seeking');
  assert.ok(entryProgress.received>initialViewerState.received,'late viewer keeps receiving confirmed history');
  assert.ok(entryProgress.position>initialViewerState.position,'late viewer advances through its initial history target');
  let uninterrupted=null;
  if(uninterruptedFrames){
   const start=initialViewerState.min,end=start+uninterruptedFrames;let compared=start;const deadline=Date.now()+900000;
   while(compared<end){
    const state=await read(viewer);assert.ok(!state.paused&&!state.seeking,'normal playback must remain untouched');
    const until=Math.min(end,state.position);
    if(until>=compared+120||until===end){
     const take=f=>f.evaluate(({from,to})=>Array.from({length:to-from},(_,i)=>Module.spectatorLabStates.get(from+i+1)??null),{from:compared,to:until});
     const actual=await take(viewer);
     for(let source=0;source<count;++source){const expected=await take(frame(source));
      for(let i=0;i<actual.length;++i){const at=compared+i+1;assert.ok(actual[i]&&expected[i],'missing normal-play frame '+at);
       assert.deepEqual(gameplay(actual[i]),gameplay(expected[i]),'normal-play native divergence source '+source+' frame '+at);}}
     compared=until;console.log('TH15 uninterrupted native agreement '+compared);
     await writeFile(resolve(out,'progress.json'),JSON.stringify({compared,start,end,controls:playbackControlCount}));
    }
    assert.ok(Date.now()<deadline,'normal playback comparison deadline');await new Promise(r=>setTimeout(r,500));
   }
   assert.equal(playbackControlCount,0);assert.deepEqual(errors,[]);
   uninterrupted={start,end,frames:compared-start,controls:0,sourceCount:count,collisionProtection:'symmetric private fixture, active game simulation'};
   if(uninterruptedOnly){
    const row={count,fixtures,uninterrupted,canonicalEquality:true,endpoints,state:await read(viewer)};reports.push(row);console.log(JSON.stringify(row));
    for(let seat=0;seat<=count;seat++)await frame(seat).evaluate(()=>{Module._th15_loop_stop();Module._th15_mp_close();});
    await closeContexts();for(const socket of sockets.splice(0))socket.close();
    passReport={status:'PASS',buildIdentity,reports,httpFailures,cleanupWarnings};await writeFile(resolve(out,'report.json'),JSON.stringify(passReport,null,2)+'\n');continue;
   }
  }
   await control('live');const liveSetupRequest=await read(viewer);assert.ok(liveSetupRequest,'Stage1 Live request did not produce playback state');
   const fixedSetupTarget=liveSetupRequest.target;await wait(async()=>{const s=await read(viewer);return s.following&&!s.paused&&!s.seeking&&s.position>=fixedSetupTarget;},'Stage1 fixed Live target before controls or source transition',fixtures?120000:30000);
  const stageOneLiveSetup={initialFollowing:initialViewerState.following,initialTarget:initialViewerState.target,initialPosition:initialViewerState.position,
   initialReceived:initialViewerState.received,historyAdvancedTo:entryProgress.position,followingAfterLive:true};
  if(lifecycleOnly){
   assert.equal(fixtures,false,'focused lifecycle requires the final production Runtime, not the fixture build');
   const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
   const status=async seat=>frame(seat).evaluate(()=>Array.from(Module.HEAPU32.subarray(Module._th15_mp_status()>>>2,(Module._th15_mp_status()>>>2)+24)));
   const healthy=async seat=>{const result=await frame(seat).evaluate(()=>{const p=Module._th15_mp_status()>>>2,e=Module._th15_mp_error(),end=Module.HEAPU8.indexOf(0,e);return {status:Array.from(Module.HEAPU32.subarray(p,p+24)),error:document.querySelector('#error')?.textContent||'',nativeError:new TextDecoder().decode(Module.HEAPU8.subarray(e,end<0?e+256:end)),failed:!!globalThis.__eaglerNetplayFailed};});
    assert.equal(result.error,'','seat '+seat+' shell error');assert.equal(result.nativeError,'','seat '+seat+' native error');assert.equal(result.failed,false,'seat '+seat+' host reports a failure');
    assert.equal(result.status[19],1,'seat '+seat+' transport remains open');assert.equal(result.status[23],0,'seat '+seat+' native status has no error');return result.status;};
   const sampleOneX=async label=>{const before=await read(frame(count)),sourceBefore=await Promise.all(Array.from({length:count},async(_,seat)=>(await status(seat))[3])),startedAt=Date.now();
    assert.ok(before&&!before.paused&&!before.seeking,label+' must begin in normal playback');await delay(1200);
    const elapsed=(Date.now()-startedAt)/1000,after=await read(frame(count)),sourceAfter=await Promise.all(Array.from({length:count},async(_,seat)=>(await status(seat))[3]));
    const sourceDelta=Math.max(...sourceAfter.map((value,index)=>value-sourceBefore[index])),viewerDelta=after.position-before.position;
    assert.ok(after&&!after.paused&&!after.seeking,label+' must remain normal playback');assert.ok(sourceDelta>=20,label+' source did not advance enough to measure pacing');
    assert.ok(viewerDelta>0,label+' native viewer did not advance');assert.ok(viewerDelta<=sourceDelta+Math.max(10,Math.ceil(sourceDelta*.3)),label+' advanced faster than source: '+JSON.stringify({viewerDelta,sourceDelta,elapsed}));
    for(let seat=0;seat<count;seat++)await healthy(seat);await healthy(count);
    return {elapsedSeconds:elapsed,sourceFrames:sourceDelta,viewerFrames:viewerDelta,viewerToSourceRatio:Number((viewerDelta/sourceDelta).toFixed(3)),initialPosition:before.position,finalPosition:after.position,
     initialEdge:before.edge,finalEdge:after.edge,initialTarget:before.target,finalTarget:after.target,following:after.following,paused:after.paused,seeking:after.seeking};};
   const initialOneX=await sampleOneX('initial history playback');
   const liveCompleted=await read(frame(count)),liveOneX=await sampleOneX('passive playback after explicit Live');
   assert.equal(liveOneX.initialTarget,liveCompleted.target,'new source frames moved the fixed Live target');
   const sourceBeforeLocalPause=await Promise.all(Array.from({length:count},async(_,seat)=>(await status(seat))[3]));
   await control('pause');const localPaused=await read(frame(count));await delay(17050);const localPausedAfter=await read(frame(count));
   assert.equal(localPausedAfter.position,localPaused.position,'local pause advanced the native cursor');assert.ok(localPausedAfter.paused&&!localPausedAfter.seeking,'local pause state changed during the 17-second hold');
   const sourceDuringLocalPause=await Promise.all(Array.from({length:count},async(_,seat)=>(await status(seat))[3]));
   assert.ok(sourceDuringLocalPause.some((value,index)=>value>sourceBeforeLocalPause[index]),'source did not keep publishing during the local pause');
   for(let seat=0;seat<count;seat++)await healthy(seat);await healthy(count);
   const localPause={durationMs:17050,positionBefore:localPaused.position,positionAfter:localPausedAfter.position,
    receivedBefore:localPaused.received,receivedAfter:localPausedAfter.received,sourceAdvanced:true,healthy:true};
   await control('play');await wait(async()=>{const s=await read(frame(count));return s&&!s.paused&&!s.seeking&&s.position>s.min+1100;},'history playback resumes before seek-pause test',120000);
   const readyToSeek=await read(frame(count)),seekTarget=readyToSeek.min+600;
   assert.ok(readyToSeek.position-seekTarget>500,'not enough retained native ticks for a visible in-flight seek');
   await control('seek',seekTarget);const seekStart=await wait(async()=>{const s=await read(frame(count));return s?.seeking?s:null;},'native backward seek becomes active',10000);
   const seekProgress=await wait(async()=>{const s=await read(frame(count));return s?.seeking&&s.position>readyToSeek.min?s:null;},'native seek progresses before Pause',10000);
   await control('pause');await wait(async()=>{const s=await read(frame(count));return s?.paused&&!s.seeking;},'Pause cancels active native seek',10000);
   const seekPaused=await read(frame(count));await delay(450);const seekPausedAfter=await read(frame(count));assert.equal(seekPausedAfter.position,seekPaused.position,'cursor moved after Pause canceled seek');
   assert.ok(seekPaused.position<=readyToSeek.position&&seekPaused.position>=readyToSeek.min,'Pause did not retain the reached native seek position');
   const seekPause={target:seekTarget,positionBeforeSeek:seekStart.position,positionAtPauseRequest:seekProgress.position,
    positionAfterPause:seekPaused.position,seekingBeforePause:true,seekingAfterPause:seekPaused.seeking,pausedAfterPause:seekPaused.paused};
   for(let seat=0;seat<count;seat++)await healthy(seat);await healthy(count);
    await control('live');const returnLiveRequest=await read(frame(count));assert.ok(returnLiveRequest,'return-to-Live request did not produce playback state');
    const returnLiveTarget=returnLiveRequest.target;await wait(async()=>{const s=await read(frame(count));return s?.following&&!s.seeking&&!s.paused&&s.position>=returnLiveTarget;},'return to fixed Live target before source idle',30000);
    const identity={clientId:viewerId,memberId:viewerMember,run:String(liveCompleted.run),lobbySerial:String(started.serial)};
   const reentries=[];let activeViewer=frame(count),activeEpoch=epochs.get(count);
   for(let cycle=1;cycle<=2;cycle++){
    const previousEpoch=activeEpoch,before=await read(activeViewer);assert.equal(String(before.run),identity.run,'active receiver run changed before re-entry');
    await activeViewer.evaluate(()=>{Module._th15_loop_stop();Module._th15_mp_close();});
     const oldContext=pages.get(count).browserContext();const oldContextIndex=contexts.indexOf(oldContext);if(oldContextIndex>=0)contexts.splice(oldContextIndex,1);ownedContexts.delete(oldContext);
     try{await oldContext.close();}catch(error){cleanupWarnings.push('re-entry context close: '+String(error));}
    await send(observer,{type:'leave-spectator'},m=>m.room?.spectatorCount===0);assert.equal(latest(observer)?.spectatorCount,0,'leave-spectator did not release the existing lobby claim');
    await send(observer,{type:'spectate'},m=>m.room?.spectatorCount===1);
    const epoch=2000+cycle;activeEpoch=epoch;
    await add(count,epoch);activeViewer=frame(count);
    await wait(async()=>{const s=await read(activeViewer);return s&&String(s.run)===identity.run&&!s.paused&&!s.seeking&&s.position>=150;},'same-identity native receiver re-entry '+cycle,120000);
    const restored=await read(activeViewer);assert.equal(String(restored.run),identity.run);assert.ok(restored.position>=restored.min);
    const pacing=await sampleOneX('same-identity re-entry '+cycle);
     reentries.push({cycle,clientId:viewerId,memberId:viewerMember,run:identity.run,previousEpoch,runtimeEpoch:epoch,
      position:restored.position,min:restored.min,following:restored.following,pacing,leaveSpectatorCount:0,spectatorCount:latest(observer)?.spectatorCount});
    }
    for(let seat=0;seat<count;seat++)await frame(seat).evaluate(()=>Module._th15_loop_stop());
    const sourceIdleStart=await Promise.all(Array.from({length:count},async(_,seat)=>(await status(seat))[3]));await delay(17050);
    const sourceIdleEnd=await Promise.all(Array.from({length:count},async(_,seat)=>(await status(seat))[3]));
    assert.deepEqual(sourceIdleEnd,sourceIdleStart,'TH15 test-scheduler hold should stop source gameplay frames');
    for(let seat=0;seat<count;seat++)await healthy(seat);await healthy(count);const idleViewer=await read(frame(count));
    assert.ok(idleViewer&&!idleViewer.paused&&!idleViewer.seeking,'source idle caused spectator playback failure');
    const sourceIdle={durationMs:17050,method:'native RAF stop test-scheduler hold; netplay instance/socket retained; no pause-key or external-network claim',returnLiveTarget,
     sourceFramesBefore:sourceIdleStart,sourceFramesDuring:sourceIdleEnd,sourceStayedFixed:true,viewerPosition:idleViewer.position,
     viewerTransportOpen:(await status(count))[19]===1,allSourcesHealthy:true};
   assert.deepEqual(errors,[]);
   const lifecycle={count,fixtures:false,lifecycleOnly:true,identity,firstRuntimeEpoch:count+1,initialHistoryOneX:initialOneX,
    explicitLive:{target:liveCompleted.target,position:liveCompleted.position,edge:liveCompleted.edge,following:liveCompleted.following,passiveOneX:liveOneX},
    localPause,seekPause,sourceIdle,reentryCount:reentries.length,reentries,endpoints:endpoints.filter(e=>e.count===count),
    shellErrorCount:errors.length,allNativeTransportsOpen:true};
   reports.push(lifecycle);console.log(JSON.stringify(lifecycle));
   for(let seat=0;seat<=count;seat++)try{await frame(seat).evaluate(()=>{Module._th15_loop_stop();Module._th15_mp_close();});}catch(error){cleanupWarnings.push('native runtime close seat '+seat+': '+String(error));}
   await closeContexts();for(const socket of sockets.splice(0))try{socket.close();}catch(error){cleanupWarnings.push('lobby socket close: '+String(error));}
   passReport={status:'PASS',buildIdentity,reports,httpFailures,cleanupWarnings};await writeFile(resolve(out,'report.json'),JSON.stringify(passReport,null,2)+'\n');
   continue;
  }
  const compare=async(f,target)=>{const sample=await f.evaluate(()=>{const p=Module._th15_mp_spectator_state(),state=JSON.parse(new TextDecoder().decode(Module.HEAPU8.subarray(p,Module.HEAPU8.indexOf(0,p)))),at=state.position,q=Module._th15_spectator_lab_state()>>>2;return {frame:at,state,actual:Array.from(Module.HEAPU32.subarray(q,q+16)),groups:Array.from(Module.HEAPU32.subarray(Module._th15_spectator_lab_groups()>>>2,(Module._th15_spectator_lab_groups()>>>2)+6))};});
   if(target!==undefined)assert.equal(sample.frame,target,'canonical snapshot position');
   assert.equal(sample.actual[3],sample.frame,'canonical native frame must match captured playback position');
   await wait(async()=>{for(let seat=0;seat<count;seat++)if(!await frame(seat).evaluate(frame=>Module.spectatorLabStates.has(frame),sample.frame))return false;return true;},'source hashes at canonical snapshot frame '+sample.frame,30000);
   // Native Replay rebuilds the background and presentation VM owners. Keep
   // their counters in the evidence, while gameplay compares the semantic
   // digest (including projectiles/items), native frame, RNG and ECL state.

   for(let seat=0;seat<count;seat++){
    const expected=await frame(seat).evaluate(frame=>Module.spectatorLabStates.get(frame),sample.frame);
    if(gameplay(sample.actual).some((value,index)=>value!==gameplay(expected)[index])){
     const rows=await f.evaluate(()=>{const r=Module._th15_spectator_lab_rows()>>>2;return Array.from(Module.HEAPU32.subarray(r+1,r+1+Module.HEAPU32[r]));});
     const expectedRows=await frame(seat).evaluate(frame=>Module.spectatorLabRows.get(frame),sample.frame);
     await writeFile(resolve(out,'first-owner-difference.json'),JSON.stringify({frame:sample.frame,actual:sample.actual,expected,rows,expectedRows},null,2));
    }
    const groups=await frame(seat).evaluate(frame=>Module.spectatorLabGroups.get(frame),sample.frame);
    assert.deepEqual(gameplay(sample.actual),gameplay(expected),'canonical equality seat '+seat+' frame '+sample.frame+' | groups [resources,enemies,players,bullets,items,lasers] '+JSON.stringify({expected:groups,actual:sample.groups}));
   }
   return sample;};
  let followSamples=0,maxFollowLag=0,target=initialViewerState.min+Math.min(30,initialViewerState.edge-initialViewerState.min),automaticStageTwo=null;
  const runControls=async(stageOneTarget)=>{
   await control('pause');const paused=await read(viewer);await new Promise(r=>setTimeout(r,350));const pausedAfter=await read(viewer);assert.equal(pausedAfter.position,paused.position);assert.ok(pausedAfter.received>paused.received);
   if(stageOneTarget===undefined)target=paused.min+Math.min(30,paused.edge-paused.min);
   await control('seek',target);await wait(async()=>{const s=await read(viewer);return s.position===target&&!s.seeking;},'backward seek');if(fixtures)await compare(viewer,target);
   await control('play');await wait(async()=> (await read(viewer)).position>target,'play');await control('live');await wait(async()=>{const s=await read(viewer);return s.following&&!s.seeking&&s.position>=s.target;},'follow live',30000);
   const followStart=await frame(0).evaluate(()=>Module.HEAPU32[(Module._th15_mp_status()>>>2)+3]);
   await wait(async()=>{const s=await read(viewer);assert.ok(s.following&&!s.seeking&&!s.paused);++followSamples;maxFollowLag=Math.max(maxFollowLag,s.edge-s.position);const source=await frame(0).evaluate(()=>Module.HEAPU32[(Module._th15_mp_status()>>>2)+3]);return source>=followStart+120&&s.position>=s.target;},'sustained live follow',60000);
   // Normal playback retains its own cadence after the fixed Live target.
  };
  if(!fixtures)await runControls();
  if(fixtures){
   const scheduled=await frame(0).evaluate(()=>Module.HEAPU32[(Module._th15_mp_status()>>>2)+3]+180);
   controlsAtSourceTransition=playbackControlCount;
   for(let seat=0;seat<count;seat++)await frame(seat).evaluate(value=>Module.spectatorLabNext=value,scheduled);
   await wait(async()=> (await read(viewer))?.nodes.some(n=>n.kind==='stage'&&n.stage===2),'native stage two publication',60000);
   const node=(await read(viewer)).nodes.find(n=>n.kind==='stage'&&n.stage===2);
   await wait(async()=>{const s=await read(viewer),segment=s?.nodes.find(n=>n.kind==='stage'&&n.stage===2);if(!segment)return false;assert.ok(s.following,'observer lost Following across automatic Stage2 checkpoint');assert.equal(s.paused,false,'observer paused before first user control');return segment.id===node.id&&s.position>node.frame&&!s.seeking;},'automatic Stage2 segment follows without user controls',180000);
   const automatic=await compare(viewer);console.log("TH15 automatic stage two native agreement",automatic.frame);
   const controlsSinceSourceTransition=playbackControlCount-controlsAtSourceTransition;assert.equal(controlsSinceSourceTransition,0,'viewer controls must remain untouched from source Stage2 trigger through automatic canonical comparison');
   automaticStageTwo={nodeFrame:node.frame,viewerFrame:automatic.frame,following:automatic.state.following,paused:automatic.state.paused,seeking:automatic.state.seeking,sourceCount:count,canonicalMatched:true,controlsSinceSourceTransition,stageOneLiveSetup:true};
   await runControls(target);
   await wait(async()=> (await read(viewer)).edge>=node.frame+620,'stage two 600-frame confirmed tail',360000);
   await control('pause');await control('seek',node.frame+30);await wait(async()=>{const s=await read(viewer);return s.position===node.frame+30&&!s.seeking;},'stage two seek');
   await compare(viewer,node.frame+30);
   await control('seek',node.frame+600);await wait(async()=>{const s=await read(viewer);return s.position===node.frame+600&&!s.seeking;},'stage two 600-frame future seek',360000);
   await compare(viewer,node.frame+600);console.log("TH15 stage two future native agreement",node.frame+600);
   await control('seek',target);await wait(async()=>{const s=await read(viewer);return s.position===target&&!s.seeking;},'return to previous stage');await compare(viewer,target);await control('live');
   const id=viewerId+'_late',member=viewerMember+'_late',late=await open(new URLSearchParams({room,lobby:id,member,intent:'join'}));lobbies.push(late);await send(late,{type:'spectate'},m=>m.room?.spectatorCount===2);
   const seat=count+1;options.push({...options[count],netplaySpectatorId:id,netplayUrl:'ws://127.0.0.1:'+relayPort+'/?'+new URLSearchParams({room,run:String(started.serial),member})});await add(seat);const fresh=frame(seat);
   await wait(async()=>{const s=await read(fresh);return s?.min===node.frame&&s.position>node.frame;},'independent late stage two viewer',60000);
   const state=await read(fresh);await pages.get(seat).evaluate(({seat,state})=>rpc(seat,'spectator-playback',{run:state.run,action:'pause'}),{seat,state});await pages.get(seat).evaluate(({seat,state,target})=>rpc(seat,'spectator-playback',{run:state.run,action:'seek',frame:target}),{seat,state,target:node.frame+30});await wait(async()=>{const s=await read(fresh);return s.position===node.frame+30&&!s.seeking;},'late stage two exact position');await compare(fresh,node.frame+30);
   await pages.get(seat).evaluate(({seat,state,target})=>rpc(seat,'spectator-playback',{run:state.run,action:'seek',frame:target}),{seat,state:await read(fresh),target:node.frame+600});await wait(async()=>{const s=await read(fresh);return s.position===node.frame+600&&!s.seeking;},'late stage two 600-frame future seek',360000);await compare(fresh,node.frame+600);
  }
  assert.deepEqual(errors,[]);const row={count,fixtures,uninterrupted,fullWaitingRoomObserver:true,lateJoin:true,pause:true,backwardSeek:true,stageTwoFuture600:fixtures,lateStageTwoFuture600:fixtures,automaticStageTwo,stageOneLiveSetup,play:true,live:true,followSamples,maxFollowLag,canonicalEquality:fixtures,endpoints,state:await read(viewer)};
  row.independentBrowserContexts=contexts.length;await pages.get(count).screenshot({path:resolve(out,count+'p.png'),fullPage:true});reports.push(row);console.log(JSON.stringify(row));
  for(let seat=0;seat<options.length;seat++)try{await frame(seat).evaluate(()=>{Module._th15_loop_stop();Module._th15_mp_close();});}catch(error){cleanupWarnings.push('native runtime close seat '+seat+': '+String(error));}
  await closeContexts();for(const socket of sockets.splice(0))try{socket.close();}catch(error){cleanupWarnings.push('lobby socket close: '+String(error));}
 }
 passReport={status:'PASS',buildIdentity,reports,httpFailures,cleanupWarnings};await writeFile(resolve(out,'report.json'),JSON.stringify(passReport,null,2)+'\n');
}catch(e){
 const snapshots=[];for(const page of browser?await browser.pages():[])for(const frame of page.frames()){
  try{snapshots.push({url:frame.url(),state:await frame.evaluate(()=>{if(!globalThis.Module)return null;const status=Module._th15_mp_status?.()>>>2,p=Module._th15_mp_spectator_state?.();return {status:Array.from(Module.HEAPU32.subarray(status,status+24)),state:p?JSON.parse(new TextDecoder().decode(Module.HEAPU8.subarray(p,Module.HEAPU8.indexOf(0,p)))):null,error:document.querySelector('#error')?.textContent};})});}catch(error){snapshots.push({url:frame.url(),error:String(error)});}
 }
 await writeFile(resolve(out,'failure.json'),JSON.stringify({buildIdentity,endpointIdentity,httpFailures,error:String(e.stack||e),snapshots},null,2)+'\n');await writeFile(resolve(out,'failure.txt'),String(e.stack||e));throw e;
}
finally{
 const settle=async(label,action)=>{try{await action();}catch(error){cleanupWarnings.push(label+': '+String(error));}};
 const pendingContexts=[...ownedContexts];ownedContexts.clear();
 for(const context of pendingContexts)await settle('owned browser context close',()=>context.close());
 await settle('browser close',async()=>{const active=browser;browser=null;await active?.close();});
 for(const socket of sockets.splice(0))await settle('lobby socket close',()=>{if(socket.readyState<2)socket.close();});
 await settle('relay stop',async()=>{if(relay.exitCode!==null||relay.signalCode!==null)return;await new Promise(resolve=>{const timer=setTimeout(resolve,2000);relay.once('exit',()=>{clearTimeout(timer);resolve();});try{relay.kill();}catch(error){clearTimeout(timer);cleanupWarnings.push('relay kill: '+String(error));resolve();}});if(relay.exitCode===null&&relay.signalCode===null)cleanupWarnings.push('relay stop timeout after 2000 ms');});
 await settle('HTTP server close',()=>server.listening?new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve())):Promise.resolve());
 await settle('relay log write',()=>writeFile(resolve(out,'relay.log'),relayLog));
 if(passReport){passReport.cleanupWarnings=cleanupWarnings;await settle('final report update',()=>writeFile(resolve(out,'report.json'),JSON.stringify(passReport,null,2)+'\n'));}
}
