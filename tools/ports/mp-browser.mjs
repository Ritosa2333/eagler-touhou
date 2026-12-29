import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {readFile,writeFile,stat} from 'node:fs/promises';
import {resolve,relative,extname} from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {createHash,randomUUID,randomInt} from 'node:crypto';
import {assertCliArguments} from '../testing/cli-options.mjs';
import {runBrowserReport} from './browser-report.mjs';
import {runtimeTestTargets,selectRuntimeInputs,runtimeTargetKey,identifyRuntimeInputs} from './runtime-targets.mjs';
import {PRODUCT_GAMES} from '../../common/contracts/product-catalog.mjs';

export function assertRecoverySource(viewer) {
  // A spectator can still be playing a long buffer after the source has ended.
  // Disconnecting now cannot demonstrate receipt of any new live input.
  assert.ok(!viewer.menu && viewer.playback && !viewer.playback.ended,
    'The source game ended before the spectator disconnect. Use a shorter --frames interval or a longer match.');
}

export function assertLateSpectator(current, late) {
  assert.ok(late, 'The game ended before the second spectator joined. Check --frames and retry.');
  if (late.playback && current.playback) assert.equal(late.playback.run, current.playback.run);
  else assert.ok(late.menu || current.menu, 'completed spectators own their local result menu');
}

export async function closeRoomContexts(contexts) {
  // Closing a player first ends the live stream and reports a spurious
  // disconnect to any spectator pages still observing it.
  for (const spectator of [true, false]) {
    const group = contexts.filter(endpoint => endpoint.spectator === spectator);
    await Promise.all(group.map(({context}) => context.close().catch(() => {})));
  }
}

