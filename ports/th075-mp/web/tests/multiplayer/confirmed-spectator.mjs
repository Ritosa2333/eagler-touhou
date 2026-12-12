import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {writeFile,mkdir,mkdtemp} from 'node:fs/promises';
import {resolve} from 'node:path';
import {tmpdir} from 'node:os';
const repo=resolve(import.meta.dirname,'../../../../..');
const {parseSpectatorPlayback}=await import(pathToFileURL(repo+'/launcher/src/launcher/spectator-playback.mts'));
const runtime=process.env.EAGLER_TH075_MP_RUNTIME,data=process.env.EAGLER_TH075_DATA;
if(!runtime||!data)throw Error('Set EAGLER_TH075_MP_RUNTIME and EAGLER_TH075_DATA');
const out=process.env.EAGLER_TH075_SPECTATOR_OUTPUT?resolve(process.env.EAGLER_TH075_SPECTATOR_OUTPUT):await mkdtemp(resolve(tmpdir(),'th075-spectator-'));
await mkdir(out,{recursive:true});
const direct=process.argv.includes('--direct');
const require=createRequire(repo+'/launcher/package.json');
const {default:puppeteer}=await import(pathToFileURL(require.resolve('puppeteer-core')));
const {findChromiumExecutable}=await import(pathToFileURL(repo+'/launcher/lib/chromium-executable.mjs'));
const children=[],sockets=[],pages=[];let browser,log='';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(fn,label,ms=30000){const until=Date.now()+ms;while(!await fn()){if(Date.now()>until)throw Error(label+'\n'+log.slice(-8000));await sleep(30);}}
function server(script,env){const c=spawn(process.execPath,[script],{cwd:repo,windowsHide:true,env:{...process.env,...env},stdio:['ignore','pipe','pipe']});children.push(c);c.stdout.on('data',b=>log+=b);c.stderr.on('data',b=>log+=b);return c;}
async function open(query){const ws=new WebSocket('ws://127.0.0.1:28976/?'+query),c={ws,m:[]};sockets.push(ws);ws.onmessage=e=>{if(typeof e.data==='string')c.m.push(JSON.parse(e.data));};await wait(()=>ws.readyState===1,'socket '+query);return c;}
const send=(c,m)=>c.ws.send(JSON.stringify(m)),room=c=>c.m.findLast(m=>m.room)?.room;
async function command(c,m,p){const count=c.m.length;send(c,m);await wait(()=>c.m.slice(count).some(p),'command '+JSON.stringify(m));}
try{
 server('services/relay/src/netplay-relay.mjs',{EAGLER_NETPLAY_RELAY_HOST:'127.0.0.1',EAGLER_NETPLAY_RELAY_PORT:'28976',EAGLER_NETPLAY_STUN_URLS:'',EAGLER_NETPLAY_MAX_CONNECTIONS_PER_IP:'80',EAGLER_NETPLAY_CONNECTIONS_PER_MINUTE:'240'});
 server('ports/th075-mp/web/tests/multiplayer/browser-host.mjs',{EAGLER_TH075_MP_TEST_PORT:'18376',EAGLER_TH075_MP_RUNTIME:runtime,EAGLER_TH075_DATA:data});
 await wait(()=>log.includes('listening')&&log.includes('runtime host'),'servers');
 const id='th075mp-'+String(1000+Math.floor(Math.random()*9000)),clients=['native_host_075','native_guest_075','native_viewer_075'],members=['native_member_host','native_member_guest','native_member_viewer'];
 const lobbies=await Promise.all(clients.map((c,i)=>open(`room=${id}&lobby=${c}&member=${members[i]}`)));
 for(let i=0;i<2;i++)await command(lobbies[i],{type:'take-seat',seat:i,loadout:i?18:0},m=>m.room?.seats[i]?.clientId===clients[i]);
 for(let i=0;i<2;i++)send(lobbies[i],{type:'resource-progress',status:'ready',stage:'runtime',percent:100});
 await wait(()=>room(lobbies[0])?.seats?.slice(0,2).every(s=>s?.resource?.status==='ready'),'resource readiness');
 for(let i=0;i<2;i++)await command(lobbies[i],{type:'set-ready',ready:true},m=>m.room?.seats[i]?.ready);
 await command(lobbies[0],{type:'start',adonisMode:1,inputDelay:2,inputDelayAuto:false},m=>m.type==='start');
 const start=lobbies[0].m.findLast(m=>m.type==='start');
 browser=await puppeteer.launch({executablePath:await findChromiumExecutable(),headless:true,args:[...(process.platform==='win32'?['--use-angle=d3d11']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']),'--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding','--no-proxy-server']});
 for(let i=0;i<3;i++){
  const context=await browser.createBrowserContext(),p=await context.newPage();pages.push(p);
  p.on('pageerror',e=>{log+='\npage '+i+' '+e.message;});p.on('console',m=>{if(m.type()==='error'||m.type()==='warn')log+='\nconsole '+i+' '+m.text();});
  await p.goto('http://127.0.0.1:18376/');await p.waitForFunction(()=>host.events.some(e=>e.event==='ready')||host.error(),{timeout:120000});
  await p.evaluate(()=>{host.uploaded=[];const w=document.querySelector('iframe').contentWindow,send=w.WebSocket.prototype.send;w.WebSocket.prototype.send=function(data){if(ArrayBuffer.isView(data)){const bytes=new Uint8Array(data.buffer,data.byteOffset,data.byteLength);if(bytes[0]===0xe8)host.uploaded.push({scene:w.Module?._th075_scene(),kind:String.fromCharCode(...bytes.subarray(1,5)),frame:bytes.length>=25?new DataView(bytes.buffer,bytes.byteOffset).getUint32(17,true):null});}return send.call(this,data);};host.nativeHistory=new Map();host.hashHistory=new Map();function sample(){const s=host.state(),session=document.querySelector('iframe').contentWindow.__eaglerPeerTransport?.spectatorSession?.session;if(s&&s[8]!==host.nativeSession){host.nativeSession=s[8];host.nativeHistory.clear();host.hashHistory.clear();}if(s&&s[55]>0)host.nativeHistory.set(s[55],s.slice(56,64));if(s&&s[53]!==0xffffffff)host.hashHistory.set(s[53],s[54]);requestAnimationFrame(sample);}sample();});
 }
 async function launch(i){await pages[i].evaluate(async({i,run,seed,id,client,member,direct})=>{
   await host.request('configure',{language:'ja',music:'none',options:{netplayMode:'lan',netplayInGameSelection:!direct,netplayUrl:`ws://127.0.0.1:28976/?room=${id}&run=${run}&${i===2?'spectator='+client:'player='+i}&players=2&member=${member}`,netplaySpectator:i===2,netplaySpectatorId:i===2?client:'',netplaySpectatorCount:0,netplayPlayer:i===2?null:i,netplayPlayerCount:2,netplaySeed:seed,netplayDifficulty:1,netplayAdonisMode:1,netplayPredictionLimit:0,netplayInputDelay:2,netplayInputDelayAuto:false,netplayLoadouts:[{character:0,shot:0},{character:2,shot:0}],netplayIceServers:[],multiplayerLocalPlayerVisibility:true}});
   await host.request('launch');
  },{i,run:start.serial,seed:1947,id,client:clients[i],member:members[i],direct});}
 await Promise.all([launch(0),launch(1)]);
 await pages[0].waitForFunction(()=>host.state()?.[2]>30||host.error(),{timeout:30000});
 if(!direct)assert.equal(await pages[0].evaluate(()=>document.querySelector('iframe').contentWindow.Module._th075_scene()),3,'players start in selection');
 if(!direct){assert.equal(await pages[0].evaluate(()=>host.state()?.[55]),0,'selection has no recorded battle input');assert.equal(await pages[0].evaluate(()=>host.uploaded.filter(packet=>packet.kind==='EPNP').length),0,'selection sent spectator input');}
 for(let n=0;!direct&&n<32;n++){
  if(await pages[0].evaluate(()=>host.state()?.[55]>400||host.error()))break;
  for(const p of pages.slice(0,2))await p.evaluate(down=>host.key('KeyZ',down),n%2===0);
  await sleep(200);
 }
 for(const p of pages.slice(0,2))await p.evaluate(()=>host.key('KeyZ',false));
 await pages[0].waitForFunction(()=>host.state()?.[55]>400||host.error(),{timeout:60000});
 console.log('players',await Promise.all(pages.slice(0,2).map(p=>p.evaluate(()=>({state:host.state()?.slice(0,16),error:host.error(),session:document.querySelector('iframe').contentWindow.__eaglerPeerTransport?.spectatorSession})))));
 const spectatorFiles=()=>{const core=document.querySelector('iframe').contentWindow.Module;return ['/save/score.dat','/save/config.dat',...core.FS.readdir('/save/replay').filter(name=>name.endsWith('.rep')).map(name=>'/save/replay/'+name)].map(path=>{try{return [path,Array.from(core.FS.readFile(path))];}catch{return [path,null];}});};
 const originalFiles=await pages[2].evaluate(spectatorFiles);
 await command(lobbies[2],{type:'spectate'},m=>m.type==='spectator-start');await launch(2);
 await pages[2].waitForFunction(()=>{const p=host.events.findLast(e=>e.spectatorPlayback)?.spectatorPlayback;return p?.position>0&&!p.seeking||host.error();},{timeout:30000});
 const joined=await pages[2].evaluate(()=>host.events.findLast(e=>e.spectatorPlayback)?.spectatorPlayback);
 assert.ok(parseSpectatorPlayback(joined),'first native match must pass the shared Launcher playback contract');
 assert.ok(joined&&!joined.following,'late join starts normal playback rather than following live');
 assert.ok(joined.position<120&&joined.edge-joined.position>180,'late join retains the match opening instead of jumping through its confirmed history');
 const openingAt=performance.now();await sleep(600);
 const opening=await pages[2].evaluate(()=>host.events.findLast(e=>e.spectatorPlayback)?.spectatorPlayback);
 assert.ok(opening.position>joined.position&&opening.position-joined.position<=(performance.now()-openingAt)*.06+12,'normal playback follows elapsed time instead of consuming the backlog at full speed');
 console.log('PASS late join plays the match opening normally',JSON.stringify(joined));
 await pages[2].waitForFunction(()=>host.state()?.[55]>300||host.error(),{timeout:60000});
 assert.equal(await pages[2].evaluate(()=>host.error()),null,log);
 await pages[0].evaluate(()=>host.key('ArrowRight',true));await pages[1].evaluate(()=>host.key('ArrowLeft',true));await sleep(1200);
 await pages[0].evaluate(()=>host.key('ArrowRight',false));await pages[1].evaluate(()=>host.key('ArrowLeft',false));
 for(let n=0;n<12;n++){
  for(let i=0;i<2;i++)await pages[i].evaluate(({i,n})=>host.key(['KeyZ','KeyX','KeyC'][n%3],n%2===0),{i,n});await sleep(160);
 }
 await sleep(1800);
 let states;
 await wait(async()=>{
  states=await Promise.all(pages.map(p=>p.evaluate(()=>({history:[...host.nativeHistory],hashes:[...host.hashHistory],state:host.state(),error:host.error(),playback:host.events.findLast(e=>e.spectatorPlayback)?.spectatorPlayback}))));
  if(states.some(state=>state.error))throw Error(JSON.stringify(states.map(state=>state.error)));
  const frames=new Map(states[0].history),hashes=new Map(states[0].hashes);
  return states[2].history.filter(([frame])=>frames.has(frame)).length>=20&&states[2].hashes.filter(([frame])=>hashes.has(frame)).length>=3;
 },'comparable confirmed native states',30000);
 assert.ok(states.every(s=>!s.error),JSON.stringify(states.map(s=>s.error))+log);
 const hostMap=new Map(states[0].history),viewerMap=new Map(states[2].history);let compared=0;
 for(const [frame,actors]of viewerMap)if(hostMap.has(frame)){assert.deepEqual(actors,hostMap.get(frame),'native replay state divergence at '+frame);compared++;}
 assert.ok(compared>=20,'not enough shared native frames '+compared);
 let hashes=0;const hashMap=new Map(states[0].hashes);
 for(const [frame,digest]of states[2].hashes)if(hashMap.has(frame)){assert.equal(digest,hashMap.get(frame),'complete game hash at '+frame);hashes++;}
 assert.ok(hashes>=3,'need at least three complete game state comparisons');console.log('PASS complete state hashes',hashes);
 console.log('PASS confirmed-input native playback',compared,'matching confirmed frames; spectator',states[2].state.slice(0,16));
 const playback=()=>host.events.findLast(e=>e.spectatorPlayback)?.spectatorPlayback;
 const control=(action,frame)=>pages[2].evaluate((action,frame)=>host.request('spectator-playback',{...host.events.findLast(e=>e.spectatorPlayback).spectatorPlayback,action,frame}),action,frame);
 await control('pause');const frozen=await pages[2].evaluate(playback);await sleep(1500);
 assert.equal((await pages[2].evaluate(playback)).position,frozen.position,'pause did not freeze native replay');
 await control('seek',200);await pages[2].waitForFunction(()=>{const p=host.events.findLast(e=>e.spectatorPlayback)?.spectatorPlayback;return p?.position===200&&!p.seeking;},{timeout:30000});
 await control('live');await sleep(2000);
 console.log('PASS native pause, rewind to 200, and live');
 const firstSession=await pages[0].evaluate(()=>host.nativeSession);
 await pages[0].evaluate(()=>document.querySelector('iframe').contentWindow.Module._th075_mp_restart());
 await pages[0].waitForFunction(first=>host.nativeSession!==undefined&&host.nativeSession!==first,{timeout:30000},firstSession);
 await pages[2].waitForFunction(first=>host.nativeSession!==undefined&&host.nativeSession!==first&&host.state()?.[55]>300,{timeout:30000},firstSession);
 let second,nextCompared=0;
 await wait(async()=>{
  second=await Promise.all(pages.map(p=>p.evaluate(()=>({history:[...host.nativeHistory],hashes:[...host.hashHistory],session:host.nativeSession,state:host.state(),error:host.error(),scene:document.querySelector('iframe').contentWindow.Module._th075_scene()}))));
  const positions=new Map(second[0].history);nextCompared=second[2].history.filter(([f])=>positions.has(f)).length;
  if(second.some(s=>s.error))throw Error(JSON.stringify(second.map(s=>s.error)));
  return nextCompared>=20;
 },'second match comparison',40000);
 assert.ok(second.every(s=>!s.error),JSON.stringify(second.map(s=>s.error))+log);assert.equal(second[2].session,second[0].session);assert.equal(second[2].scene,0,'new match should open its battle directly');
 const nextHost=new Map(second[0].history);
 for(const [frame,actors]of second[2].history)if(nextHost.has(frame))assert.deepEqual(actors,nextHost.get(frame),'second match divergence at '+frame);
 const nextHashMap=new Map(second[0].hashes);let nextHashes=0;
 for(const [frame,digest]of second[2].hashes)if(nextHashMap.has(frame)){assert.equal(digest,nextHashMap.get(frame),'next match complete hash at '+frame);nextHashes++;}
 assert.ok(nextHashes>=3,'need at least three next-match complete state comparisons');
 assert.ok(nextCompared>=20,'not enough second-match frames '+nextCompared);console.log('PASS second match complete state hashes',nextHashes);console.log('PASS second independent confirmed-input match',nextCompared,'matching frames');

 if(!direct){
  await control('pause');
  await Promise.all(pages.slice(0,2).map(p=>p.evaluate(()=>host.request('keyboard-clear'))));
  await pages[0].evaluate(()=>host.key('Escape',true));
  await pages[0].waitForFunction(()=>host.state()?.[10]===1,{timeout:10000});
  await pages[0].evaluate(()=>host.key('Escape',false));
  await pages[0].evaluate(()=>host.key('ArrowDown',true));
  await pages[0].waitForFunction(()=>host.state()?.[13]===1,{timeout:10000});
  await pages[0].evaluate(()=>host.key('ArrowDown',false));
  await pages[0].evaluate(()=>host.key('KeyZ',true));await sleep(200);await pages[0].evaluate(()=>host.key('KeyZ',false));
  await pages[0].waitForFunction(()=>document.querySelector('iframe').contentWindow.Module._th075_scene()===3||host.error(),{timeout:40000});
  await sleep(500);
  const sent=await pages[0].evaluate(()=>host.uploaded.filter(packet=>packet.kind==='EPNP').length);
  await sleep(500);
  assert.equal(await pages[0].evaluate(()=>host.uploaded.filter(packet=>packet.kind==='EPNP').length),sent,'reselection sent spectator inputs');
  const paused=await pages[2].evaluate(playback);
  for(let n=0;n<32;n++){
   if(await pages[0].evaluate(()=>document.querySelector('iframe').contentWindow.Module._th075_scene()===0&&host.state()?.[55]>120||host.error()))break;
   for(const p of pages.slice(0,2))await p.evaluate(down=>host.key('KeyZ',down),n%2===0);await sleep(200);
  }
  for(const p of pages.slice(0,2))await p.evaluate(()=>host.key('KeyZ',false));
  await pages[0].waitForFunction(()=>document.querySelector('iframe').contentWindow.Module._th075_scene()===0&&host.state()?.[55]>120||host.error(),{timeout:40000});
  assert.equal((await pages[2].evaluate(playback)).position,paused.position,'selection or a queued match moved a paused viewer');
  await control('live');
  await pages[2].waitForFunction(()=>host.state()?.[55]>120&&!host.events.findLast(e=>e.spectatorPlayback)?.spectatorPlayback.seeking||host.error(),{timeout:40000});
  assert.equal(await pages[2].evaluate(()=>host.error()),null,log);
  assert.equal(await pages[2].evaluate(()=>document.querySelector('iframe').contentWindow.Module._th075_scene()),0);
  console.log('PASS ended match, omitted reselection, paused queue and next-match live entry');
 }
 assert.equal(await pages[2].evaluate(()=>document.querySelector('iframe').contentWindow.Module._th075_save_replay(999,0)),0,'spectator created a player replay');
 await pages[2].evaluate(()=>host.request('exit'));
 assert.deepEqual(await pages[2].evaluate(spectatorFiles),originalFiles,'exiting spectator changed player saves');
 console.log('PASS spectator exit preserves score, settings and replay files');
 const uploaded=await pages[0].evaluate(()=>host.uploaded);assert.ok(uploaded.length>100);assert.ok(uploaded.some(packet=>packet.kind==='EPSV'),'missing native match initializer');
 const reports=await pages[2].evaluate(()=>host.events.filter(e=>e.spectatorPlayback).map(e=>e.spectatorPlayback));
 assert.ok(reports.length>0&&reports.every(report=>parseSpectatorPlayback(report)),'native match, round and seek reports must pass the shared Launcher playback contract');
 await writeFile(out+'/th075-state-proof.json',JSON.stringify({joined,compared,nextCompared,states:states.map(({history,...rest})=>rest),second:second.map(({history,...rest})=>rest)},null,2));
}catch(error){console.log('last states',await Promise.all(pages.map(p=>p.evaluate(()=>({state:host.state(),error:host.error(),scene:document.querySelector('iframe').contentWindow.Module?._th075_scene(),playback:host.events.findLast(e=>e.spectatorPlayback)?.spectatorPlayback})).catch(()=>null))));await writeFile(out+'/th075-state-proof-failure.log',log);throw error;}
finally{await browser?.close();for(const ws of sockets)ws.close(1000,'leave room');for(const child of children)child.kill();}
