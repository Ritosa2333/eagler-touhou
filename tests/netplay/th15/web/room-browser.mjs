// Production shell/WASM and local shared relay with legally supplied retail DATA.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {resolve,extname} from 'node:path';
import {launchRoomBrowser} from './browser.mjs';
import {assertRoomSaveMounts,supportsTemporarySave} from '../../../runtime/room-save-fixture.mjs';
import {createHash} from 'node:crypto';
import {root, launcher, runtime, buildRoot} from './paths.mjs';
const temporaryGuests=await supportsTemporarySave(runtime);
const ending=process.argv.includes('--ending');
const fixture=resolve(buildRoot,'ending-lifecycle');
const relayEntry=resolve(process.env.EAGLER_RELAY_ROOT||resolve(root,'../../services/relay'),'src/netplay-relay.mjs');
const timingMode=ending?1:Number(process.env.TH15_TEST_TIMING_MODE??1),delay=timingMode===0?0:2;
const out=resolve(process.argv.find(value=>value.startsWith('--output='))?.slice(9)||(ending?resolve(fixture,'browser'):resolve(buildRoot,'browser-test')));await mkdir(out,{recursive:true});
if(!process.env.TH15_TEST_ARCHIVE)throw Error('Set TH15_TEST_ARCHIVE to the Japanese TH15 1.00b archive');
const archive=await readFile(process.env.TH15_TEST_ARCHIVE);
const fonts=[['msgothic.ttc',process.env.TH15_TEST_FONT||process.env.EAGLER_DEVELOPMENT_VANILLA_FONT],
 ['unifont.otf',process.env.TH15_TEST_UNICODE_FONT||process.env.EAGLER_DEVELOPMENT_UNICODE_FONT]];
for(const [name,file] of fonts)if(!file)throw Error('Missing explicit shared font: '+name);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
if(ending){
 const manifest=JSON.parse(await readFile(resolve(fixture,'build.json'),'utf8'));
 for(const [file,hash,production] of [['th15.mjs',manifest.loaderSha256,manifest.productionLoaderSha256],['th15.wasm',manifest.sha256,manifest.productionWasm]]){
  assert.equal(sha(await readFile(resolve(fixture,file))),hash,'Changed ending lifecycle fixture');
  assert.equal(sha(await readFile(resolve(runtime,file))),production,'Ending fixture and production build differ');
 }
}
await writeFile(resolve(out,'inputs.json'),JSON.stringify({scope:ending?'TH15 MP private ending fixture, 2P/3P, spectator and named Replay':'TH15 MP production Runtime, mode '+timingMode+', 2P/3P, spectator and offline Replay',
 driver:{file:import.meta.filename,sha256:sha(await readFile(new URL(import.meta.url)))},
 archive:{file:process.env.TH15_TEST_ARCHIVE,sha256:sha(archive)},
 fonts:await Promise.all(fonts.map(async([name,file])=>({name,file,sha256:sha(await readFile(file))}))),
 runtime:JSON.parse(await readFile(resolve(runtime,'runtime-files.json'),'utf8'))},null,2)+'\n');
let options=[],relayLog='',browser;
const relay=spawn(process.execPath,[relayEntry],{cwd:launcher,
 env:{...process.env,EAGLER_NETPLAY_RELAY_HOST:'127.0.0.1',EAGLER_NETPLAY_RELAY_PORT:'0',EAGLER_NETPLAY_STUN_URLS:''},windowsHide:true,stdio:['ignore','pipe','pipe']});