if (import.meta.main) {
const arg=(name,fallback)=>process.argv.find(v=>v.startsWith(`--${name}=`))?.slice(name.length+3)??fallback;
assert.ok(arg('output'),'Required: --manifest=private-runtime-inputs.json --output=results');
const root=resolve(import.meta.dirname,'../..'),output=resolve(arg('output'));
const result=await runBrowserReport({output,schema:'eagler-touhou/mp-browser/1',rows:'cases'},async(report,save)=>{
assertCliArguments(process.argv.slice(2),{values:['manifest','output','game','players','route','challenge','frames','restart'],flags:['wait-end','stop-stream','recover','lifecycle']});
const players=Number(arg('players','2')),route=arg('route','rtc'),mode=arg('challenge','both');
const duration=Number(arg('frames','1200'));
const waitEnd=process.argv.includes('--wait-end');
const stopStream=process.argv.includes('--stop-stream');
const recover=process.argv.includes('--recover');
const lifecycle=process.argv.includes('--lifecycle');
const restart=arg('restart','none');
assert.ok(['none','quick','menu','both'].includes(restart));
assert.ok([2,3].includes(players)&&['rtc','relay'].includes(route)&&['normal','challenge','both'].includes(mode));
assert.ok(Number.isSafeInteger(duration)&&duration>=300,'--frames must be at least 300');
const required=await runtimeTestTargets({game:arg('game'),variant:'multiplayer',gameplay:'cooperative'});
const challenges=mode==='both'?[false,true]:[mode==='challenge'];
const waitsForEnd=challenge=>waitEnd&&!challenge;
const canRestart=(target,method)=>method!=='menu'||target.game!=='th06';
const caseId=(target,challenge)=>`${target.game}-${players}p-${challenge?'challenge':'normal'}-${route}`;
report.requiredTargets=required.map(runtimeTargetKey);
report.requiredCases=required.flatMap(target=>challenges.map(challenge=>caseId(target,challenge)));
Object.assign(report,{players,route,frames:duration,waitEnd,stopStream,recover,restart,lifecycle});
await save();
if(waitEnd)assert.ok(challenges.some(waitsForEnd),'--wait-end requires --challenge=normal or both');
if(restart==='menu')assert.ok(required.some(target=>canRestart(target,restart)),
  '--restart=menu has no applicable game. Use --restart=quick for th06');
assert.ok(arg('manifest'),'Required: --manifest=private-runtime-inputs.json');
const config=JSON.parse(await readFile(resolve(arg('manifest')),'utf8'));
const targets=selectRuntimeInputs(config,required);
const {build}=createRequire(resolve(root,'launcher/package.json'))('esbuild');
const optionBundle=await build({entryPoints:[resolve(root,'launcher/src/launcher/multiplayer-runtime-options.mts')],bundle:true,platform:'node',format:'esm',write:false});
const {buildMultiplayerRuntimeOptions}=await import('data:text/javascript;base64,'+Buffer.from(optionBundle.outputFiles[0].text).toString('base64'));
const {launchBrowser}=await import('../browser/launch.mjs');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
Object.assign(report,{
 scope:'Actual native MP games and independent spectators through a real local relay and the production Runtime protocol',
 commit:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),harnessSha256:sha(await readFile(new URL(import.meta.url)))});
report.relayConfig={freshPerCase:true,rtcTimeoutMs:30000,stunUrls:[],gameplayRelayFallback:route==='relay'};
await writeFile(resolve(output,'harness.mjs'),await readFile(new URL(import.meta.url)));
const patch=execFileSync('git',['diff','--binary','HEAD'],{cwd:root,maxBuffer:16*1024*1024});
report.patchSha256=sha(patch);await writeFile(resolve(output,'source.patch'),patch);
report.untrackedSources={};
for(const name of execFileSync('git',['ls-files','--others','--exclude-standard','--','common','tools/ports','tools/testing'],{cwd:root,encoding:'utf8'}).trim().split('\n').filter(Boolean)){
 const bytes=await readFile(resolve(root,name));report.untrackedSources[name]={bytes:bytes.length,sha256:sha(bytes)};
 await writeFile(resolve(output,'source-'+name.replaceAll('/','_')),bytes);
}
const WebSocket=createRequire(resolve(root,'services/relay/package.json'))('ws');
let relayLog='',relay,relayPort;
async function startRelay(){
const wrapper=resolve(output,'relay-behavior-process.mjs');
await writeFile(wrapper,`import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
const {WebSocketServer}=createRequire(${JSON.stringify(resolve(root,'services/relay/package.json'))})('ws');
const viewers=new Map(),emit=WebSocketServer.prototype.emit;let dropOpening=false;
WebSocketServer.prototype.emit=function(type,...args){if(type==='connection'){const [socket,request]=args,id=new URL(request.url,'http://localhost').searchParams.get('spectator');if(id){viewers.set(id,socket);socket.on('close',()=>{if(viewers.get(id)===socket)viewers.delete(id);});if(dropOpening){dropOpening=false;socket.terminate();}}}return emit.call(this,type,...args);};
process.on('message',message=>{if(message.operation==='drop-opening'){dropOpening=true;process.send({id:message.id,armed:true});return;}if(message.operation!=='drop-spectator')return;const socket=viewers.get(message.spectator);socket?.terminate();process.send({id:message.id,dropped:!!socket});});
await import(pathToFileURL(${JSON.stringify(resolve(root,'services/relay/src/netplay-relay.mjs'))}).href);
`);
const child=spawn(process.execPath,[wrapper],{cwd:root,windowsHide:true,
 env:{...process.env,EAGLER_NETPLAY_RELAY_HOST:'127.0.0.1',EAGLER_NETPLAY_RELAY_PORT:'0',EAGLER_NETPLAY_RTC_TIMEOUT_MS:'30000',EAGLER_NETPLAY_PUBLIC_NICKNAMES:'0',EAGLER_NETPLAY_STUN_URLS:'',EAGLER_NETPLAY_GAMEPLAY_RELAY_FALLBACK:route==='relay'?'1':'0'},stdio:['ignore','pipe','pipe','ipc']});
child.stderr.on('data',b=>relayLog+=b);let startup='';
const port=await new Promise((yes,no)=>{const timer=setTimeout(()=>no(Error('Relay startup timeout '+startup)),15000);
 child.once('error',no);child.stdout.on('data',b=>{relayLog+=b;startup+=b;const m=startup.match(/listening ws:\/\/127\.0\.0\.1:(\d+)/);if(m){clearTimeout(timer);yes(Number(m[1]));}});});
return {child,port};
}
const shared=[];
for(const [name,file] of Object.entries(config.shared??{}))shared.push({path:'/'+name,url:'/shared/'+name,bytes:(await stat(file)).size});
const server=createServer(async(req,res)=>{try{
 const url=new URL(req.url,'http://localhost'),t=targets.find(t=>url.pathname===`/host/${t.id}`);
 if(t){res.setHeader('Content-Type','text/html');res.end(`<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#222}iframe{width:960px;height:720px;border:0}</style><script>
 window.events=[];window.__eaglerPrepareManagedRuntimeDataV1=async()=>{const buffer=await(await fetch('/data/${t.id}')).arrayBuffer();return {buffer,bytes:buffer.byteLength}};
 addEventListener('message',e=>{if(e.source===document.querySelector('iframe')?.contentWindow&&e.origin===location.origin)events.push(e.data)});
 window.rpc=(command,fields={})=>new Promise((yes,no)=>{const request=crypto.randomUUID(),timer=setTimeout(()=>{removeEventListener('message',listen);no(Error('RPC '+command+' timeout'))},120000);
 function listen(e){if(e.source===document.querySelector('iframe').contentWindow&&e.data?.request===request){clearTimeout(timer);removeEventListener('message',listen);e.data.ok?yes(e.data):no(Error(e.data.error))}}addEventListener('message',listen);
 document.querySelector('iframe').contentWindow.postMessage({protocol:'eagler-touhou/1',game:${JSON.stringify(t.game)},epoch:1,request,command,...fields},location.origin);
 if(command==='keyboard'||command==='keyboard-clear'){clearTimeout(timer);removeEventListener('message',listen);yes({ok:true});}});
 </script><iframe src="/runtime/${t.id}/${t.entry}?hosted=1&managedData=1&gameGeneration=mp-behavior&runtimeVariant=multiplayer&runtimeEpoch=1"></iframe>`);return;}
 let file;
 for(const target of targets){if(url.pathname===`/data/${target.id}`)file=target.data;
  const prefix=`/runtime/${target.id}/`;if(url.pathname.startsWith(prefix)){file=resolve(target.runtime,decodeURIComponent(url.pathname.slice(prefix.length)));assert.ok(!relative(resolve(target.runtime),file).startsWith('..'));}}
 if(url.pathname.startsWith('/shared/'))file=config.shared?.[url.pathname.slice(8)];
 if(url.pathname==='/favicon.ico'){res.writeHead(204).end();return;}
 if(!file){res.writeHead(404).end();return;}
 const info=await stat(file);res.writeHead(200,{'Content-Type':({'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.wasm':'application/wasm'})[extname(file)]??'application/octet-stream','Content-Length':info.size});createReadStream(file).pipe(res);
 }catch(error){res.writeHead(404).end(String(error));}});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const base=`http://127.0.0.1:${server.address().port}`;
async function relayFault(operation,fields={}){
 const id=randomUUID();return new Promise((yes,no)=>{const timer=setTimeout(()=>{relay.off('message',receive);no(Error('Relay fault control timeout'));},10000);
  const receive=message=>{if(message.id!==id)return;clearTimeout(timer);relay.off('message',receive);yes(message);};
  relay.on('message',receive);relay.send({operation,...fields,id});});
}
async function until(operation,label,timeout=120000){const deadline=Date.now()+timeout;while(true){const result=await operation();if(result)return result;if(Date.now()>deadline)throw Error('Timeout: '+label);await new Promise(r=>setTimeout(r,100));}}
async function lobby(room,client,member,create=false){
 const socket=new WebSocket(`ws://127.0.0.1:${relayPort}/?`+new URLSearchParams({room,lobby:client,member,intent:create?'create':'join',players:String(players),visibility:'private',difficulty:'1'}));
 socket.messages=[];socket.on('message',b=>{try{socket.messages.push(JSON.parse(String(b)));}catch{}});
 await until(()=>{const error=socket.messages.find(m=>m.type==='error');if(error)throw Error(JSON.stringify(error));
  if(socket.readyState===WebSocket.CLOSED)throw Error('Lobby closed before admission');return socket.messages.find(m=>m.type==='state');},'lobby join');return socket;
}
async function send(socket,value,predicate){const start=socket.messages.length;socket.send(JSON.stringify(value));return until(()=>{
 const messages=socket.messages.slice(start),error=messages.find(m=>m.type==='error');if(error)throw Error(JSON.stringify(error));return messages.find(predicate);},value.type);}
try{
 for(const t of targets)for(const challenge of challenges){
  assert.ok(PRODUCT_GAMES[t.game].multiplayer.playerCounts.includes(players));
  const id=caseId(t,challenge);
  const row={id,game:t.game,variant:t.variant,challenge,players,route,steps:[],errors:[],consoleErrors:[],httpErrors:[]};report.cases.push(row);
  const sockets=[],contexts=[],endpoints=[];let browser;
  const step=async(name,fn)=>{row.stage=name;row.steps.push({name,at:new Date().toISOString()});await save();return fn();};
  const inspect=async endpoint=>endpoint.page.evaluate(()=>{
   const events=window.events.filter(e=>e?.protocol==='eagler-touhou/1');
   const r=document.querySelector('iframe')?.contentWindow;
   const runtime=r?.[Object.keys(r).find(k=>/^__th\d+Runtime$/.test(k))],module=runtime?.Module??r?.Module,core=runtime?.core??r?.core??module;
   const peer=r?.__eaglerPeerTransport??r?.[Object.keys(r).find(k=>/^__th\d+PeerTransport$/.test(k))];
   let native=null;
   for(const name of ['th11_mp_status','_th12_mp_status','_th15_mp_status'])if(typeof core?.[name]==='function')native=Array.from(new Uint32Array(core.memory?.buffer??module.HEAPU8.buffer,core[name](),24));
   return {menu:r?.__eaglerSpectatorMenu===true,playback:[...events].reverse().find(e=>e.event==='runtime-info'&&Object.hasOwn(e,'spectatorPlayback'))?.spectatorPlayback??null,
    frame:r?.__eaglerNetplayLanFrame??native?.[3]??null,
    failed:!!r?.__eaglerNetplayFailed||native?.[23]===1||peer?.failed===true,
    error:r?.__eaglerNetplayError||(native?.[23]===1||peer?.failed===true?String(peer?.error||'native multiplayer failure'):''),native,
    state:runtime?.status?.()??null,world:runtime?.state?.()??null,menuState:runtime?.menu?.()??null,transport:peer?{route:peer.route??r?.__eaglerNetplayTransport,failed:peer.failed,error:peer.error,closed:peer.closed,peers:peer.peers?.size}:null,
    replayFile:peer?{uploaded:peer.sharedReplaySession,receiving:peer.replayReceiving?.offset,bytes:peer.spectatorReplay?.bytes?.length}:null,
    spectatorSession:peer?.spectatorSession??null,receiveEpoch:peer?.receiveEpoch??0,reconnectAttempt:peer?.reconnectAttempt??0,
    body:r?.document.body.innerText??'',options:module?.eaglerOptions??null,terminal:events.filter(e=>e.event==='error'||e.event==='exit')};
  });
   const complete=state=>state.menu||state.playback?.ended&&state.playback.position>=state.playback.received;
   const validateReplay=async(endpoint,bytes)=>endpoint.frame.evaluate(bytes=>{
    const runtime=globalThis[Object.keys(globalThis).find(k=>/^__th\d+Runtime$/.test(k))],module=runtime?.Module??globalThis.Module,core=runtime?.core??globalThis.core??module;
    const file=bytes?{bytes:new Uint8Array(bytes)}:globalThis.__eaglerPeerTransport?.spectatorReplay;if(!file?.bytes)throw Error('Completed native Replay missing');
    const alloc=core.allocate??core.graphics_allocate??core.malloc??core._malloc??core._eagler_replay_allocate;
    const free=core.deallocate??core.graphics_free??core.free??core._free??core._eagler_replay_free;
    const pointer=alloc(file.bytes.length);try{
     const heap=module?.HEAPU8??globalThis.HEAPU8??core.HEAPU8??new Uint8Array(core.memory.buffer);heap.set(file.bytes,pointer);
     const validate=core.multiplayer_replay_validate??core.th11_mp_replay_validate??core._th12_mp_replay_validate??core._th15_mp_replay_validate??core._eagler_replay_inspect;
     return {valid:!!validate(pointer,file.bytes.length),bytes:file.bytes.length,name:file.name};
    }finally{free(pointer);}
   },bytes);
  const healthy=state=>{assert.equal(state.failed,false,state.error||state.transport?.error||'Native multiplayer failed');assert.equal(state.error,'');
   for(const event of state.terminal)assert.ok(complete(state)&&event.event==='exit'&&event.status==='success'&&(!event.code||event.code===0),JSON.stringify(event));};
  const progress=async(endpoint,predicate,label)=>until(async()=>{const state=await inspect(endpoint);healthy(state);return state.playback&&predicate(state)?state:null;},label);
  try{
   const localRelay=await startRelay();relay=localRelay.child;relayPort=localRelay.port;
   await step('runtime-identity',async()=>{const {runtime,data,inventory}=await identifyRuntimeInputs(t);
    Object.assign(row,{runtime,data,inventory});
   });
   browser=await launchBrowser({args:['--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding']});report.browser=browser.version();
   const room=t.game+'mp-'+randomInt(1000,9999),members=[];
   for(let seat=0;seat<players;seat++){const member=randomUUID().replaceAll('-',''),client='mp_'+member;members.push({member,client,seat});
    const socket=await lobby(room,client,member,seat===0);sockets.push(socket);await send(socket,{type:'take-seat',seat,loadout:seat%PRODUCT_GAMES[t.game].multiplayer.loadouts.length},m=>m.room?.seats?.[seat]?.clientId===client);}
   await send(sockets[0],{type:'settings',playerCount:players,difficulty:1,visibility:'private',challengeMode:challenge},m=>m.room?.challengeMode===challenge);
   await step('lobby-ready',async()=>{
    for(let seat=0;seat<players;seat++)await send(sockets[seat],{type:'set-ready',ready:true},m=>m.room?.seats?.[seat]?.ready);
    await until(()=>sockets[0].messages.findLast(message=>message.room?.seats)?.room.seats.slice(0,players).every(s=>s?.ready),'all ready');
   });
   const timing=PRODUCT_GAMES[t.game].multiplayer.inputTiming?.measuredStartup
     ? {adonisMode:t.game==='th15'?1:0,inputDelay:t.game==='th15'?2:0,inputDelayAuto:false,predictionReserve:2} : {};
   const started=await send(sockets[0],{type:'start',...timing},m=>m.type==='start');row.room={room,run:started.serial};
   const options={playerCount:players,difficulty:1,seed:417,
    loadouts:Array.from({length:players},(_,i)=>{const l=PRODUCT_GAMES[t.game].multiplayer.loadouts[i%PRODUCT_GAMES[t.game].multiplayer.loadouts.length];return {character:l.character,shot:l.shot};}),
    ...timing,spectatorCount:1,spectatorTimeline:true,challengeMode:challenge,iceServers:[]};
   const add=async(member,spectator=false,launchNow=true)=>{
    const context=await browser.newContext({viewport:{width:1000,height:760}});contexts.push({context,spectator});
    if(route==='relay')await context.addInitScript(()=>Object.defineProperty(window,'RTCPeerConnection',{configurable:true,value:undefined}));
    const page=await context.newPage(),endpoint={page,member,spectator,seat:spectator?null:member.seat};endpoints.push(endpoint);
    page.on('pageerror',error=>row.errors.push(String(error)));page.on('response',r=>{if(r.status()>=400)row.httpErrors.push({url:r.url(),status:r.status()});});
    page.on('console',message=>{if(message.type()==='error')row.consoleErrors.push(message.text());(row.console??=[]).push({seat:endpoint.seat,spectator,type:message.type(),text:message.text()});if(row.console.length>128)row.console.shift();});
    await page.goto(`${base}/host/${t.id}`);await page.waitForFunction(()=>events.some(e=>e.event==='ready'),null,{timeout:120000});
    endpoint.frame=page.frames().find(f=>f.url().includes(`/runtime/${t.id}/`));assert.ok(endpoint.frame);
    if(lifecycle&&!spectator){
     await page.evaluate(sharedResources=>rpc('configure',{language:'ja',music:'none',resources:[],runtimeResources:[],thpracCatalog:[],
      options:{thpracEnabled:false,touchEnabled:false},sharedResources}),shared);
     await page.evaluate(()=>rpc('prepare-room'));await page.waitForTimeout(1000);
     const press=async(code,keyCode,key=code)=>{await page.evaluate(fields=>rpc('keyboard',fields),{code,key,keyCode,location:0,inputSource:'physical',down:true});
      await page.waitForTimeout(140);await page.evaluate(fields=>rpc('keyboard',fields),{code,key,keyCode,location:0,inputSource:'physical',down:false});await page.waitForTimeout(200);};
     await press('KeyZ',90,'z');await page.waitForTimeout(500);
     for(let i=0;i<(t.game==='th15'?3:2);i++)await press('ArrowUp',38);
     await press('KeyZ',90,'z');await page.waitForTimeout(700);
     const preview=await endpoint.frame.evaluate(()=>{
      const runtime=globalThis[Object.keys(globalThis).find(k=>/^__th\d+Runtime$/.test(k))],module=runtime?.Module??globalThis.Module,core=runtime?.core??module;
      return {ready:typeof core?._eagler_room_preview_ready==='function'?core._eagler_room_preview_ready():null,
       screen:typeof core?.status==='function'?core.status(runtime.app,8):null,
       title:typeof core?.th11_mp_replay_ui_status==='function'?Array.from(new Uint32Array(core.memory.buffer,core.th11_mp_replay_ui_status(),12)):null};
     });
     await page.screenshot({path:resolve(output,`${id}-native-options-${member.seat}.png`)});
     if(['th06','th07'].includes(t.game))assert.equal(preview.ready,0,'native Options owns the room preview');
     if(t.game==='th08')assert.equal(preview.screen,2,'native title enters Options before room launch');
     if(t.game==='th11')assert.equal(preview.title[5],3,'native title enters Options before room launch');
     (row.nativeOptions??=[]).push({seat:member.seat,...preview});
     await press('Escape',27);await page.waitForTimeout(600);
    }
    const nativeOptions={thpracEnabled:false,touchEnabled:false,...buildMultiplayerRuntimeOptions({...options,
      player:endpoint.seat??0,spectator,spectatorId:spectator?member.client:'',allowWebsocketFallback:route==='relay',url:`ws://127.0.0.1:${relayPort}/?`+new URLSearchParams({room,run:String(started.serial),member:member.member})},PRODUCT_GAMES[t.game].multiplayer),limitPresentationTo60:players===3};
    await page.evaluate(({options,sharedResources})=>rpc('configure',{language:'ja',music:'none',resources:[],runtimeResources:[],thpracCatalog:[],options,sharedResources}),{options:nativeOptions,sharedResources:shared});
    if(launchNow)await page.evaluate(()=>rpc('launch'));return endpoint;
   };
   const sources=await step('players-start',async()=>{const sources=await Promise.all(members.map(member=>add(member,false,false)));
    await Promise.all(sources.map(e=>e.page.evaluate(()=>rpc('launch'))));
    for(const e of sources)await e.page.evaluate(game=>document.querySelector('iframe').contentWindow.postMessage({protocol:'eagler-touhou/1',game,epoch:1,command:'keyboard',code:'KeyZ',key:'z',keyCode:90,location:0,inputSource:'physical',down:true},location.origin),t.game);
    row.startup=await Promise.all(sources.map(inspect));await save();
    for(const [i,e]of sources.entries())await e.page.screenshot({path:resolve(output,`${id}-startup-${i}.png`)});
    await until(async()=>{const states=await Promise.all(sources.map(inspect));states.forEach(healthy);return states.every(s=>s.frame>=180);},'players frame 180');
    row.playersReady=await Promise.all(sources.map(inspect));
    for(const state of row.playersReady)assert.equal(state.transport?.route,route,'Actual player route must match the requested test path');
    return sources;});
   const join=async(existing)=>{const member={member:randomUUID().replaceAll('-',''),client:'viewer_'+randomUUID().replaceAll('-','')};
    const e=await add(member,true,false);
    // Preparation may outlive the source game. Check before requesting a new
    // admission, just as the launcher checks current room availability.
    if(existing){const current=await inspect(existing);if(current.menu||current.playback?.ended)return null;}
    const socket=await lobby(room,member.client,member.member);sockets.push(socket);
    const offset=socket.messages.length;socket.send(JSON.stringify({type:'spectate'}));
    const admission=await until(async()=>{
     const messages=socket.messages.slice(offset),error=messages.find(m=>m.type==='error');if(error)throw Error(JSON.stringify(error));
     const started=messages.find(m=>m.type==='spectator-start');if(started)return started;
     if(existing){const current=await inspect(existing);if(current.menu||current.playback?.ended)return {ended:true};}
     return null;
    },'spectate',10000);
    if(admission.ended)return null;
    await e.page.evaluate(()=>rpc('launch'));
    await until(async()=>{const s=await inspect(e);healthy(s);return s.menu||s.playback&&s.playback.position>=s.playback.min+120&&!s.playback.seeking;},'spectator history playback');return e;};
   if(recover)assert.equal((await relayFault('drop-opening')).armed,true);
   const viewer=await step('join-during-play',join);row.initial=await inspect(viewer);
   if(lifecycle)await step('guest-pause-confirm-and-restart',async()=>{
    const guest=sources.at(-1),key=async(code,down)=>guest.page.evaluate(({game,code,down})=>rpc('keyboard',
     {code,key:({KeyZ:'z',KeyR:'r',Escape:'Escape'})[code]??code,keyCode:({KeyZ:90,KeyR:82,Escape:27})[code],location:0,inputSource:'physical',down}),{game:t.game,code,down});
    const press=async code=>{await key(code,true);await guest.page.waitForTimeout(150);await key(code,false);await guest.page.waitForTimeout(200);};
    const before=await inspect(sources[0]);await key('KeyZ',false);
    await press('Escape');await guest.page.waitForTimeout(700);
    await guest.page.screenshot({path:resolve(output,id+'-guest-pause.png')});
    const pausedViewer=await inspect(viewer);
    await viewer.page.evaluate(run=>rpc('spectator-playback',{run,action:'live'}),pausedViewer.playback.run);
    await progress(viewer,s=>!s.playback.seeking,'viewer renders the recorded player pause');
    await viewer.page.screenshot({path:resolve(output,id+'-viewer-player-pause.png')});
    await press('KeyZ');await guest.page.waitForTimeout(700);
    await press('KeyR');await guest.page.waitForTimeout(500);
    const resumed=await inspect(sources[0]);healthy(resumed);
    assert.equal(resumed.spectatorSession.generation,before.spectatorSession.generation,'guest confirms Resume while P1 keeps holding Shoot');
    for(const e of sources)await e.page.evaluate(()=>rpc('keyboard',{code:'KeyZ',key:'z',keyCode:90,location:0,inputSource:'physical',down:false}));
    await guest.page.waitForTimeout(500);
    await press('Escape');await guest.page.waitForTimeout(300);await press('KeyR');
    const restarted=await until(async()=>{const s=await inspect(sources[0]);healthy(s);return s.spectatorSession?.generation>before.spectatorSession.generation&&s.frame>=180?s:null;},'guest quick restart after guest Resume');
    for(const e of sources)await e.page.evaluate(game=>rpc('keyboard',{code:'KeyZ',key:'z',keyCode:90,location:0,inputSource:'physical',down:true}),t.game);
    const observed=await progress(viewer,s=>s.spectatorSession?.session===restarted.spectatorSession.session&&s.playback.position>=s.playback.min+120&&!s.playback.seeking,'viewer follows guest restart');
    row.guestMenu={before,resumed,restarted,observed};
   });
   if(recover)assert.ok(row.initial.reconnectAttempt>=1,'recover an actual receiver loss before its first session descriptor');
   const control=async(action,frame)=>{const state=await inspect(viewer);assert.ok(state.playback);await viewer.page.evaluate(({run,action,frame})=>rpc('spectator-playback',{run,action,...(frame===undefined?{}:{frame})}),{run:state.playback.run,action,frame});};
   await step('pause-seek-resume',async()=>{
    await control('pause');const paused=await progress(viewer,s=>s.playback.paused&&!s.playback.seeking,'pause');const before=await Promise.all(sources.map(inspect));
    await viewer.page.waitForTimeout(700);const held=await inspect(viewer);healthy(held);assert.equal(held.playback.position,paused.playback.position);
    const after=await Promise.all(sources.map(inspect));assert.ok(after.every((s,i)=>s.frame>before[i].frame),'viewer pause must not pause players');
    const target=paused.playback.min+20;await control('seek',target);await progress(viewer,s=>!s.playback.seeking&&s.playback.position===target&&s.playback.paused,'backward replay seek');
    await control('play');await progress(viewer,s=>!s.playback.paused&&s.playback.position>target+60,'resume');row.pause={paused:paused.playback,held:held.playback,target};
   });
   await step('upload-backpressure-recovery',async()=>{
    const before=await inspect(viewer),sourceBefore=await Promise.all(sources.map(inspect));
    await sources[0].frame.evaluate(name=>{const s=globalThis[name]??globalThis.__eaglerPeerTransport,socket=s.relay;globalThis.mpUploadWait={reads:0};
     const release=()=>{delete socket.bufferedAmount;mpUploadWait.finished=performance.now();};const unused=setTimeout(release,5000);
     Object.defineProperty(socket,'bufferedAmount',{configurable:true,get(){if(!mpUploadWait.reads++){clearTimeout(unused);mpUploadWait.started=performance.now();setTimeout(release,150);}return 70000;}});},PRODUCT_GAMES[t.game].multiplayer.peerTransportGlobal);
    const after=await progress(viewer,s=>s.playback.received>before.playback.received+120&&s.playback.position>before.playback.position+120,'upload recovery');
    const fault=await sources[0].frame.evaluate(name=>{const s=globalThis[name]??globalThis.__eaglerPeerTransport;return {...mpUploadWait,stopped:!!s.spectatorStopped,failed:!!s.failed};},PRODUCT_GAMES[t.game].multiplayer.peerTransportGlobal);
    assert.ok(fault.reads>0&&fault.finished>fault.started);assert.equal(fault.stopped,false);assert.equal(fault.failed,false);
    const sourceAfter=await Promise.all(sources.map(inspect));sourceAfter.forEach(healthy);assert.ok(sourceAfter.every((s,i)=>s.frame>sourceBefore[i].frame+30));
    row.backpressure={before,after,fault,sourceBefore,sourceAfter};
   });
   await step('sustained-playback',async()=>{const start=(await inspect(viewer)).playback.position;
    row.sustained=await progress(viewer,s=>s.playback.position>=start+duration||complete(s),'sustained native playback');});
   if(recover)await step('spectator-connection-recovery',async()=>{
    const before=await inspect(viewer),sourcesBefore=await Promise.all(sources.map(inspect));
    assertRecoverySource(before);
    const {dropped}=await relayFault('drop-spectator',{spectator:viewer.member.client});
    assert.equal(dropped,true,'terminate the actual receiver socket at the real Relay');
    const after=await progress(viewer,s=>s.receiveEpoch>before.receiveEpoch&&s.playback.received>before.playback.received+120&&s.playback.position>=s.playback.min+120&&!s.playback.seeking,'recovered native playback');
    assert.equal(after.spectatorSession.session,before.spectatorSession.session);
    assert.ok(after.playback.revision>before.playback.revision,'same-run UI revision continues across receiver recovery');
    const sourcesAfter=await Promise.all(sources.map(inspect));sourcesAfter.forEach(healthy);
    assert.ok(sourcesAfter.every((s,i)=>s.frame>sourcesBefore[i].frame));
    row.recovery={before,after,sourcesBefore,sourcesAfter};
   });
   if(restart!=='none')for(const method of restart==='both'?['quick','menu']:[restart])await step('restart-'+method,async()=>{
    if(!canRestart(t,method)){(row.inapplicableActions??=[]).push({action:'restart-menu',reason:'The native pause menu has Resume and Quit; Restart uses R.'});return;}
    const before=await inspect(viewer),sourceBefore=await inspect(sources[0]);
    const key=async(code,down,endpoint=sources[0])=>endpoint.page.evaluate(({game,code,down})=>document.querySelector('iframe').contentWindow.postMessage({protocol:'eagler-touhou/1',game,epoch:1,command:'keyboard',code,key:code==='Escape'?'Escape':code==='KeyR'?'r':code==='KeyZ'?'z':'ArrowUp',keyCode:({Escape:27,KeyR:82,KeyZ:90,ArrowUp:38})[code],location:0,inputSource:'physical',down},location.origin),{game:t.game,code,down});
    const press=async code=>{await key(code,true);await sources[0].page.waitForTimeout(150);await key(code,false);await sources[0].page.waitForTimeout(200);};
    // Shared native menus merge seat controls. Release every shoot key so
    // the selecting seat can produce a real Z edge in that merged input.
    for(const e of sources)await key('KeyZ',false,e);
    await press('Escape');await sources[0].page.waitForTimeout(650);
    if(method==='quick')await press('KeyR');
    else{await press('ArrowUp');await press('KeyZ');await sources[0].page.waitForTimeout(700);await press('ArrowUp');await press('KeyZ');}
    const sourceAfter=await until(async()=>{const state=await inspect(sources[0]);healthy(state);return state.spectatorSession?.generation>sourceBefore.spectatorSession?.generation&&state.frame>=180?state:null;},'new source native generation');
    for(const e of sources)await key('KeyZ',true,e);
    const after=await progress(viewer,s=>s.spectatorSession?.session===sourceAfter.spectatorSession.session&&s.playback.run.startsWith('s'+sourceAfter.spectatorSession.session+'_')&&s.receiveEpoch>before.receiveEpoch&&s.playback.position>=s.playback.min+120&&!s.playback.seeking,'viewer resumes after '+method+' restart');
    (row.restarts??=[]).push({method,before,sourceBefore,sourceAfter,after});
   });
   const admissionStep='late-join-after-recovery';
   const late=await step(admissionStep,()=>join(viewer));
   row.late=late?await inspect(late):null;
   const current=await inspect(viewer);
   if(waitsForEnd(challenge)||current.menu||current.playback.ended)await step('normal-end-buffer-drain',async()=>{
    if(!complete(await inspect(viewer))){
     await control('pause');const paused=await progress(viewer,s=>s.playback.paused,'pause before completion');
     const ended=await progress(viewer,s=>s.playback.ended,'source normal End');
     assert.equal(ended.playback.position,paused.playback.position,'completed upload preserves paused playback');
     row.completedWhilePaused=ended;
     if(lifecycle){
      await until(async()=>((await inspect(viewer)).replayFile?.bytes??0)>0,'complete native Replay transfer before local results',20000);
      row.savedSpectatorReplay=await validateReplay(viewer);assert.equal(row.savedSpectatorReplay.valid,true,'title-native Replay validator accepts the received file');
     }
     await control('play');
    }
    row.completed=await until(async()=>{const s=await inspect(viewer);healthy(s);return complete(s)?s:null;},'consume complete replay tail');
    await save();
    if(lifecycle){
     await until(async()=>{const state=await inspect(viewer);healthy(state);return state.menu;},'original local result menu after the complete Replay tail',20000);
     row.stage='native-replay-validation';await save();
     row.stage='native-replay-save-menu';await save();
     const list=async()=>{const r=await viewer.page.evaluate(()=>rpc('list'));return (r.files??[]).map(f=>typeof f==='string'?f:f.path??f.name).filter(f=>/\.rpyx?$/.test(f));};
     const beforeFiles=await list(),press=async(code,keyCode,key=code)=>{await viewer.page.evaluate(fields=>rpc('keyboard',fields),{code,key,keyCode,location:0,inputSource:'physical',down:true});
      await viewer.page.waitForTimeout(100);await viewer.page.evaluate(fields=>rpc('keyboard',fields),{code,key,keyCode,location:0,inputSource:'physical',down:false});await viewer.page.waitForTimeout(250);};
     await viewer.page.waitForTimeout(1400);
     await viewer.page.screenshot({path:resolve(output,id+'-native-result.png')});
     if(t.game==='th11')await press('ArrowDown',40);
     let savedFile;
     for(let attempt=0;attempt<48&&!savedFile;++attempt){
      let navigation=false;
      if(t.game==='th10'){
       const menu=await viewer.frame.evaluate(()=>{const r=globalThis.__th10Runtime;return Array.from(new Int32Array(r.core.memory.buffer,r.core.sdl_game_status(),14)).slice(10);});
       (row.nativeMenuTrace??=[]).push(menu);
       if(menu[0]===8&&menu[1]!==1){await press(menu[1]===2?'ArrowUp':'ArrowDown',menu[1]===2?38:40);navigation=true;}
      }
      if(t.game==='th15'){
       const menu=await viewer.frame.evaluate(()=>{const r=globalThis.__th15Runtime??globalThis.Module;const c=r.core??r.Module??r;return Array.from(new Int32Array(c.HEAPU8.buffer,c._th15_mp_result_status(),7));});
       (row.nativeMenuTrace??=[]).push(menu);
       if(menu[1]===6&&menu[2]!==2){await press('ArrowDown',40);navigation=true;}
      }
      if(!navigation)await press('KeyZ',90,'z');
      savedFile=(await list()).find(path=>!beforeFiles.includes(path));
     }
     assert.ok(savedFile,'the original slot/name UI saves a Replay through real keyboard input');
     const savedBytes=await viewer.page.evaluate(path=>rpc('read',{path}),savedFile);
     await writeFile(resolve(output,id+'-native-menu'+extname(savedFile)),new Uint8Array(savedBytes.bytes));
     row.nativeMenuSave={path:savedFile,bytes:savedBytes.bytes.length,validation:await validateReplay(viewer,savedBytes.bytes)};
     assert.equal(row.nativeMenuSave.validation.valid,true,'the original save UI produces a native-valid Replay');
     row.stage='local-results-peer-exit';await save();
     const before=await Promise.all(sources.map(inspect));
     await sources[0].frame.evaluate(()=>globalThis.__eaglerPeerTransport.close());
     await sources[1].page.waitForTimeout(1000);const survivor=await inspect(sources[1]);healthy(survivor);
     row.localResultsPeerExit={before,survivor};
     if(t.game==='th11'){
      const guest=sources[1],key=down=>guest.page.evaluate(down=>rpc('keyboard',{code:'KeyZ',key:'z',keyCode:90,location:0,inputSource:'physical',down}),down);
      await key(false);await guest.page.waitForTimeout(250);await key(true);await guest.page.waitForTimeout(150);await key(false);
      await until(()=>guest.frame.evaluate(()=>__th11Runtime.core.th11_phase()===0),'P2 returns to its local title after P1 leaves',15000);
      row.localResultsPeerExit.returnedTitle=await inspect(guest);healthy(row.localResultsPeerExit.returnedTitle);
     }
    }
   });
   // Keep the first spectator's replay tail even if the game ended during the second admission.
   row.stage=admissionStep;
   assertLateSpectator(current,row.late);
   await step('screenshots',async()=>{for(const [i,e]of endpoints.entries())await e.page.screenshot({path:resolve(output,`${id}-${e.spectator?'viewer':'player'}-${i}.png`)});});
   if(stopStream){
    assert.equal((await inspect(viewer)).playback.ended,false,'forced stream failure requires a live source game');
    await step('stream-failure-isolation',async()=>{
     const before=await Promise.all(sources.map(inspect));
     await sources[0].frame.evaluate(name=>{const state=globalThis[name]??globalThis.__eaglerPeerTransport;
      if(state.route==='rtc')state.signal.send(JSON.stringify({type:'spectator-stop',generation:state.spectatorSession?.generation}));
      else state.relay.send(new Uint8Array([0xe8,0x53,0x54,0x4f,0x50,1]));
     },PRODUCT_GAMES[t.game].multiplayer.peerTransportGlobal);
     const stopped=[];
     for(const e of [viewer,late])stopped.push(await until(async()=>{
      const state=await inspect(e);if(!state.failed||!state.terminal.length)return null;
      assert.ok(state.terminal.some(event=>event.event==='error'||event.event==='exit'&&event.status!=='success'),'native receiver must report abnormal stream termination');return state;
     },'abnormal spectator exit'));
     const after=await until(async()=>{const states=await Promise.all(sources.map(inspect));states.forEach(healthy);return states.every((s,i)=>s.frame>before[i].frame+30)?states:null;},'players survive spectator termination');
     row.streamStopped={before,stopped,after};
    });
   }
   assert.deepEqual(row.errors,[]);assert.deepEqual(row.consoleErrors,[]);assert.deepEqual(row.httpErrors,[]);row.passed=true;
  }catch(error){row.passed=false;row.error=String(error.stack||error);row.failure=[];for(const [i,e]of endpoints.entries())try{row.failure.push(await inspect(e));await e.page.screenshot({path:resolve(output,`${id}-failure-${i}.png`)});}catch{}
  }finally{await closeRoomContexts(contexts);await browser?.close();for(const s of sockets)s.close();
   await until(()=>sockets.every(s=>s.readyState===WebSocket.CLOSED),'lobby cleanup',10000);relay?.kill();if(row.errors.length||row.consoleErrors.length||row.httpErrors.length)row.passed=false;await save();console.log(`${id} ${row.passed?'PASS':'FAIL'} ${row.stage} ${row.error?.split('\n')[0]??''}`);}
 }
}finally{server.close();relay?.kill();await writeFile(resolve(output,'relay.log'),relayLog);}
});
if(!result.passed){console.error(result.failure??'MP cases failed');process.exitCode=1;}
}