relay.stderr.on('data',b=>relayLog+=b);
const relayPort=await new Promise((yes,no)=>{const timer=setTimeout(()=>no(Error('Relay startup timeout '+relayLog)),10000);relay.stdout.on('data',b=>{relayLog+=b;const match=relayLog.match(/listening ws:\/\/127\.0\.0\.1:(\d+)/);if(match){clearTimeout(timer);yes(Number(match[1]));}});relay.once('exit',code=>no(Error('Relay exited '+code)));});
const html=`<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#111}iframe{width:640px;height:480px;border:0}</style><script>
window.events=[];window.ready=new Set();window.__eaglerPrepareManagedRuntimeDataV1=async()=>({buffer:await(await fetch('/data')).arrayBuffer()});
window.addEventListener('message',e=>{if(e.data?.protocol==='eagler-touhou/1'){events.push(e.data);if(e.data.event==='ready')ready.add(e.data.epoch);}});
window.addRuntime=seat=>{const f=document.createElement('iframe');f.id='p'+seat;f.src='/runtime/th15.html?managedData=1&hosted=1&runtimeEpoch='+(seat+1)+(seat&&${temporaryGuests}?'&temporarySave=1':'');document.body.append(f);};
window.rpc=(seat,command,fields={})=>new Promise((yes,no)=>{const f=document.querySelector('#p'+seat),request=crypto.randomUUID();const timer=setTimeout(()=>{removeEventListener('message',listen);no(Error('RPC '+command+' timeout'));},60000);function listen(e){if(e.source===f.contentWindow&&e.data?.request===request){clearTimeout(timer);removeEventListener('message',listen);e.data.ok?yes(e.data):no(Error(e.data.error));}}addEventListener('message',listen);f.contentWindow.postMessage({protocol:'eagler-touhou/1',game:'th15',epoch:seat+1,request,command,...fields},location.origin);});
window.launchRuntime=async seat=>{const o=await(await fetch('/options')).json();await rpc(seat,'configure',{music:'none',sharedResources:[{path:'/msgothic.ttc',url:'/shared/msgothic.ttc'},{path:'/unifont.otf',url:'/shared/unifont.otf'}],options:o[seat]});await rpc(seat,'launch');};
</script>`;
const server=createServer(async(req,res)=>{try{const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/'){res.setHeader('Content-Type','text/html');res.end(html);return;}
 const font=fonts.find(([name])=>path==='/shared/'+name);if(font){res.end(await readFile(font[1]));return;}
 if(path==='/data'){res.end(archive);return;}if(path==='/options'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(options));return;}
 if(!path.startsWith('/runtime/')||path.includes('..')){res.writeHead(404).end();return;}
 const name=path.slice(9),folder=ending&&['th15.mjs','th15.wasm'].includes(name)?fixture:runtime;
 const file=resolve(folder,name);if(!file.startsWith(folder+'\\')&&!file.startsWith(folder+'/'))throw Error('Unsafe path');
 res.setHeader('Content-Type',({'.mjs':'application/javascript','.wasm':'application/wasm','.json':'application/json','.html':'text/html','.css':'text/css'})[extname(file)]||'application/octet-stream');res.end(await readFile(file));
 }catch(e){res.writeHead(404).end(String(e));}});
await new Promise(yes=>server.listen(0,'127.0.0.1',yes));const base='http://127.0.0.1:'+server.address().port;
const report=[];
function nextJson(socket,predicate=()=>true){return new Promise((yes,no)=>{
 const timeout=setTimeout(()=>{cleanup();no(Error('Lobby response timeout '+relayLog));},10000);
 const receive=e=>{const m=JSON.parse(String(e.data));if(m.type==='error'){cleanup();no(Error(m.error));}else if(predicate(m)){cleanup();yes(m);}};
 const closed=()=>{cleanup();no(Error('Lobby closed '+relayLog));};
 function cleanup(){clearTimeout(timeout);socket.removeEventListener('message',receive);socket.removeEventListener('close',closed);}
 socket.addEventListener('message',receive);socket.addEventListener('close',closed);
});}
async function lobbySend(socket,message,predicate){const reply=nextJson(socket,predicate);socket.send(JSON.stringify(message));return reply;}
try{
 browser=await launchRoomBrowser({args:['--disable-features=WebRtcHideLocalIpsWithMdns','--disable-extensions','--no-first-run','--autoplay-policy=no-user-gesture-required','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
 for(const count of [2,3]){
  const watcher=count===2,room='th15mp-browser'+count,lobbies=[],members=[];
  for(let seat=0;seat<count+(watcher?1:0);++seat){
   const client='th15_browser_'+count+'_'+seat,member='th15_private_'+count+'_'+seat;members.push({client,member});
   const q=new URLSearchParams({room,lobby:client,member,intent:seat===0?'create':'join',players:String(count),difficulty:'1'});
   const socket=new WebSocket('ws://127.0.0.1:'+relayPort+'/?'+q);lobbies.push(socket);await nextJson(socket);
   if(seat<count)await lobbySend(socket,{type:'take-seat',seat,loadout:count===2?seat+2:seat},m=>!!m.room?.seats[seat]);
   else await lobbySend(socket,{type:'spectate',name:'Browser watcher'},m=>m.room?.spectatorCount===1);
  }
  await lobbySend(lobbies[0],{type:'settings',playerCount:count,difficulty:1,chapterThreshold:count===2?500000:5000000},m=>m.room?.chapterThreshold===(count===2?500000:5000000));
  for(let seat=0;seat<count;++seat)await lobbySend(lobbies[seat],{type:'set-ready',ready:true},m=>m.room?.seats[seat]?.ready);
  const started=await lobbySend(lobbies[0],{type:'start',adonisMode:timingMode,inputDelay:delay,inputDelayAuto:false,predictionReserve:2},m=>m.type==='start');
  options=Array.from({length:count+(watcher?1:0)},(_,seat)=>({netplayMode:'lan',netplayUrl:'ws://127.0.0.1:'+relayPort+'/?'+new URLSearchParams({room,run:String(started.serial),member:members[seat].member}),netplayPlayer:seat<count?seat:null,netplayPlayerCount:count,netplayDifficulty:1,netplaySeed:417,netplayLoadouts:Array.from({length:count},(_,s)=>({character:count===2?s+2:s,shot:0})),netplayInputDelay:delay,netplayInputDelayAuto:false,netplayAdonisMode:timingMode,netplayPredictionLimit:timingMode===1?0:12,netplayPredictionReserve:2,netplaySpectator:seat===count,netplaySpectatorId:seat===count?members[seat].client:'',netplaySpectatorCount:watcher?1:0,netplayChapterThreshold:count===2?500000:5000000,netplayChallengeMode:false,thpracEnabled:false,renderScale:1}));
  const context=await browser.createBrowserContext(),page=await context.newPage(),errors=[];
  await page.setViewport({width:1280,height:1000});page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')console.log('browser:',m.text());});
  await page.goto(base);await page.evaluate(()=>addRuntime(0));await page.waitForFunction(()=>ready.has(1),{timeout:60000});await page.evaluate(()=>launchRuntime(0));
  const frame=seat=>page.frames().find(f=>f.url().includes('runtimeEpoch='+(seat+1)));
  const status=f=>f.evaluate(()=>{const p=Module._th15_mp_status()>>>2;return Array.from(Module.HEAPU32.subarray(p,p+24));});
  await new Promise(r=>setTimeout(r,1500));assert.equal((await status(frame(0)))[3],0,'Frame zero advanced without the other players');
  for(let seat=1;seat<count;++seat){await page.evaluate(s=>addRuntime(s),seat);await page.waitForFunction(s=>ready.has(s+1),{timeout:60000},seat);await page.evaluate(s=>launchRuntime(s),seat);}
  if(watcher){await page.evaluate(s=>addRuntime(s),count);await page.waitForFunction(s=>ready.has(s+1),{timeout:60000},count);await page.evaluate(s=>launchRuntime(s),count);}
  if(temporaryGuests)await assertRoomSaveMounts(page,count+Number(watcher));
  console.log('Waiting for '+count+' player calibration and frames');
  const observe=setInterval(async()=>{try{console.log(JSON.stringify(await Promise.all(Array.from({length:count},(_,s)=>frame(s).evaluate(()=>{const c=Module._th15_mp_calibration_status()>>>2,p=Module._th15_mp_status()>>>2,t=globalThis.__eaglerPeerTransport;return {status:Array.from(Module.HEAPU32.subarray(p,p+24)),calibration:Array.from(Module.HEAPU32.subarray(c,c+32)),phase:Module._th15_phase(),frames:Module._th15_frame(),route:t?.route,queued:t? t.received.length-t.receivedHead:0,error:document.querySelector('#error').textContent};})))));}catch{}},10000);
  try{await frame(0).waitForFunction(()=>globalThis.__eaglerNetplayLanFrame>=180||document.querySelector('#error').textContent,{timeout:60000});}finally{clearInterval(observe);}
  for(let seat=0;seat<count;++seat){assert.equal(await frame(seat).$eval('#error',e=>e.textContent),'');assert.ok((await status(frame(seat)))[3]>=170);assert.equal(await frame(seat).evaluate(()=>Module._th15_phase()),1);}
  await frame(0).evaluate(()=>{if(typeof Module._th15_mp_wake!=='function')throw Error('Production packet wake export missing');const wake=Module._th15_mp_wake;globalThis.packetWakes=0;Module._th15_mp_wake=(...args)=>{++packetWakes;return wake(...args);};});
  await frame(0).waitForFunction(()=>globalThis.packetWakes>0,{timeout:10000});
  if(watcher){await frame(count).waitForFunction(()=>__eaglerNetplayLanFrame>=170||document.querySelector('#error').textContent,{timeout:60000});assert.equal(await frame(count).$eval('#error',e=>e.textContent),'');assert.equal((await status(frame(count)))[10],1);}
  if(timingMode!==1){
   // Hold the real incoming input lane while physical inputs keep changing.
   await frame(0).evaluate(()=>{const t=__eaglerPeerTransport,receive=t.receiveBinary.bind(t);t.receiveBinary=data=>setTimeout(()=>receive(data),120);});
   await frame(count-1).evaluate(()=>{globalThis.testMovement=setInterval(()=>{globalThis.testLeft=!globalThis.testLeft;Module._th15_key(203,testLeft?1:0);Module._th15_key(205,testLeft?0:1);},180);});
   await frame(0).waitForFunction(()=>__eaglerNetplayLanRollback>0||document.querySelector('#error').textContent,{timeout:30000});
   assert.equal(await frame(0).$eval('#error',e=>e.textContent),'');
   const correction=await frame(0).evaluate(()=>__eaglerNetplayRollback);assert.ok(correction.corrections>0&&correction.replayedFrames>0&&correction.peakDepth<=12);
   await frame(count-1).evaluate(()=>{clearInterval(testMovement);Module._th15_key(203,0);Module._th15_key(205,0);});
  }
  const scenePixels=async seat=>{const canvas=await frame(seat).$('canvas'),png=await canvas.screenshot();return page.evaluate(async base64=>{const raw=Uint8Array.from(atob(base64),c=>c.charCodeAt(0)),image=await createImageBitmap(new Blob([raw],{type:'image/png'})),surface=new OffscreenCanvas(image.width,image.height),ctx=surface.getContext('2d');ctx.drawImage(image,0,0);const {data}=ctx.getImageData(0,0,image.width,image.height);let visible=0,total=0;for(let y=32;y<440;y+=2)for(let x=32;x<400;x+=2){const i=(y*image.width+x)*4;++total;if(Math.max(data[i],data[i+1],data[i+2])>24)++visible;}return visible/total;},Buffer.from(png).toString('base64'));};
  for(let seat=0;seat<count+(watcher?1:0);++seat)assert.ok(await scenePixels(seat)>.5,'Live gameplay canvas was blank for seat '+seat);
  await page.screenshot({path:resolve(out,count+'p.png'),fullPage:true});
  // Stop one producer. The other peers must wait instead of inventing inputs.
  await frame(count-1).evaluate(()=>Module._th15_loop_stop());await new Promise(r=>setTimeout(r,500));
  const waiting=await status(frame(0));await new Promise(r=>setTimeout(r,1300));assert.equal((await status(frame(0)))[3],waiting[3],'Missing peer input advanced the world');
  const stalledFps=await frame(0).evaluate(()=>__eaglerNetplayPresentationFps);assert.ok(stalledFps<5,'Stalled world displayed '+stalledFps+' FPS');
  const stalledScenePixels=[];for(let seat=0;seat<count+(watcher?1:0);++seat){const visible=await scenePixels(seat);assert.ok(visible>.5,'Waiting cleared the gameplay canvas for seat '+seat);stalledScenePixels.push(visible);}
  await page.screenshot({path:resolve(out,count+'p-stalled.png'),fullPage:true});
  await frame(count-1).evaluate(()=>Module._th15_loop_start());await frame(0).waitForFunction(f=>__eaglerNetplayLanFrame>=f+30,{timeout:30000},waiting[3]);
  async function closeRoom() {
   for(let seat=0;seat<count+(watcher?1:0);++seat)await frame(seat).evaluate(()=>{Module._th15_loop_stop();Module._th15_mp_close();});
   await context.close();
   for(const socket of lobbies)socket.close();
  }
  if(ending){
   const clearAt=(await status(frame(0)))[3]+180;
   for(let seat=0;seat<count+(watcher?1:0);++seat){
    assert.equal(await frame(seat).evaluate(at=>Module._th15_check_clear_at(at),clearAt),1,'Could not schedule ending');
   }
   await checkEnding({count,watcher,frame,page,errors,clearAt});
   await closeRoom();
   continue;
  }
  const recorder=count===3?2:0;
  await frame(recorder).evaluate(()=>Module._th15_mp_replay_save());
  const replay=await frame(recorder).evaluate(()=>Array.from(Module.FS.readFile('/save/replay/th15mp_01.rpy')));assert.ok(replay.length>200);
  assert.equal(replay[21],recorder,'Replay metadata belongs to another seat');
  assert.equal(await frame(0).evaluate(bytes=>{const p=Module._malloc(bytes.length);try{Module.HEAPU8.set(bytes,p);return Module._th15_mp_replay_validate(p,bytes.length);}finally{Module._free(p);}},replay),1);
  await writeFile(resolve(out,count+'p.rpy'),new Uint8Array(replay));
  assert.deepEqual(errors,[]);report.push({timingMode,players:count,stalledFps,stalledScenePixels,rollback:await frame(0).evaluate(()=>__eaglerNetplayRollback??null),frame:(await status(frame(0)))[3],recordedSeat:recorder,frameZeroBarrier:true,missingInputWait:true,replayValidated:true,spectator:watcher});
  await closeRoom();
  // Fresh offline viewer: import and play through the current hosted contract.
  options=[{replayViewer:true,thpracEnabled:false,renderScale:1}];
  const replayContext=await browser.createBrowserContext(),replayPage=await replayContext.newPage();
  await replayPage.goto(base);await replayPage.evaluate(()=>addRuntime(0));await replayPage.waitForFunction(()=>ready.has(1),{timeout:60000});
  if(temporaryGuests)await assertRoomSaveMounts(replayPage,1);
  await replayPage.evaluate(bytes=>rpc(0,'write',{path:'replay/th15mp_01.rpy',bytes}),replay);
  await replayPage.evaluate(()=>launchRuntime(0));const viewer=replayPage.frames().find(f=>f.url().includes('runtimeEpoch=1'));

  assert.equal(await viewer.evaluate(async()=>{
   const manifest=await(await fetch('./manifest.json')).json(),bytes=Module.FS.readFile('/save/replay/th15mp_01.rpy');
   const build=new Uint32Array(Array.from({length:4},(_,i)=>parseInt(manifest.execution.sha256.slice(i*8,i*8+8),16)>>>0));build[0]^=1;
   const p=Module._malloc(bytes.length),b=Module._malloc(16);try{Module.HEAPU8.set(bytes,p);Module.HEAPU32.set(build,b>>>2);return Module._th15_mp_replay_load(p,bytes.length,b);}finally{Module._free(p);Module._free(b);}
  }),0,'Viewer accepted a mismatched executable');
  await replayPage.evaluate(()=>rpc(0,'playback',{action:'open',path:'replay/th15mp_01.rpy',stage:1}));
  await replayPage.waitForFunction(()=>events.some(e=>e.event==='runtime-info'&&e.playback?.ended)||document.querySelector('iframe')?.contentDocument?.querySelector('#error')?.textContent,{timeout:60000});
  assert.equal(await viewer.$eval('#error',e=>e.textContent),'');
  assert.ok(await replayPage.evaluate(()=>events.some(e=>e.event==='runtime-info'&&e.playback?.ended)),'Offline playback did not reach its confirmed end');
  report.at(-1).offlinePlayback=true;await replayContext.close();
 }
 await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{await browser?.close();relay.kill();server.close();await writeFile(resolve(out,'relay.log'),relayLog);}

async function checkEnding({count,watcher,frame,page,errors,clearAt}){
  const details=f=>f.evaluate(()=>{
   const p=Module._th15_check_clear_state()>>>2;
   return Array.from(Module.HEAP32.subarray(p,p+8));
  });
  for(let seat=0;seat<count;++seat){
   const player=frame(seat);
   await player.waitForFunction(()=>Module._th15_phase()===3&&
    Module.HEAP32[(Module._th15_check_clear_state()>>>2)+1]>0||document.querySelector('#error').textContent,{timeout:60000});
   assert.equal(await player.$eval('#error',e=>e.textContent),'');
   const seen=await details(player);
   assert.equal(seen[0],0,'A local ending must allow skipping independently of unlock history');
   assert.equal(seen[3],7654321);
   assert.equal(seen[4],1);
  }
  await frame(0).waitForFunction(()=>Module.HEAP32[(Module._th15_check_clear_state()>>>2)+1]>=180||document.querySelector('#error').textContent,{timeout:30000});
  await page.screenshot({path:resolve(out,count+'p-native-ending.png'),fullPage:true});
  console.log('Native ending visible for '+count+' players');
  const press=async f=>{await f.evaluate(()=>Module._th15_key(44,1));await new Promise(r=>setTimeout(r,90));await f.evaluate(()=>Module._th15_key(44,0));await new Promise(r=>setTimeout(r,90));};
  for(let seat=0;seat<count;++seat)await frame(seat).waitForFunction(()=>{const p=Module._th15_check_clear_state()>>>2;return Module.HEAP32[p+6]===15&&Module.HEAP32[p+7]===2;},{timeout:60000});
  if(watcher)await frame(count).waitForFunction(()=>{const p=Module._th15_check_clear_state()>>>2;return Module.HEAP32[p+6]===15&&Module.HEAP32[p+7]===2;},{timeout:20000});
  await new Promise(r=>setTimeout(r,2200));
  for(let seat=0;seat<count;++seat){const state=await details(frame(seat));assert.equal(state[1],300,'Unexpected ending duration');assert.equal(state[6],15);assert.equal(state[7],2);assert.equal(await frame(seat).evaluate(()=>Module._th15_phase()),0);}
  await page.screenshot({path:resolve(out,count+'p-native-ranking.png'),fullPage:true});
  for(let seat=0;seat<count;++seat){const f=frame(seat);
   for(let n=0;n<12&&(await details(f))[6]===15;++n)await press(f);
   await f.waitForFunction(()=>{const p=Module._th15_check_clear_state()>>>2;return Module.HEAP32[p+6]===16&&Module.HEAP32[p+7]===2;},{timeout:10000});
   await new Promise(r=>setTimeout(r,1000));assert.equal((await details(f))[5],0,'Replay saved before user chose a slot');
   await press(f);for(let n=0;n<10&&(await details(f))[5]===0;++n)await press(f);
   await f.waitForFunction(()=>Module._th15_phase()===4||document.querySelector('#error').textContent,{timeout:10000});
   assert.equal((await details(f))[5],1,'Exit preceded completed replay write');
   if(seat+1<count){await f.evaluate(()=>Module._th15_mp_close());await new Promise(r=>setTimeout(r,1000));assert.equal((await details(frame(seat+1)))[6],15,'Another peer exit dismissed the local ranking');assert.equal(await frame(seat+1).$eval('#error',e=>e.textContent),'');}
  }
  for(let seat=0;seat<count;++seat){await frame(seat).waitForFunction(()=>Module._th15_phase()===4||document.querySelector('#error').textContent,{timeout:30000});console.log('end seat '+seat,await frame(seat).evaluate(()=>{const read=p=>new TextDecoder().decode(Module.HEAPU8.subarray(p,Module.HEAPU8.indexOf(0,p)));const m=Module._th15_check_clear_state()>>>2;return {error:document.querySelector('#error').textContent,native:read(Module._th15_error()),network:read(Module._th15_mp_error()),details:Array.from(Module.HEAP32.subarray(m,m+8)),frame:__eaglerNetplayLanFrame};}));assert.equal(await frame(seat).$eval('#error',e=>e.textContent),'');const meta=await details(frame(seat));assert.equal(meta[2],1,'Native result screen never opened');assert.equal(meta[5],1,'Native completed replay save did not run');
   const bytes=await frame(seat).evaluate(()=>Array.from(Module.FS.readFile('/save/replay/th15mp_01.rpy')));assert.equal(await frame(seat).evaluate(bytes=>{const p=Module._malloc(bytes.length);try{Module.HEAPU8.set(bytes,p);return Module._th15_mp_replay_validate(p,bytes.length);}finally{Module._free(p);}},bytes),1);await writeFile(resolve(out,count+'p-seat'+seat+'-completed.rpy'),new Uint8Array(bytes));}
  assert.deepEqual(errors,[]);report.push({players:count,nativeEnding:true,nativeResults:true,independentRankings:true,peerExitDoesNotDismissSave:true,exitAfterSuccessfulSave:true,realNamedMultiplayerReplay:true,completedScore:7654321,endingTrigger:'test-only confirmed-frame clear at '+clearAt,endingFinish:'test-only finish after 300 native ending ticks'});
}
