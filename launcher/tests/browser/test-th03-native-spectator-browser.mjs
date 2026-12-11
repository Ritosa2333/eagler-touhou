// Three production multiplayer Wasm instances, real local Relay and private DATA.
// Tests live playback, pause, seeking, and original sound effects.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {spawn} from 'node:child_process';
import puppeteer from 'puppeteer-core';
import {findChromiumExecutable} from '../../lib/chromium-executable.mjs';
import {PRODUCT_GAMES,multiplayerInputTimingPolicy} from '../../../common/contracts/product-catalog.mjs';
import {verifyPc98IceRestart} from './verify-pc98-ice-restart.mjs';
import {installTh03RoomOptionsProbe,verifyTh03RoomOptions,verifyTh03RoomOptionsAtStart} from './verify-th03-room-options.mjs';
import {verifyTh03SelectionReplay} from './verify-th03-selection-replay.mjs';
const game=process.env.ROOM_RUNTIME_GAME;
assert(['th01','th02','th03','th04'].includes(game),'ROOM_RUNTIME_GAME must be a multiplayer title');
const forceRelay=game==='th03'&&process.env.TH03_TEST_RELAY==='1';
const roomOptions=game==='th03'&&process.env.TH03_TEST_ROOM_OPTIONS==='1';
const turnLab=game==='th03'&&process.env.TH03_TEST_TURN_LAB?JSON.parse(process.env.TH03_TEST_TURN_LAB):null;
const twoPages=process.env.TH03_TEST_TWO_PAGES==='1';
const liveWindow=process.env.TH03_TEST_LIVE_WINDOW?JSON.parse(process.env.TH03_TEST_LIVE_WINDOW):null;
if(liveWindow)assert(twoPages,'live comparison uses two independent player pages');
if(twoPages)assert(turnLab,'two-page TH03 comparison requires measured TURN');
if(turnLab){
  assert(!forceRelay&&!process.env.TH03_TEST_RTC_JITTER&&!process.env.TH03_TEST_NETWORK_DELAY_MS&&!process.env.TH03_TEST_NETWORK_JITTER_MS,
    'TURN latency test must not also wrap input sends or use WebSocket fallback');
  assert(turnLab.servers.length===2&&Number.isFinite(turnLab.targetRttMs)&&turnLab.targetRttMs>0&&
    Number.isFinite(turnLab.rttToleranceMs)&&turnLab.rttToleranceMs>0);
}
const profileNative=game==='th03'&&process.env.TH03_TEST_PROFILE==='1';
const peerPoseTest=game==='th03'?process.env.TH03_TEST_PEER_POSES:undefined;
const spectatorMotion=game==='th03'&&process.env.TH03_TEST_SPECTATOR_MOTION==='1';
const testStart=game==='th03'&&process.env.TH03_TEST_EARLY_START==='1';
const testShot=game==='th03'&&process.env.TH03_TEST_EARLY_SHOT==='1';
const testSpectatorAudio=game==='th03'&&process.env.TH03_TEST_SPECTATOR_AUDIO==='1';
const pauseLocales=game==='th03'&&process.env.TH03_TEST_PAUSE_LOCALES==='1';
const cpuThrottle=Number(process.env.TH03_TEST_CPU_THROTTLE??1);
const selectionReplay=game==='th03'&&process.env.TH03_TEST_SELECTION_REPLAY==='1';
const lateJoin=selectionReplay||twoPages||process.env.PC98_TEST_INPUT_ONLY_LATE==='1'||process.env.PC98_TEST_LATE_JOIN==='1';
const timing=multiplayerInputTimingPolicy(PRODUCT_GAMES[game].multiplayer);
const spectatorCanvas=game==='th03'?'#canvas':'body > canvas:last-of-type';
const replayRequests=[];
for(const key of ['ROOM_RUNTIME_ROOT','ROOM_RUNTIME_DATA'])assert(process.env[key],key+' is required');
const runtime=resolve(process.env.ROOM_RUNTIME_ROOT),out=resolve(process.env.ROOM_RUNTIME_OUTPUT??'.cache/native-room-retention',game);
await mkdir(out,{recursive:true});
const data=await readFile(process.env.ROOM_RUNTIME_DATA),fonts=new Map();
let profiledRoom;
if(profileNative||testStart||peerPoseTest){
 const source=await readFile(resolve(runtime,'managed-native-room.mjs'),'utf8');
 const factory="return globalThis.createTh03Classic({locateFile:name=>name.endsWith('.wasm')?'./native-classic.wasm':name});";
 assert(source.includes(factory),'native module profiling hook');
 profiledRoom=source.replace(factory,`
 if(${testStart}&&new URL(location.href).searchParams.get('runtimeEpoch')==='2'){
  await new Promise(resolve=>setTimeout(resolve,1500));
  globalThis.th03RouteDuringLoad=globalThis.__eaglerNetplayPath??null;
 }
 const module=await globalThis.createTh03Classic({locateFile:name=>name.endsWith('.wasm')?'./native-classic.wasm':name});
 const profile=globalThis.th03NativeProfile={};
 for(const name of ['step_pair','capture','restore','audio_commit','present']){
  const key='_th03_classic_'+name, original=module[key];
  module[key]=(...args)=>{const start=performance.now();try{return original(...args);}finally{const values=profile[name]??=[];values.push(performance.now()-start);}};
 }
 if(${!!peerPoseTest}){
  const nativeFrame=module._th03_classic_peer_frame, present=module._th03_classic_present;
  if(${peerPoseTest==='unbuffered'})module._th03_classic_peer_frame=(frame,cursor)=>nativeFrame(frame,-1);
  module._th03_classic_present=(...args)=>{
   const pixels=present(...args);
   if(pixels)globalThis.th03PeerAnchor=module._th03_classic_peer_shown();
   return pixels;
  };
 }
 return module;`);
}
let instrumentedRuntime=null;
if(process.env.PC98_TEST_ENDING==='1'){
  assert.equal(game,'th02');
  let source=await readFile(resolve(runtime,'netplay/runtime.js'),'utf8');
  const config='config={...launchDefaults,...settings};';
  assert(source.includes(config));source=source.replace(config,'config={...launchDefaults,...settings,stage:4};');
  const marker=' m.netBeginFrame(frame,replay);';assert(source.includes(marker));
  source=source.replace(marker,` if(frame===500&&mailbox>=0){const h=emulator.module.HEAPU8,cb=mailbox-patch.entries.mailbox,d=cb+(patch.dataSegment-patch.codeSegment)*16,end=h.slice(d+0x1a18,d+0x1a1c);emulator.module.thDirtyMark?.(cb+patch.entries.input_hook,5);h[cb+patch.entries.input_hook]=0xea;h.set(end,cb+patch.entries.input_hook+1);}\n`+marker);
  const hook=' emulator.module.playerArt.view(localSlot);';assert(source.includes(hook));
  source=source.replace(hook,hook+`\n {const fs=emulator.module.FS,open=fs.open;fs.open=function(path,...args){const result=open.call(this,path,...args);if(typeof path==='string'&&/maine\\.exe$/i.test(path))notifyParent({protocol:PROTOCOL,event:'qa-ending-open'});return result;};}`);
  instrumentedRuntime=Buffer.from(source);
}
if(process.env.PC98_TEST_CHALLENGE_EVENTS==='1'){
  assert(['th02','th04'].includes(game));
  const source=await readFile(resolve(runtime,'netplay/runtime.js'),'utf8');
  const marker='  try{emulator.step();}catch(error){challenge?.abort();throw error;}';
  assert(source.includes(marker),'challenge instrumentation boundary');
  const inject=game==='th02'?`if(challengeLayout&&[180,360,540,720].includes(ticks)){
    const h=m.HEAPU8,v=new DataView(h.buffer),cb=mailbox-patch.entries.mailbox,d=cb+(patch.dataSegment-patch.codeSegment)*16;
    if(ticks===540){m.thDirtyMark?.(d+0x2b94,1);h[d+0x2b94]=1;}
    else{
      if(ticks===720){m.thDirtyMark?.(cb+patch.entries.personal_stats,4);v.setUint32(cb+patch.entries.personal_stats,999999,true);}
      let at=-1;for(let i=0;i<20;i++){const q=d+0x3ce6+i*16;if(h[q]===0){at=q;break;}}if(at<0)throw Error('test item slot');
      m.thDirtyMark?.(at,16);h.fill(0,at,at+16);h[at]=1;h[at+1]=ticks===180?2:ticks===360?4:1;
      const x=v.getInt16(d+0x2b86,true),y=v.getInt16(d+0x2b88,true)*16;
      for(const k of [2,6])v.setInt16(at+k,x,true);for(const k of [4,8])v.setInt16(at+k,y,true);
    }
  }`:`if(challengeLayout&&[180,360,540,720].includes(ticks)){
    const h=emulator.module.HEAPU8,v=new DataView(h.buffer),cb=mailbox-patch.mailbox_cs_offset,d=gameDataBase();
    if(ticks===540){emulator.module.thDirtyMark?.(d+0x4662,9);h[d+0x4662]=0;h[d+0x4669]=1;h[d+0x466a]=0;}
    else if(ticks===720){emulator.module.thDirtyMark?.(cb+patch.personal_stats.cs_offset,4);v.setUint32(cb+patch.personal_stats.cs_offset,3000000,true);}
    else{
      let at=-1;for(let i=0;i<32;i++){const q=d+0xaf34+i*20;if(h[q]===0){at=q;break;}}if(at<0)throw Error('test item slot');
      emulator.module.thDirtyMark?.(at,20);h.fill(0,at,at+20);h[at]=1;h[at+14]=ticks===180?4:5;
      const x=v.getInt16(d+0x464e,true),y=v.getInt16(d+0x4650,true);
      for(const k of [2,6])v.setInt16(at+k,x,true);for(const k of [4,8])v.setInt16(at+k,y,true);
    }
  }`;
  instrumentedRuntime=Buffer.from(source.replace(marker,inject+'\n'+marker));
}
if(process.env.PC98_TEST_DISABLE_FOCUS==='1'){
  assert.equal(game,'th02');
  const source=instrumentedRuntime?.toString()??await readFile(resolve(runtime,'netplay/runtime.js'),'utf8');
  const marker=' writeInputs(m.HEAPU8,mailbox,patch,nativeInput(inputs),players,config,(at,size)=>m.thDirtyMark?.(at,size));';
  assert(source.includes(marker),'native focus instrumentation boundary');
  instrumentedRuntime=Buffer.from(source.replace(marker,marker+`
 if(mailbox>=0&&state()&&(config.focusEnabled!==false||m.HEAPU8[mailbox+patch.focus.enabledOffset]!==0))throw Error('TH02 disabled focus did not reach native game');`));
}
let relayLog='',browser,page,liveOptions,liveRound=1,liveStarted=0,liveRequested=0;
const pages=[],clients=[],errors=[],relay=spawn(process.execPath,['services/relay/src/netplay-relay.mjs'],{
  cwd:resolve('..'),windowsHide:true,env:{...process.env,...(forceRelay?{EAGLER_NETPLAY_GAMEPLAY_RELAY_FALLBACK:'1'}:{}),EAGLER_NETPLAY_RELAY_HOST:'127.0.0.1',EAGLER_NETPLAY_RELAY_PORT:'0',EAGLER_NETPLAY_STUN_URLS:'',EAGLER_NETPLAY_TH09_SPECTATOR_TIMELINE:'1'},stdio:['ignore','pipe','pipe']});
relay.stdout.on('data',b=>relayLog+=b);relay.stderr.on('data',b=>relayLog+=b);
async function wait(check,label,timeout=90000){const until=Date.now()+timeout;while(Date.now()<until){if(await check())return;await new Promise(r=>setTimeout(r,30));}throw Error(label+' timed out\n'+relayLog);}
const html=`<!doctype html><meta charset="utf-8">${liveWindow?`<title>${liveWindow.title}</title>`:''}<style>body{margin:0;background:#111;display:flex}iframe{width:640px;height:480px;border:0}</style><script>
window.events=[];window.__eaglerPrepareManagedRuntimeDataV1=async()=>{const buffer=await(await fetch('/data')).arrayBuffer();return{buffer,bytes:buffer.byteLength};};
addEventListener('message',e=>{if(e.data?.protocol==='eagler-touhou/1')events.push(e.data)});
window.addRuntime=n=>{const f=document.createElement('iframe');f.id='p'+n;f.src='/runtime/${game}.html?hosted=1&managedData=1&runtimeVariant=multiplayer&runtimeEpoch='+(n+1);document.body.append(f);};
window.rpc=(n,command,fields={})=>new Promise((ok,no)=>{const f=document.querySelector('#p'+n),request=crypto.randomUUID(),timer=setTimeout(()=>{removeEventListener('message',recv);no(Error(command+' timeout'));},90000);function recv(e){if(e.source===f.contentWindow&&e.data?.event==='exit'){clearTimeout(timer);removeEventListener('message',recv);no(Error('Native exit: '+e.data.status));return;}if(e.source===f.contentWindow&&e.data?.request===request){clearTimeout(timer);removeEventListener('message',recv);e.data.ok?ok(e.data):no(Error(e.data.error));}}addEventListener('message',recv);f.contentWindow.postMessage({protocol:'eagler-touhou/1',game:'${game}',epoch:n+1,request,command,...fields},location.origin);});</script>`;
async function driveLiveMatch(seat){
  const {managedAPI}=await import('/runtime/managed-native-room.mjs');
  const origin=managedAPI.health().presentedFrame,started=performance.now();
  const keys=[['ArrowUp',38],['ArrowRight',39],['ArrowDown',40],['ArrowLeft',37]];
  const directions=[[0],[0,1],[1],[1,2],[2],[2,3],[3],[3,0]];
  const set=([code,keyCode],down)=>window.__eaglerPC98Input.key({code,key:code,keyCode,down});
  let movement=-1,charge=-1,confirm=-1;
  function drive(now){
    const state=managedAPI.health();
    if(state.scene===9){
      if(confirm!==-1){set(['KeyZ',90],false);confirm=-1;}
      const step=Math.max(0,Math.floor((state.presentedFrame-origin)/6));
      if(step!==movement){
        const side=step%8,clockwise=(Math.floor(step/32)+seat)%2===0;
        const held=directions[clockwise?side:7-side];
        keys.forEach((key,index)=>set(key,held.includes(index)));movement=step;
      }
      const next=Math.floor((now-started)/2400)%2;
      if(next!==charge){set(['ShiftLeft',16],next===0);charge=next;}
    }else{
      if(movement!==-1){keys.forEach(key=>set(key,false));set(['ShiftLeft',16],false);movement=charge=-1;}
      const next=Math.floor((now-started)/350)%2;
      if(next!==confirm){set(['KeyZ',90],next===0);confirm=next;}
    }
    requestAnimationFrame(drive);
  }
  requestAnimationFrame(drive);
}
const server=createServer(async(req,res)=>{try{
  const {pathname:path,searchParams}=new URL(req.url,'http://localhost');
  const requestedRound=Number(searchParams.get('round')??1);
  if(/\/api\/replay(?:\/|$)/.test(path))replayRequests.push(path);
  if(liveWindow&&path==='/compare'){
    res.setHeader('content-type','text/html; charset=utf-8');
    res.end(`<!doctype html><meta charset="utf-8"><title>TH03 · 实时对照</title><style>body{background:#111;color:#eee;font:16px system-ui;margin:0;display:grid;grid-template-columns:1fr 1fr;gap:8px}section{text-align:center}iframe{height:min(calc(100vh - 46px),38vw);width:100%;border:0}p{margin:8px}</style><section><p></p><iframe></iframe></section><section><p></p><iframe></iframe></section><script>
    const panels=[...document.querySelectorAll('iframe')];
    const origins=[location.origin,'http://127.0.0.1:${liveWindow.peerPort}'];
    const captions=${JSON.stringify(liveWindow.captions??['改前 · 150 ± 50 ms','改后 · 150 ± 50 ms'])};
    document.querySelectorAll('section p').forEach((label,i)=>label.textContent=captions[i]);
    let round=${liveRound-1}, timer, active;
    function next(){
      clearTimeout(timer);round++;active=new Set();
      panels.forEach((panel,i)=>panel.src=origins[i]+'/live-view?round='+round);
      timer=setTimeout(next,40000);
    }
    addEventListener('message',event=>{
      const seat=panels.findIndex((panel,i)=>event.source===panel.contentWindow&&event.origin===origins[i]);
      if(seat<0||event.data?.th03LiveRound!==round)return;
      if(event.data.state==='battle'){
        active.add(seat);
        if(active.size===2){clearTimeout(timer);timer=setTimeout(next,28000);}
      }else if(event.data.state==='end'&&active.size===2){clearTimeout(timer);timer=setTimeout(next,700);}
    });
    next();</script>`);return;
  }
  if(liveWindow&&path==='/live-options'){
    res.setHeader('content-type','application/json');res.setHeader('cache-control','no-store');
    res.end(JSON.stringify(requestedRound===liveRound?liveOptions??null:null));return;
  }
  if(liveWindow&&path==='/live-start'&&req.method==='POST'&&requestedRound===liveRound){liveStarted=requestedRound;res.writeHead(204).end();return;}
  if(liveWindow&&path==='/live-view'){
    liveRequested=Math.max(liveRequested,requestedRound);
    res.setHeader('content-type','text/html; charset=utf-8');
    res.end(html+`<style>iframe{width:100vw;height:100vh}</style><script>
    const round=${requestedRound};
    const query='?round='+round;
    const announce=state=>parent.postMessage({th03LiveRound:round,state},'http://127.0.0.1:${liveWindow.viewPort}');
    let battle=false;
    addEventListener('message',event=>{
      if(event.source!==document.querySelector('#p0')?.contentWindow||event.origin!==location.origin)return;
      const match=event.data?.match;
      if(Number.isInteger(match?.winner)){announce('end');return;}
      if(match&&!battle){battle=true;announce('battle');}
    });
    addEventListener('DOMContentLoaded',async()=>{
      addRuntime(0);
      let options;
      while(!(options=await(await fetch('/live-options'+query)).json())||!events.some(e=>e.event==='ready'))await new Promise(r=>setTimeout(r,100));
      await rpc(0,'configure',{music:'none',options,resources:[],runtimeResources:[],sharedResources:[]});
      await fetch('/live-start'+query,{method:'POST'});
      await rpc(0,'launch',{launchSerial:1});
      const frame=document.querySelector('#p0').contentWindow;
      await frame.th03LiveDrive(0);
    });</script>`);return;
  }
  if(path==='/'){res.setHeader('content-type','text/html');res.end(html);return;}
  if(path==='/data'){res.end(data);return;}
  if(fonts.has(path)){res.end(fonts.get(path));return;}
  if(!path.startsWith('/runtime/'))throw Error('route');
  const file=resolve(runtime,path.slice(9));if(!file.startsWith(runtime+sep))throw Error('path');
  if(liveWindow&&path==='/runtime/th03.html'){
    res.setHeader('content-type','text/html');
    const source=await readFile(file,'utf8');
    res.end(source.replace('<head>',`<head><script>
      const seat=Number(new URL(location.href).searchParams.get('runtimeEpoch'))-1;
      const Original=globalThis.RTCPeerConnection;
      globalThis.RTCPeerConnection=class extends Original {constructor(options){super({...options,iceServers:[${JSON.stringify(turnLab.servers)}[seat]],iceTransportPolicy:'relay'});}};
      globalThis.th03LiveDrive=${driveLiveMatch.toString()};
    </script>`));return;
  }
  if(profiledRoom&&path==='/runtime/managed-native-room.mjs'){res.setHeader('content-type','text/javascript');res.end(profiledRoom);return;}
  res.setHeader('content-type',({'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.wasm':'application/wasm','.json':'application/json','.css':'text/css'})[extname(file)]||'application/octet-stream');if(instrumentedRuntime&&path==='/runtime/netplay/runtime.js'){res.end(instrumentedRuntime);return;}
  if(instrumentedRuntime&&game==='th02'&&path==='/runtime/netplay/runtime.json'){const manifest=JSON.parse(await readFile(file,'utf8'));manifest.assets['netplay/runtime.js']=createHash('sha256').update(instrumentedRuntime).digest('hex');res.end(JSON.stringify(manifest));return;}
  if(process.env.PC98_TEST_ENDING==='1'&&path==='/runtime/netplay/managed-runtime.js'){const source=await readFile(file,'utf8');assert(source.includes('notify(data.message)'));res.end(source.replace('notify(data.message)',"(data.message.event?.startsWith('qa-')?globalThis.__eaglerPC98Emit({event:data.message.event,name:data.message.name,tick:data.message.tick}):notify(data.message))"));return;}
  if(process.env.PC98_TEST_LATE_FRAME==='1'&&path==='/runtime/netplay/managed-runtime.js'){const source=await readFile(file,'utf8');if(!source.includes('return sync;'))throw Error('test runtime hook missing');res.end(source.replace('return sync;','globalThis.testManagedRuntime=sync;return sync;'));return;}
  res.end(await readFile(file));
}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(liveWindow?.port??0,'127.0.0.1',r));
function send(client,message,predicate){return new Promise((ok,no)=>{const timer=setTimeout(()=>{cleanup();no(Error('Relay timeout '+JSON.stringify(message)));},15000);
  function receive(e){const m=JSON.parse(e.data);if(m.type==='error'){cleanup();no(Error(m.error));}else if(predicate(m)){cleanup();ok(m);}}
  function cleanup(){clearTimeout(timer);client.removeEventListener('message',receive);}
  client.addEventListener('message',receive);if(message)client.send(JSON.stringify(message));});}
const playerFrame=()=>{
  if(typeof globalThis.th03NativeFrame==='number')return globalThis.th03NativeFrame;
  if(typeof globalThis.__eaglerNetplayLanFrame==='number')return globalThis.__eaglerNetplayLanFrame;
  const c=globalThis.Module;return c?._th09_rollback_info?c.HEAPU32[(c._th09_rollback_info()>>>2)+1]:0;
};
scenario: try{
  await wait(()=>/listening ws:\/\/127.0.0.1:(\d+)/.test(relayLog),'Relay startup');
  const port=/listening ws:\/\/127.0.0.1:(\d+)/.exec(relayLog)[1];
  let room=game+'mp-1234';
  async function seatClients(){for(let actor=0;actor<(lateJoin?2:3);actor++){
    const client=new WebSocket('ws://127.0.0.1:'+port+'/?'+new URLSearchParams({room,lobby:'retention_client_'+actor,member:'retention_member_'+actor,intent:actor?'join':'create',players:'2',difficulty:'1'}));clients.push(client);
    client.addEventListener('message',e=>{const message=JSON.parse(e.data);if(message.room)client.retentionRoom=message.room;});
    await send(client,null,m=>m.type==='state');
    await send(client,actor<2?{type:'take-seat',seat:actor,loadout:0}:{type:'spectate'},m=>actor<2?!!m.room?.seats[actor]:m.room?.spectators?.some(s=>s.clientId==='retention_client_2'));
  }}
  await seatClients();
  const executablePath=await findChromiumExecutable();
  const args=['--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows'];
  const origin='http://127.0.0.1:'+server.address().port;
  browser=await puppeteer.launch({executablePath,headless:true,args});
  async function openPage(actor){
    const client=twoPages?await (await browser.createBrowserContext()).newPage():await browser.newPage();
    pages.push(client);
    client.on('pageerror',e=>errors.push(e.message));
    if(roomOptions)await client.evaluateOnNewDocument(installTh03RoomOptionsProbe);
    if(cpuThrottle!==1)await client.emulateCPUThrottling(cpuThrottle);
    if(forceRelay)await client.evaluateOnNewDocument(()=>Object.defineProperty(globalThis,'RTCPeerConnection',{value:undefined,configurable:true}));
    if(turnLab&&!liveWindow)await client.evaluateOnNewDocument(servers=>{
    const seat=Number(new URL(location.href).searchParams.get('runtimeEpoch'))-1;
    if(!Number.isInteger(seat)||seat<0||seat>1)return;
    const Original=globalThis.RTCPeerConnection;
    globalThis.RTCPeerConnection=class extends Original {
      constructor(configuration){super({...configuration,iceServers:[servers[seat]],iceTransportPolicy:'relay'});}
    };
    },turnLab.servers);
    client.on('dialog',dialog=>{errors.push(dialog.message());void dialog.dismiss();});
    client.on('console',m=>console.log('Runtime:',m.text()));
    await client.setViewport({width:twoPages?640:1920,height:twoPages?480:540});
    await client.goto(origin+(twoPages?'/?player='+actor:''));
    await client.evaluate(actors=>{for(const n of actors)addRuntime(n);},twoPages?[actor]:[0,1,2]);
    await client.waitForFunction(count=>events.filter(e=>e.event==='ready').length===count,{timeout:120000},twoPages?1:3);
    return client;
  }
  page=await openPage(liveWindow?1:0);
  if(twoPages&&!liveWindow){
    await openPage(1);
    const targets=await Promise.all(pages.map(async client=>{
      const session=await client.createCDPSession();
      try{const {targetInfo}=await session.send('Target.getTargetInfo');return {targetId:targetInfo.targetId,contextId:targetInfo.browserContextId,url:targetInfo.url};}
      finally{await session.detach();}
    }));
    assert.equal(new Set(targets.map(item=>item.targetId)).size,2);
    assert.equal(new Set(targets.map(item=>item.contextId)).size,2);
    console.log('TH03_TWO_BROWSER_PAGES',JSON.stringify({runtime,targets}));
  }
  const pageFor=actor=>twoPages&&!liveWindow?pages[actor]:page;
  const frames=()=>Array.from({length:twoPages?2:3},(_,actor)=>pageFor(actor).frames().find(f=>new URL(f.url()).searchParams.get('runtimeEpoch')===String(actor+1)));
  const waitingOptions=roomOptions?await verifyTh03RoomOptions(page,frames):null;
  async function startRoom(){
    for(let actor=0;actor<2;actor++)await send(clients[actor],{type:'set-ready',ready:true},m=>m.room?.seats[actor]?.ready);
    return send(clients[0],{type:'start',inputDelay:0,adonisMode:timing.rollback?0:1,predictionLimit:timing.predictionLimit},m=>m.type==='start');
  }
  const start=await startRoom();
  let run=start.serial,roles=[0,1,null];
  const options=actor=>({touchEnabled:process.env.PC98_TOUCH_INPUT==='1',touchMovementMode:'touch-unlimited',touchSensitivity:150,netplayMode:'lan',netplayShowHitboxes:game==='th03'&&actor!==2,netplayChallengeMode:process.env.PC98_TEST_CHALLENGE==='1',netplayDisableFocus:process.env.PC98_TEST_DISABLE_FOCUS==='1',netplayUrl:'ws://127.0.0.1:'+port+'/?'+new URLSearchParams({room,run:String(run),member:'retention_member_'+actor,...roles[actor]===null?{spectator:'retention_client_'+actor}:{player:String(roles[actor])}}),netplayPlayer:roles[actor]??0,netplayPlayerCount:2,netplaySeed:1234,netplayDifficulty:game==='th03'?3:1,netplayLoadouts:[{character:0,shot:0},{character:0,shot:1}],netplayInputDelay:0,netplayInputDelayAuto:false,netplayAdonisMode:timing.rollback?0:1,netplayPredictionLimit:timing.predictionLimit,netplaySpectator:roles[actor]===null,netplaySpectatorId:roles[actor]===null?'retention_client_'+actor:'',netplaySpectatorCount:1,netplaySpectatorTimeline:true});
  const configure=async(actor,serial)=>{
    const locale=pauseLocales?[
      {options:{th03PauseLocale:'en'}},
      {language:'lang_zh-hans'},
      {language:'lang_zh-hant'},
    ][actor]:{};
    await pageFor(actor).evaluate(async({actor,options,language,music})=>rpc(actor,'configure',{music,options,language,resources:[],runtimeResources:[],sharedResources:[]}),
      {actor,options:{...options(actor),...locale.options},language:locale.language,music:testSpectatorAudio&&actor===2?'ogg':'none'});
    // Give the running native title several ticks between protocol commands.
    // Configuration must not initialize or connect the upcoming run early.
    await new Promise(r=>setTimeout(r,500));
    await pageFor(actor).evaluate(({actor,serial})=>rpc(actor,'launch',{launchSerial:serial}),{actor,serial});
  };
  if(liveWindow){
    console.log('TH03_LIVE_READY',JSON.stringify({title:liveWindow.title,origin}));
    for(;;){
      liveOptions={...options(0),netplayShowHitboxes:false};
      await wait(()=>liveStarted===liveRound,'live browser opens',1200000);
      const peer=frames()[1];
      const battle=(async()=>{
        await configure(1,1);
        await peer.evaluate(()=>globalThis.th03LiveDrive(1));
        await wait(async()=>await peer.evaluate(async()=>{
          const {managedAPI}=await import('./managed-native-room.mjs');
          const route=globalThis.__th03PeerTransport?.peers.values().next().value?.pc;
          return managedAPI.health().scene===9&&route?.connectionState==='connected';
        }),'live browser enters battle',32000);
        console.log('TH03_LIVE_BATTLE',JSON.stringify(await peer.evaluate(async round=>{
          const pc=globalThis.__th03PeerTransport.peers.values().next().value.pc,stats=await pc.getStats();
          const pair=stats.get([...stats.values()].find(row=>row.selectedCandidatePairId).selectedCandidatePairId);
          return {round,rttMs:pair.currentRoundTripTime*1000,bytesSent:pair.bytesSent,bytesReceived:pair.bytesReceived};
        },liveRound)));
      })().catch(error=>console.log('TH03_LIVE_RETRY',error.message));
      await battle;
      // The comparison document requests both next rounds together. Retire the
      // old runtime and room before accepting the next player's connection.
      await wait(()=>liveRequested>liveRound,'request next live round',1200000);
      liveRound++;
      liveOptions=null;
      await page.goto(origin+'/?player=1');
      await page.evaluate(()=>addRuntime(1));
      await page.waitForFunction(()=>events.some(event=>event.event==='ready'));
      for(const client of clients.splice(0))client.close();
      room=game+'mp-'+String(1234+liveRound);
      await seatClients();run=(await startRoom()).serial;
    }
  }
  await Promise.all([configure(0,1),configure(1,1)]);
  async function joinSpectator(){
    const client=new WebSocket('ws://127.0.0.1:'+port+'/?'+new URLSearchParams({room,lobby:'retention_client_2',member:'retention_member_2',intent:'join',players:'2',difficulty:'1'}));clients.push(client);
    await send(client,null,m=>m.type==='state');
    await send(client,{type:'spectate'},m=>m.type==='spectator-start');
    await configure(2,1);
  }
  if(selectionReplay){
    await verifyTh03SelectionReplay({frames:frames(),page,joinSpectator,wait,out});
    assert.deepEqual(errors,[]);
    assert.deepEqual(await page.evaluate(()=>events.filter(e=>e.event==='error')),[]);
  }else{
  if(testStart){
    assert.ok(['rtc','relay'].includes(await frames()[1].evaluate(()=>globalThis.th03RouteDuringLoad)),'the route opens before the slower player loads its native core');
    console.log('PASS native core load overlaps the route barrier');
  }
  if(game==='th03')for(let i=0;i<4;i++)for(const actor of [0,1]){
    await frames()[actor].click('#canvas');
    if(process.env.PC98_TOUCH_INPUT==='1'){
      await page.evaluate(()=>{let button=document.getElementById('focus-out');if(!button){button=document.createElement('button');button.id='focus-out';button.textContent='focus';document.body.append(button);}button.focus();});
      for(const type of ['down','up']){await page.evaluate(({actor,type})=>rpc(actor,'direct-touch',{type,id:1,x:.5,y:.5}),{actor,type});await new Promise(r=>setTimeout(r,250));}
    }else for(const down of [true,false]){await pageFor(actor).evaluate(({actor,down})=>rpc(actor,'keyboard',{code:'KeyZ',key:'z',keyCode:90,location:0,down}),{actor,down});await new Promise(r=>setTimeout(r,250));}
  }
  if(game==='th02'||game==='th04')await page.evaluate(()=>Promise.all([0,1].map(n=>rpc(n,'keyboard',{code:'KeyZ',key:'z',keyCode:90,location:0,down:true}))));
  await wait(async()=>{const values=await Promise.all(frames().slice(0,2).map(f=>f.evaluate(playerFrame)));return values.every(v=>v>120);},'native players advancing');
  if(waitingOptions)await verifyTh03RoomOptionsAtStart(frames,waitingOptions);
  if(game!=='th03')assert.deepEqual(await Promise.all(frames().slice(0,2).map(f=>f.evaluate(game=>globalThis[game+'Replay']?.active,game))),[true,false],'only the host keeps the live viewer history');
  if(process.env.PC98_TEST_RTC_RESTART==='1')await verifyPc98IceRestart(game,frames().slice(0,2),playerFrame,wait);
  let spectatorStarted=false;
  async function measureTurn(){
    const route=await Promise.all(frames().slice(0,2).map(frame=>frame.evaluate(async()=>{
      const [peer]=globalThis.__th03PeerTransport.peers.values();
      const stats=await peer.pc.getStats();
      const transport=[...stats.values()].find(row=>row.selectedCandidatePairId);
      const pair=transport&&stats.get(transport.selectedCandidatePairId);
      const local=pair&&stats.get(pair.localCandidateId),remote=pair&&stats.get(pair.remoteCandidateId);
      const endpoint=candidate=>candidate?.address&&candidate.port?`${candidate.address}:${candidate.port}`:null;
      return {path:globalThis.__eaglerNetplayPath,connection:peer.pc.connectionState,local:local?.candidateType,remote:remote?.candidateType,
        localEndpoint:endpoint(local),remoteEndpoint:endpoint(remote),
        relayProtocol:local?.relayProtocol,rttMs:pair?.currentRoundTripTime*1000,bytesSent:pair?.bytesSent,bytesReceived:pair?.bytesReceived};
    })));
    for(const [seat,row] of route.entries()){
      assert.equal(row.path,'rtc',JSON.stringify(row));assert.equal(row.connection,'connected',JSON.stringify(row));
      // Under jitter Chromium can nominate a peer-reflexive candidate on the
      // same TURN allocation. Its local stats retain the TURN relay protocol.
      const other=route[1-seat];
      assert.equal(row.relayProtocol,'udp',JSON.stringify(row));
      const matches=(a,b)=>a===null||b===null||a===b; // Chromium redacts some reflexive addresses.
      assert.ok(row.local==='relay'||row.local==='prflx'&&matches(row.localEndpoint,other.remoteEndpoint),JSON.stringify(row));
      assert.ok(row.remote==='relay'||row.remote==='prflx'&&matches(row.remoteEndpoint,other.localEndpoint)&&other.relayProtocol==='udp',JSON.stringify(row));
    }
    return route;
  }
  // Exercise local input after a network delay has had time to fill the queue.
  if(game==='th03' && (turnLab||process.env.TH03_TEST_INPUT_LATENCY==='1')){
    await wait(async()=>(await Promise.all(frames().slice(0,2).map(f=>f.evaluate(()=>globalThis.th03SyncState?.phase===1)))).every(Boolean),'battle',30000);
    if(!lateJoin){
      await configure(2,1);spectatorStarted=true;
      await wait(async()=>await frames()[2].evaluate(playerFrame)>0,'spectator rendering during latency test',30000);
    }
    if(spectatorMotion){
      assert.ok(spectatorStarted&&peerPoseTest,'spectator motion requires a live viewer and eight-way controls');
      await page.waitForFunction(()=>{
        const s=events.findLast(event=>event.epoch===3&&event.spectatorPlayback)?.spectatorPlayback;
        return s?.following&&!s.seeking&&s.position>470&&s.received-s.position>=45&&s.received-s.position<=100;
      },{timeout:30000});
    }
    const delay=Number((forceRelay?process.env.EAGLER_NETPLAY_RELAY_DELAY_MS:process.env.TH03_TEST_NETWORK_DELAY_MS)??0);
    const jitter=Number((forceRelay?process.env.EAGLER_NETPLAY_RELAY_JITTER_MS:process.env.TH03_TEST_NETWORK_JITTER_MS)??0);
    const rawRtc=!forceRelay&&process.env.TH03_TEST_RTC_JITTER==='1';
    const proofHold=Number(process.env.TH03_TEST_PROOF_HOLD_MS??0);
    assert(!proofHold||rawRtc,'proof delay requires separate RTC lanes');
    if(forceRelay)for(const frame of frames().slice(0,2))assert.equal(await frame.evaluate(()=>globalThis.__eaglerNetplayPath),'relay');
    if(!forceRelay&&!turnLab)for(const [seat,frame] of frames().slice(0,2).entries())await frame.evaluate(({ms,jitter,rawRtc,seat,proofHold})=>{
      const peer=[...globalThis.__th03PeerTransport.peers.values()][0];
      globalThis.th03HeldProofs=0;
      for(const channel of rawRtc?[peer.rtc.fast,peer.rtc.control]:[peer.channel]){
        const send=channel.send.bind(channel);
        let sequence=seat*11,lastDue=0;
        channel.send=message=>{
          const hold=seat===1&&proofHold&&channel===peer.rtc.control&&message.includes('native-rollback-proof')?proofHold:0;
          if(hold)globalThis.th03HeldProofs++;
          const offset=jitter*Math.sin(sequence++*0.37),now=performance.now(),due=now+Math.max(0,ms+offset)+hold;
          lastDue=channel.ordered===false?due:Math.max(lastDue,due);
          setTimeout(()=>{if(channel.readyState==='open')send(message);},lastDue-now);
        };
      }
    },{ms:delay,jitter,rawRtc,seat,proofHold});
    await new Promise(resolve=>setTimeout(resolve,1500));
    if(testShot){
      const player=frames()[0];
      await player.evaluate(async()=>{
        const api=(await import('./managed-native-room.mjs')).managedAPI,prototype=AudioBufferSourceNode.prototype,original=prototype.start;
        globalThis.th03ShotQA=[];
        prototype.start=function(...args){if(!args.length){const {frame,confirmed}=api.health();globalThis.th03ShotQA.push({frame,confirmed,peak:this.buffer.getChannelData(0).some(sample=>Math.abs(sample)>.001)});}return original.apply(this,args);};
        api.unlock();
      });
      await page.evaluate(()=>rpc(0,'keyboard',{code:'KeyZ',key:'z',keyCode:90,location:0,down:true}));
      await player.waitForFunction(()=>globalThis.th03ShotQA.some(event=>event.peak&&event.frame>event.confirmed),{timeout:15000});
      await page.evaluate(()=>rpc(0,'keyboard',{code:'KeyZ',key:'z',keyCode:90,location:0,down:false}));
      const shots=await player.evaluate(()=>globalThis.th03ShotQA);
      assert.equal(new Set(shots.map(shot=>shot.frame)).size,shots.length,'historical replay never repeats speculative shot audio');
      console.log('PASS native local shot heard before confirmation',JSON.stringify(shots));
    }
    const samples=[];
    for(let repeat=0;repeat<5;repeat++)for(let seat=0;seat<2;seat++){
      const sample=await frames()[seat].evaluate(async ({seat,repeat})=>{
        const api=(await import('./managed-native-room.mjs')).managedAPI;
        const before=api.health(), x=before.players.find(player=>player.seat===seat)?.x;
        const key=repeat%2?'ArrowLeft':'ArrowRight', keyCode=repeat%2?37:39;
        const start=performance.now();
        window.__eaglerPC98Input.key({code:key,key,keyCode,down:true});
        return await new Promise(resolve=>{
          function check(){
            const current=api.health(), player=current.players.find(item=>item.seat===seat);
            if((player && player.x!==x) || performance.now()-start>2000){
              window.__eaglerPC98Input.key({code:key,key,keyCode,down:false});
              resolve({seat,ms:performance.now()-start,frames:current.gameFrame-before.gameFrame,moved:!!player && player.x!==x});
            }else requestAnimationFrame(check);
          }
          requestAnimationFrame(check);
        });
      },{seat,repeat});
      samples.push(sample);
      await new Promise(resolve=>setTimeout(resolve,150));
    }
    if(spectatorMotion)await frames()[2].evaluate(async()=>{
      const {managedAPI}=await import('./managed-native-room.mjs'),canvas=document.querySelector('#canvas');
      const context=canvas.getContext('2d'),paint=context.putImageData.bind(context);
      const metrics=globalThis.th03SpectatorMotion={skipped:0,backward:0,frames:0,maxGap:0,maxStep:[0,0]};
      let previous;
      context.putImageData=(...args)=>{
        paint(...args);
        if(metrics.done)return;
        const {scene,paused,gameFrame,players}=managedAPI.health();
        if(scene!==9||paused||players.length!==2){previous=undefined;return;}
        if(previous?.frame===gameFrame)return;
        const now=performance.now();
        if(previous){
          const delta=gameFrame-previous.frame;
          if(delta<0)metrics.backward++;
          else metrics.skipped+=delta-1;
          metrics.maxGap=Math.max(metrics.maxGap,now-previous.at);
          for(const player of players){
            const prior=previous.players[player.seat];
            metrics.maxStep[player.seat]=Math.max(metrics.maxStep[player.seat],Math.hypot(player.x-prior.x,player.y-prior.y));
          }
        }
        previous={frame:gameFrame,players,at:now};metrics.frames++;
      };
    });
    const start=await Promise.all(frames().slice(0,2).map((frame,seat)=>frame.evaluate(async({seat,peerPoseTest})=>{
      const api=(await import('./managed-native-room.mjs')).managedAPI,health=api.health();
      if(globalThis.th03NativeProfile)for(const values of Object.values(globalThis.th03NativeProfile))values.length=0;
      const now=performance.now();
      const stats=globalThis.th03FrameTiming={last:now,lastProgress:now,lastDraw:now,lastPresentedAt:now,presented:health.presentedFrame,skipped:0,backward:0,frame:health.gameFrame,draw:health.frames,gaps:[],canvasGaps:[],presentGaps:[],progressGaps:[],chargeGaps:[],releaseAt:-Infinity,running:true,peakUnconfirmed:0,atPredictionLimit:0,battleSamples:0,missedDrawOpportunities:0,stalls:[]};
      stats.tick=api.pacing?.()?.paintTicks;stats.misses={};stats.confirmationStalls={};stats.gapTrace=[];stats.longFrameGaps=[];
      let direction=false,charge=true;
      window.__eaglerPC98Input.key({code:'ShiftLeft',key:'Shift',keyCode:16,down:true});
      if(peerPoseTest){
        const keys=['ArrowLeft','ArrowUp','ArrowRight','ArrowDown'];
        const directions=[[1],[1,2],[2],[2,3],[3],[3,0],[0],[0,1]];
        const framesPerHeading=6,framesPerLap=framesPerHeading*directions.length;
        let turn=-1;
        stats.anchors=[];stats.circles=[];stats.framesPerLap=framesPerLap;
        stats.circle=frame=>{
          const elapsed=frame-health.gameFrame,next=Math.max(0,Math.floor(elapsed/framesPerHeading));
          if(next<=turn)return;
          turn=next;
          const lap=Math.floor(elapsed/framesPerLap),side=turn%directions.length;
          const clockwise=(Math.floor(lap/4)+seat)%2===0;
          const held=directions[clockwise?side:directions.length-1-side];
          keys.forEach((code,i)=>window.__eaglerPC98Input.key({code,key:code,keyCode:37+i,down:held.includes(i)}));
        };
        stats.circle(health.gameFrame);
      }else stats.controls=setInterval(()=>{direction=!direction;for(const [code,keyCode,down] of [['ArrowLeft',37,direction],['ArrowRight',39,!direction]])window.__eaglerPC98Input.key({code,key:code,keyCode,down});},400);
      stats.charge=setInterval(()=>{charge=!charge;if(!charge)stats.releaseAt=performance.now();window.__eaglerPC98Input.key({code:'ShiftLeft',key:'Shift',keyCode:16,down:charge});},2400);
      function measure(now){
        if(!stats.running)return;
        const refreshGap=now-stats.last;
        stats.gaps.push(refreshGap);stats.last=now;
        const state=api.health(),frame=state.gameFrame,unconfirmed=frame-state.confirmed;
        const pacing=api.pacing?.(),presented=state.presentedFrame>stats.presented;
        if(pacing){
          const reason=pacing.paintTicks===stats.tick?'not-due':pacing.paintStall??(presented?'presented':'draw-pending');
          stats.tick=pacing.paintTicks;
          if(!presented&&state.scene===9&&!state.paused){
            stats.misses[reason]=(stats.misses[reason]??0)+1;
            if(pacing.confirmationStall)stats.confirmationStalls[pacing.confirmationStall]=(stats.confirmationStalls[pacing.confirmationStall]??0)+1;
          }
          stats.gapTrace.push({reason,refreshMs:Math.round(refreshGap*10)/10,unconfirmed,recoveryFrames:pacing.recoveryFrames});
          if(presented){
            const gap=now-stats.lastPresentedAt;
            if(gap>40)stats.longFrameGaps.push({frame:stats.presented,gap:Math.round(gap*10)/10,refreshes:stats.gapTrace});
            stats.gapTrace=[];
          }
        }
        if(state.scene===9&&!state.paused)stats.battleSamples++;
        stats.peakUnconfirmed=Math.max(stats.peakUnconfirmed,unconfirmed);
        if(unconfirmed>=(state.predictionLimit||12))stats.atPredictionLimit++;
        if(state.frames!==stats.draw){
          stats.canvasGaps.push(now-stats.lastDraw);stats.lastDraw=now;stats.draw=state.frames;
          if(peerPoseTest)stats.anchors.push([state.rollbacks,globalThis.th03PeerAnchor]);
        }else stats.missedDrawOpportunities++;
        if(state.presentedFrame!==stats.presented){
          const delta=state.presentedFrame-stats.presented;
          if(delta>0){stats.presentGaps.push(now-stats.lastPresentedAt);stats.skipped+=delta-1;}
          else stats.backward++;
          stats.lastPresentedAt=now;stats.presented=state.presentedFrame;
          if(stats.circle&&delta>0){
            const player=state.players.find(player=>player.seat===seat);
            if(player)stats.circles.push([state.presentedFrame-health.gameFrame,player.x,player.y]);
            stats.circle(state.presentedFrame);
          }
        }
        // Replaying a tick below the previous high-water mark does not move
        // the live game forward, even though the native frame counter changes.
        if(frame>stats.frame){
          const gap=now-stats.lastProgress,nearRelease=now>=stats.releaseAt&&stats.lastProgress<stats.releaseAt+500;
          stats.progressGaps.push(gap);
          if(nearRelease)stats.chargeGaps.push(gap);
          if(gap>=100)stats.stalls.push({gap,frame:stats.frame,confirmed:state.confirmed,nearRelease,scene:state.scene});
          stats.lastProgress=now;stats.frame=frame;
        }
        requestAnimationFrame(measure);
      }
      requestAnimationFrame(measure);
      return {frame:health.gameFrame,draw:health.frames,rollbacks:health.rollbacks,at:performance.now()};
    },{seat,peerPoseTest})));
    const sampleMs=Number(process.env.TH03_TEST_SAMPLE_MS??8000);
    assert(Number.isSafeInteger(sampleMs)&&sampleMs>=1000&&sampleMs<=120000,'invalid TH03 sampling duration');
    if(turnLab){
      const readings=[],until=performance.now()+sampleMs;
      do {readings.push(await measureTurn());await new Promise(resolve=>setTimeout(resolve,500));}while(performance.now()<until);
      const stats=[0,1].map(seat=>{
        const rows=readings.map(reading=>reading[seat]),first=rows[0],last=rows.at(-1);
        const times=rows.map(row=>row.rttMs).filter(Number.isFinite).sort((a,b)=>a-b);
        return {seat,protocol:first.relayProtocol,localKinds:[...new Set(rows.map(row=>row.local))],remoteKinds:[...new Set(rows.map(row=>row.remote))],min:times[0],median:times[Math.floor(times.length/2)],max:times.at(-1),
          bytesSent:last.bytesSent-first.bytesSent,bytesReceived:last.bytesReceived-first.bytesReceived};
      });
      console.log('TH03_TURN_RTT',JSON.stringify({targetRttMs:turnLab.targetRttMs,rttToleranceMs:turnLab.rttToleranceMs,stats}));
      for(const row of stats){
        assert(row.bytesSent>0&&row.bytesReceived>0,'selected TURN pair must carry traffic in both directions');
        assert(Math.abs(row.median-turnLab.targetRttMs)<=turnLab.rttToleranceMs,'measured TURN RTT outside the target band');
      }
    }else await new Promise(resolve=>setTimeout(resolve,sampleMs));
    if(spectatorMotion){
      const motion=await frames()[2].evaluate(()=>{const stats=globalThis.th03SpectatorMotion;stats.done=true;return stats;});
      console.log('TH03_SPECTATOR_MOTION',JSON.stringify(motion));
      assert.ok(motion.frames>=sampleMs/30,'spectator renders continuously during live battle');
      assert.equal(motion.backward,0,'spectator must not draw historical corrections');
      assert.equal(motion.skipped,0,'spectator must paint each confirmed battle frame');
      assert.ok(motion.maxStep.every(step=>step<=8),'spectator planes must not jump across multiple frames');
    }
    const rates=await Promise.all(frames().slice(0,2).map((frame,index)=>frame.evaluate(async before=>{
      const health=(await import('./managed-native-room.mjs')).managedAPI.health();
      const seconds=(performance.now()-before.at)/1000;
      const stats=globalThis.th03FrameTiming;stats.running=false;clearInterval(stats.controls);clearInterval(stats.charge);
      for(const [code,key,keyCode] of [['ArrowLeft','ArrowLeft',37],['ArrowUp','ArrowUp',38],['ArrowRight','ArrowRight',39],['ArrowDown','ArrowDown',40],['ShiftLeft','Shift',16]])window.__eaglerPC98Input.key({code,key,keyCode,down:false});
      const summary=values=>{values.sort((a,b)=>a-b);return {count:values.length,p95:values[Math.floor(values.length*.95)]??0,p99:values[Math.floor(values.length*.99)]??0,max:values.at(-1)??0,over50:values.filter(value=>value>50.5).length,atLeast100:values.filter(value=>value>=100).length,atLeast250:values.filter(value=>value>=250).length};};
      const native=globalThis.th03NativeProfile&&Object.fromEntries(Object.entries(globalThis.th03NativeProfile).map(([name,values])=>[name,{calls:values.length,totalMs:values.reduce((sum,value)=>sum+value,0),...summary(values)}]));
      let opponentPose;
      if(stats.anchors){
        const distances=[], correctionDistances=[];
        let motion, reversals=0;
        for(let i=1;i<stats.anchors.length;i++){
          const [priorRollbacks,prior]=stats.anchors[i-1],[rollbacks,pose]=stats.anchors[i];
          if(!(prior>=0&&pose>=0)){motion=undefined;continue;}
          const dx=(pose&2047)-(prior&2047),dy=2*((pose>>11)-(prior>>11));
          const distance=Math.hypot(dx,dy);
          if(distance>=2){
            if(motion&&dx*motion[0]+dy*motion[1]<0)reversals++;
            motion=[dx,dy];
          }
          distances.push(distance);
          if(rollbacks!==priorRollbacks)correctionDistances.push(distance);
        }
        let clockwise=0,counterclockwise=0;
        const lapSize=stats.framesPerLap,lastLap=Math.floor((stats.circles.at(-1)?.[0]??0)/lapSize);
        for(let lap=0;lap<lastLap;lap++){
          const path=stats.circles.filter(([frame])=>frame>=lapSize*lap&&frame<=lapSize*(lap+1));
          if(path.length<lapSize-3)continue;
          const area=path.reduce((sum,[,x,y],i)=>{
            const [,nx,ny]=path[(i+1)%path.length];
            return sum+x*ny-y*nx;
          },0)/2;
          if(area>250)clockwise++;
          if(area< -250)counterclockwise++;
        }
        opponentPose={paintedSamples:distances.length,maxStepPx:Math.max(0,...distances),
          stepsOverEightPx:distances.filter(px=>px>8).length,correctionSamples:correctionDistances.length,
          maxCorrectionStepPx:Math.max(0,...correctionDistances),reversals,clockwise,counterclockwise};
      }
      return {seconds,simulationFps:(stats.frame-before.frame)/seconds,drawFps:(health.frames-before.draw)/seconds,
        uniquePresentedFps:stats.presentGaps.length/seconds,rollbacks:health.rollbacks-before.rollbacks,
        browserRefreshGapsMs:summary(stats.gaps),canvasGapsMs:summary(stats.canvasGaps),presentedFrameGapsMs:summary(stats.presentGaps),skippedPresentedFrames:stats.skipped,backwardPresentedFrames:stats.backward,gameProgressGapsMs:summary(stats.progressGaps),chargeReleaseGapsMs:summary(stats.chargeGaps),
        tailWithoutProgressMs:performance.now()-stats.lastProgress,tailWithoutDrawMs:performance.now()-stats.lastDraw,
        battleSamples:stats.battleSamples,missedDrawOpportunities:stats.missedDrawOpportunities,peakUnconfirmed:stats.peakUnconfirmed,atPredictionLimit:stats.atPredictionLimit,
        worstGameStalls:stats.stalls.sort((a,b)=>b.gap-a.gap).slice(0,5),missedPresentationReasons:stats.misses,
        confirmationStalls:stats.confirmationStalls,transport:(await import('./managed-native-room.mjs')).managedAPI.pacing?.()?.transport,
        longFrameGapCount:stats.longFrameGaps.length,worstPresentationGaps:stats.longFrameGaps.sort((a,b)=>b.gap-a.gap).slice(0,5),
        native,opponentPose};
    },start[index])));
    const heldProofs=proofHold?await frames()[1].evaluate(()=>globalThis.th03HeldProofs):0;
    if(proofHold)assert(heldProofs>0,'at least one reliable proof was delayed');
    if(turnLab)console.log('TH03_TURN_PACING',JSON.stringify({targetRttMs:turnLab.targetRttMs,sampleMs,rates}));
    else console.log('TH03_INPUT_LATENCY',JSON.stringify({oneWayDelayMs:delay,jitterMs:jitter,rawRtc,forceRelay,proofHoldMs:proofHold,heldProofs,sampleMs,samples,rates}));
    if(twoPages){
      assert.deepEqual(errors,[]);
      const runtimeErrors=(await Promise.all(pages.map(client=>client.evaluate(()=>events.filter(e=>e.event==='error'))))).flat();
      assert.deepEqual(runtimeErrors,[]);
      for(const rate of rates){
        assert(rate.opponentPose.clockwise>=2&&rate.opponentPose.counterclockwise>=2,'both directions must be exercised');
        assert.equal(rate.skippedPresentedFrames,0);assert.equal(rate.backwardPresentedFrames,0);
      }
      const screenshots=process.env.TH03_TEST_TWO_PAGES_ARTIFACTS;
      if(screenshots){
        const directory=resolve(screenshots);await mkdir(directory,{recursive:true});
        for(const [actor,client] of pages.entries())await client.screenshot({path:resolve(directory,`player-${actor+1}.png`)});
      }
      console.log('PASS TH03 measured TURN with two separate player pages');
      break scenario;
    }
    if(peerPoseTest==='buffered')for(const rate of rates){
      assert.ok(rate.opponentPose.clockwise>=2&&rate.opponentPose.counterclockwise>=2,'both directions must trace multiple complete circles');
      assert.ok(rate.opponentPose.paintedSamples>=100&&rate.opponentPose.correctionSamples>=8,'test must show the opponent across repeated rollbacks');
      assert.equal(rate.opponentPose.stepsOverEightPx,0,'confirmed motion must not jump across the canvas');
    }
    if(process.env.TH03_TEST_PRESENTATION==='1')for(const rate of rates){
      assert.equal(rate.skippedPresentedFrames,0,'live battle must present each forward frame');
      assert.equal(rate.backwardPresentedFrames,0,'rollbacks must not display historical frames');
      assert.ok(rate.simulationFps>=56,'live battle must keep the native cadence');
      assert.equal(rate.canvasGapsMs.over50,0,'live canvas must not freeze for three refreshes');
    }
    assert(samples.every(sample=>sample.moved),'local input did not move the player');
    // Under stress, a single browser refresh can observe multiple catch-up
    // ticks. Keep the existing frame-delta check for latency regressions, and
    // allow the stress run to continue through pause and spectator checks.
    if(process.env.TH03_TEST_TIMING_OBSERVE!=='1')assert(samples.every(sample=>sample.frames<=3),'local input was queued for more than three game frames');
    const pressEscape=async()=>{
      for(const down of [true,false]){
        await page.evaluate(down=>rpc(0,'keyboard',{code:'Escape',key:'Escape',keyCode:27,location:0,down}),down);
        await new Promise(resolve=>setTimeout(resolve,250));
      }
    };
    const paused=expected=>async()=> (await Promise.all(frames().slice(0,2).map(frame=>frame.evaluate(()=>globalThis.th03SyncState?.pauseSeat)))).every(seat=>seat===expected);
    await pressEscape();await wait(paused(0),'both players enter pause',15000);
    await pressEscape();await wait(paused(null),'both players resume',15000);
  }
  if(process.env.PC98_TEST_ENDING==='1'){
    await page.evaluate(()=>{let down=false;window.qaEndingKeys=setInterval(()=>{down=!down;void rpc(0,'keyboard',{code:'KeyZ',key:'z',keyCode:90,location:0,down});},250);});
    await wait(()=>page.evaluate(()=>[1,2].every(epoch=>events.some(e=>e.epoch===epoch&&e.event==='qa-ending-open'))),'both players load native ending',120000);
    await wait(async()=>{const values=await Promise.all(frames().slice(0,2).map(f=>f.evaluate(playerFrame)));return values.every(v=>v>=3800);},'ending progresses',120000);
    await page.evaluate(()=>clearInterval(window.qaEndingKeys));
    const captures=[];for(let n=0;n<2;n++)captures.push(await (await frames()[n].$('canvas')).screenshot({path:resolve(out,`ending-player-${n}.png`)}));
    assert(captures.every(b=>b.length>3000),'both players should render the ending');
    assert.deepEqual(await page.evaluate(()=>events.filter(e=>e.event==='error')),[]);
    await wait(async()=>{const music=await Promise.all(frames().slice(0,2).map(f=>f.evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().music)));return music.every(m=>m.track==='end1-m86');},'both players hear the native ending track',30000);
    console.log('TH02 ending music',JSON.stringify(await Promise.all(frames().slice(0,2).map(f=>f.evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().music)))));
    console.log('PASS TH02 multiplayer ending render');
  } else {
  if(process.env.PC98_TEST_LATE_FRAME==='1'){
    await page.evaluate(()=>{globalThis.testStall=setInterval(()=>{const until=performance.now()+100;while(performance.now()<until){}},400);});
    await new Promise(resolve=>setTimeout(resolve,5000));await page.evaluate(()=>clearInterval(globalThis.testStall));
    for(const f of frames().slice(0,2)){
      const metrics=await f.evaluate(()=>globalThis.testManagedRuntime?.renderInfo()?.pageRpc??globalThis.testManagedRuntime?.performanceInfo?.()?.page);
      assert(metrics&&metrics.lateDisplayed>0,'late newest frames must still reach the canvas');
      assert.equal(metrics.expired,0,'latest frames must not be discarded merely because the UI stalled');
    }
  }
  if(process.env.PC98_TEST_CHALLENGE==='1'){
    await (await frames()[0].$('canvas')).screenshot({path:resolve(out,'challenge-native-hud.png')});
    for(const f of frames().slice(0,2)){
      const challenge=await f.evaluate(async()=>{const {managedAPI}=await import('./managed-native-room.mjs');return managedAPI.health().challenge;});
      assert.deepEqual(challenge,[0,0],'challenge starts each player at zero');
    }
    if(process.env.PC98_TEST_CHALLENGE_EVENTS==='1'){
      const expected=[{frame:240,value:[-1,0]},{frame:420,value:[-2,0]},{frame:650,value:[-1,0]},{frame:850,value:[-2,-1]}];
      for(const checkpoint of expected){
        await wait(async()=>await frames()[0].evaluate(playerFrame)>=checkpoint.frame,'challenge event '+checkpoint.frame,90000);
        for(const f of frames().slice(0,2)){const value=await f.evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().challenge);assert.deepEqual(value,checkpoint.value,`challenge native event at ${checkpoint.frame}`);}
      }
      await (await frames()[0].$('canvas')).screenshot({path:resolve(out,'challenge-native-events.png')});
    }

  }

  if(game==='th03'&&process.env.PC98_TOUCH_INPUT==='1'){
    await wait(async()=>(await Promise.all(frames().slice(0,2).map(f=>f.evaluate(()=>globalThis.th03SyncState?.phase===1)))).every(Boolean),'touch selection enters gameplay',30000);
    const position=()=>frames()[1].evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().players.find(p=>p.seat===1)?.x);
    const before=await position();assert.equal(typeof before,'number');
    await page.evaluate(()=>rpc(1,'direct-touch',{type:'down',id:42,x:.4,y:.5}));
    for(let i=1;i<=8;i++){await page.evaluate(i=>rpc(1,'direct-touch',{type:'move',id:42,x:.4+i*.015,y:.5}),i);await new Promise(r=>setTimeout(r,100));}
    await page.evaluate(()=>rpc(1,'direct-touch',{type:'up',id:42,x:.52,y:.5}));await new Promise(r=>setTimeout(r,500));
    assert.notEqual(await position(),before,'P2 drag moves the actual player');
    await page.evaluate(()=>rpc(1,'keyboard',{code:'Space',key:' ',keyCode:32,location:0,down:true}));
    await wait(async()=>frames()[1].evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().players.some(p=>p.seat===1&&p.focused)),'native focus activated',20000);
    const marker=await frames()[1].evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().players.find(p=>p.seat===1));
    await (await frames()[1].$('#canvas')).screenshot({path:resolve(out,'native-marker.png')});
    console.log('Native marker position',JSON.stringify(marker));
    const beforeFocus=await frames()[1].evaluate(playerFrame);
    await wait(async()=>(await frames()[1].evaluate(playerFrame))>=beforeFocus+300,'native marker keeps match synchronized',20000);
    await page.evaluate(()=>rpc(1,'keyboard',{code:'Space',key:' ',keyCode:32,location:0,down:false}));
  }
  if(game==='th01'){
    for(let press=0;press<6&&!await frames()[0].evaluate(()=>th01Net.session.sawGameplay);press++){
      for(const down of [true,false]){
        await page.evaluate(down=>rpc(0,'keyboard',{code:'Enter',key:'Enter',keyCode:13,location:0,down}),down);
        await new Promise(r=>setTimeout(r,250));
      }
    }
    await wait(async()=>await frames()[0].evaluate(()=>th01Net.session.sawGameplay),'TH01 host enters gameplay',10000);
  }
  if(game==='th02'||game==='th04')await page.evaluate(game=>Promise.all((game==='th02'?[1]:[0,1]).map(n=>rpc(n,'keyboard',{code:'KeyZ',key:'z',keyCode:90,location:0,down:false}))),game);
  if((game==='th02'||game==='th04')&&process.env.PC98_NATIVE_MARKER==='1'){
    await page.evaluate(()=>rpc(1,'keyboard',{code:'ShiftLeft',key:'Shift',keyCode:16,location:1,down:true}));
    const start=await frames()[1].evaluate(playerFrame);
    await wait(async()=>await frames()[1].evaluate(playerFrame)>=start+300,'native marker keeps cooperative match synchronized',30000);
    await (await frames()[1].frameElement()).screenshot({path:resolve(out,'native-marker.png')});
    await page.evaluate(()=>rpc(1,'keyboard',{code:'ShiftLeft',key:'Shift',keyCode:16,location:1,down:false}));
  }
  async function measure(label){const start=await Promise.all(frames().slice(0,2).map(f=>f.evaluate(playerFrame))),at=performance.now();await new Promise(r=>setTimeout(r,5000));const end=await Promise.all(frames().slice(0,2).map(f=>f.evaluate(playerFrame)));const seconds=(performance.now()-at)/1000;console.log('QA player rate',label,end.map((value,i)=>((value-start[i])/seconds).toFixed(1)));}
  if(process.env.PC98_SPECTATOR_PERF==='1')await measure('before spectator');
  if(process.env.PC98_TEST_LATE_STAGE==='1'){await wait(async()=>await frames()[0].evaluate(game=>globalThis[game+'Replay']?.publishedSegment>0,game),'published stage checkpoint',120000);await new Promise(resolve=>setTimeout(resolve,10000));}
  if(process.env.PC98_TEST_INPUT_ONLY_LATE==='1'){
    await wait(async()=>await frames()[0].evaluate(playerFrame)>=1800,'late input-only spectator join',120000);
    const points=await frames()[0].evaluate(game=>globalThis[game+'Replay']?.snapshot()?.points??[],game);
    assert.equal(points.length,0,'players must not create a replay simulation to build checkpoints');
  }
  const spectatorJoinAt=performance.now();
  if(lateJoin)await joinSpectator();
  else if(!spectatorStarted)await configure(2,1);
  await page.waitForFunction(()=>events.some(e=>e.epoch===3&&['first-frame','error'].includes(e.event)),{timeout:120000});const viewerError=await page.evaluate(()=>events.find(e=>e.epoch===3&&e.event==='error'));if(viewerError)throw Error(JSON.stringify(viewerError));
  await page.waitForFunction(()=>{const s=events.findLast(e=>e.epoch===3&&e.spectatorPlayback)?.spectatorPlayback;return s&&!s.seeking;},{timeout:90000});
  if(game==='th03'){
    await wait(async()=>(await Promise.all(frames().map(f=>f.evaluate(playerFrame)))).every(v=>v>420),'TH03 players and spectator enter battle');
    const nativeRules=await Promise.all(frames().map(f=>f.evaluate(async()=>{const api=(await import('./managed-native-room.mjs')).managedAPI;return api.health().roomRules;})));
    assert.deepEqual(nativeRules,[{difficulty:3,seed:1234},{difficulty:3,seed:1234},{difficulty:3,seed:1234}],'players and spectator receive the same room rules');
  }
  if(process.env.PC98_TEST_INPUT_ONLY_LATE==='1'){
    await page.waitForFunction(()=>{const s=events.findLast(e=>e.epoch===3&&e.spectatorPlayback)?.spectatorPlayback;return s&&s.received>1800&&s.received-s.position<180;},{timeout:120000});
    console.log('QA spectator catch-up ms',Math.round(performance.now()-spectatorJoinAt),JSON.stringify(await page.evaluate(()=>{const s=events.findLast(e=>e.epoch===3&&e.spectatorPlayback).spectatorPlayback;return {received:s.received,position:s.position};})));
  }
  if(process.env.PC98_TEST_LATE_STAGE==='1')assert((await page.evaluate(()=>events.findLast(e=>e.epoch===3&&e.spectatorPlayback)?.spectatorPlayback?.min))>0,'late spectator should start from a stage checkpoint');
  if(game==='th02')await page.evaluate(()=>rpc(0,'keyboard',{code:'KeyZ',key:'z',keyCode:90,location:0,down:true}));
  if((game==='th02'||game==='th04')&&process.env.PC98_NATIVE_MARKER==='1')
    await page.evaluate(()=>rpc(1,'keyboard',{code:'ShiftLeft',key:'Shift',keyCode:16,location:1,down:true}));
  if(game==='th03'){await frames()[2].waitForFunction(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().showHitboxes,{timeout:30000});assert.equal(await frames()[2].evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health().showHitboxes),true,'spectator follows the host rule even when its local option is false');}
  assert(await frames()[2].evaluate(game=>{const peer=globalThis['__'+game+'PeerTransport'];return peer?.relay?.readyState===WebSocket.OPEN&&peer.peers instanceof Map;},game),'launcher can observe the live spectator relay');
  await frames()[2].waitForFunction(selector=>{const c=document.querySelector(selector);if(!c)return false;const context=c.getContext('2d'),pixels=context.getImageData(0,0,c.width,c.height).data;for(let i=0;i<pixels.length;i+=4)if(pixels[i]||pixels[i+1]||pixels[i+2])return true;return false;},{timeout:90000},spectatorCanvas);
  if(process.env.PC98_SPECTATOR_PERF==='1'){
    await page.waitForFunction(()=>{const s=events.findLast(e=>e.epoch===3&&e.spectatorPlayback)?.spectatorPlayback;return s&&s.received-s.position<120;},{timeout:120000});
    await frames()[2].evaluate(selector=>{const c=document.querySelector(selector),ctx=c.getContext('2d'),draw=ctx.drawImage.bind(ctx);globalThis.__spectatorDraws=0;ctx.drawImage=(...args)=>{globalThis.__spectatorDraws++;return draw(...args);};},spectatorCanvas);
    const start=await frames()[2].evaluate(()=>globalThis.__spectatorDraws),position=await page.evaluate(()=>events.findLast(e=>e.epoch===3&&e.spectatorPlayback)?.spectatorPlayback?.position),at=performance.now();
    await measure('spectator active');const elapsed=(performance.now()-at)/1000,draws=await frames()[2].evaluate(()=>globalThis.__spectatorDraws),state=await page.evaluate(()=>events.findLast(e=>e.epoch===3&&e.spectatorPlayback)?.spectatorPlayback);
    console.log('QA spectator rate',JSON.stringify({drawFps:(draws-start)/elapsed,simulationFps:(state.position-position)/elapsed,elapsed,state}));
  }
  assert(await frames()[2].evaluate(selector=>{const c=document.querySelector(selector),r=c.getBoundingClientRect();return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===c;},spectatorCanvas),'spectator canvas is visible above the room');
  if(pauseLocales){
    const pressEscape=async()=>{
      await page.evaluate(()=>rpc(0,'keyboard',{code:'Escape',key:'Escape',keyCode:27,location:0,down:true}));
      await new Promise(resolve=>setTimeout(resolve,200));
      await page.evaluate(()=>rpc(0,'keyboard',{code:'Escape',key:'Escape',keyCode:27,location:0,down:false}));
    };
    await wait(async()=>(await Promise.all(frames().slice(0,2).map(f=>f.evaluate(()=>globalThis.th03SyncState?.phase===1)))).every(Boolean),'TH03 battle before localized pause');
    await pressEscape();
    const readPause=frame=>frame.evaluate(async()=>{
      const surface=document.querySelector('#versus-pause-surface');if(surface.hidden)return null;
      const sx=surface.width/640,sy=surface.height/400;
      const ctx=surface.getContext('2d'),image=ctx.getImageData(Math.ceil(17*sx),Math.ceil(101*sy),Math.floor(286*sx),Math.floor(38*sy));
      const pixels=image.data;
      // The selection fills the complete bottom edge white, with black letters above.
      if(!pixels.slice(-image.width*4).every(byte=>byte===255)||!pixels.some((byte,i)=>i%4===0&&byte===0))return null;
      const digest=await crypto.subtle.digest('SHA-256',pixels);
      return Array.from(new Uint8Array(digest)).join(',');
    });
    let menus;
    await wait(async()=>{menus=await Promise.all(frames().map(readPause));return menus.every(Boolean);},'English, Simplified Chinese, and Traditional Chinese paused surfaces');
    assert.equal(new Set(menus).size,3,'each client presents its own language for the same pause');
    await pressEscape();
    await wait(async()=>(await Promise.all(frames().map(readPause))).every(value=>value===null),'both players and spectator resume');
    console.log('PASS independently localized multiplayer and spectator pause menus');
  }
  if(game==='th01'){
    const read=()=>frames()[2].evaluate(selector=>{const c=document.querySelector(selector),p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let hash=2166136261;for(let i=0;i<p.length;i+=4)hash=Math.imul(hash^p[i]^p[i+1]<<8^p[i+2]<<16,16777619);return hash>>>0;},spectatorCanvas);
    const before=await read(),state=await page.evaluate(()=>events.findLast(e=>e.epoch===3&&e.spectatorPlayback)?.spectatorPlayback);
    await page.evaluate(()=>rpc(0,'keyboard',{code:'ArrowRight',key:'ArrowRight',keyCode:39,location:0,down:true}));
    await wait(async()=>await read()!==before,'TH01 spectator picture changes during play',15000);
    await page.evaluate(()=>rpc(0,'keyboard',{code:'ArrowRight',key:'ArrowRight',keyCode:39,location:0,down:false}));
    await wait(()=>page.evaluate(position=>events.findLast(e=>e.epoch===3&&e.spectatorPlayback)?.spectatorPlayback.position>position,state.position),'TH01 spectator advances during play',10000);
  }
  await page.waitForFunction(()=>events.some(e=>e.epoch===3&&e.spectatorPlayback?.position>30),{timeout:120000});
  const control=async(action,frame)=>page.evaluate(async({action,frame})=>{const run=events.findLast(e=>e.epoch===3&&e.spectatorPlayback)?.spectatorPlayback.run;await rpc(2,'spectator-playback',{run,action,...frame===undefined?{}:{frame}});},{action,frame});
  await control('pause');await page.waitForFunction(()=>{const s=events.findLast(e=>e.epoch===3&&e.spectatorPlayback)?.spectatorPlayback;return s?.paused&&!s.seeking;},{timeout:30000});
  const playerBefore=await Promise.all(frames().slice(0,2).map(f=>f.evaluate(playerFrame)));
  const pausedAt=await page.evaluate(()=>events.findLast(e=>e.epoch===3&&e.spectatorPlayback).spectatorPlayback.position);
  await wait(async()=>{const now=await Promise.all(frames().slice(0,2).map(f=>f.evaluate(playerFrame)));return now.every((value,i)=>value>=playerBefore[i]+90);},'players advance while spectator is paused',30000);
  assert.equal(await page.evaluate(()=>events.findLast(e=>e.epoch===3&&e.spectatorPlayback).spectatorPlayback.position),pausedAt,'spectator remains paused while players continue');
  const target=await page.evaluate(()=>Math.floor(events.findLast(e=>e.epoch===3&&e.spectatorPlayback).spectatorPlayback.position/2));
  await control('seek',target);await page.waitForFunction(target=>{const s=events.findLast(e=>e.epoch===3&&e.spectatorPlayback)?.spectatorPlayback;return s?.paused&&!s.seeking&&s.position===target;},{timeout:90000},target);
  await control('live');await page.waitForFunction(()=>{const s=events.findLast(e=>e.epoch===3&&e.spectatorPlayback)?.spectatorPlayback;return s?.following&&!s.paused&&!s.seeking;},{timeout:90000});
  if(process.env.PC98_TEST_INPUT_ONLY_LATE==='1')await page.waitForFunction(()=>{const s=events.findLast(e=>e.epoch===3&&e.spectatorPlayback)?.spectatorPlayback;return s&&s.received-s.position<180;},{timeout:120000});
  if(testSpectatorAudio){
    const spectator=frames()[2];
    await spectator.evaluate(()=>{
      const original=AudioBufferSourceNode.prototype.start;
      globalThis.th03SpectatorEffects=0;
      AudioBufferSourceNode.prototype.start=function(...args){
        if(this.buffer?.getChannelData(0).some(sample=>Math.abs(sample)>.001))globalThis.th03SpectatorEffects++;
        return original.apply(this,args);
      };
    });
    await page.evaluate(()=>rpc(0,'keyboard',{code:'KeyZ',key:'z',keyCode:90,location:0,down:true}));
    await spectator.waitForFunction(async()=>{const {audio}=(await import('./managed-native-room.mjs')).managedAPI.health();return audio.musicPlaying&&globalThis.th03SpectatorEffects>0;},{timeout:30000});
    await page.evaluate(()=>rpc(0,'keyboard',{code:'KeyZ',key:'z',keyCode:90,location:0,down:false}));
    console.log('PASS original music and effects return after spectator catches up');
  }
  if((game==='th02'||game==='th04')&&process.env.PC98_NATIVE_MARKER==='1'){
    const start=await frames()[1].evaluate(playerFrame);
    await wait(async()=>await frames()[1].evaluate(playerFrame)>=start+300,'marker stays synchronized while spectating',30000);
    await page.evaluate(()=>rpc(1,'keyboard',{code:'ShiftLeft',key:'Shift',keyCode:16,location:1,down:false}));
  }
  if((game==='th02'||game==='th04')&&process.env.PC98_TEST_LATE_STAGE!=='1'&&process.env.PC98_TEST_INPUT_ONLY_LATE!=='1'){
    await page.click('#p0');await page.evaluate(()=>rpc(0,'keyboard',{code:'KeyZ',key:'z',keyCode:90,location:0,down:true}));
    await page.waitForFunction(()=>events.some(e=>e.epoch===3&&e.event==='audio-health'&&e.effects>0&&e.effectsPeak>0.001),{timeout:20000});
    await page.evaluate(()=>rpc(0,'keyboard',{code:'KeyZ',key:'z',keyCode:90,location:0,down:false}));
  }
  if(game==='th03'&&process.env.TH03_TEST_ROOM_REPLAY==='1'){
    const press=async(code,key,keyCode)=>{
      for(const down of [true,false]){
        await page.evaluate(fields=>rpc(0,'keyboard',fields),{code,key,keyCode,down,location:0});
        await new Promise(resolve=>setTimeout(resolve,200));
      }
    };
    await press('Escape','Escape',27);
    await wait(async()=>await frames()[0].evaluate(()=>globalThis.th03SyncState?.pauseSeat===0),'host pauses the match',10000);
    await press('ArrowDown','ArrowDown',40);await press('ArrowDown','ArrowDown',40);await press('KeyZ','z',90);
    const playerFrames=frames().slice(0,2);
    const saved=async()=>(await Promise.all(playerFrames.map(f=>f.evaluate(()=>[...__eaglerPC98Files.memory.keys()].some(path=>path.endsWith('.th03r')))))).every(Boolean);
    await wait(async()=>{
      if(await saved())return true;
      // The result scene accepts dismissal after its animation has played.
      await press('KeyZ','z',90);
      return false;
    },'both players archive the completed native match',45000);
    const archives=await Promise.all(playerFrames.map(f=>f.evaluate(async()=>{
      const {decodeReplay}=await import('./native-replay.mjs');
      const [,bytes]=[...__eaglerPC98Files.memory].find(([path])=>path.endsWith('.th03r'));
      const {rows,native,seed,difficulty}=await decodeReplay(bytes);
      return {rows,nativeSize:native.length,seed,difficulty};
    })));
    assert(archives.every(a=>a.nativeSize>0&&a.rows.length>420&&a.seed===1234&&a.difficulty===3));
    assert.deepEqual(archives[0].rows,archives[1].rows,'both saved replays use the same confirmed inputs');
    console.log('TH03 archived confirmed native match',archives.map(a=>({frames:a.rows.length,nativeBytes:a.nativeSize})));
  }
  if(game!=='th03')assert.deepEqual(replayRequests,[],'managed rooms do not upload to the legacy replay endpoint');
  assert.deepEqual(await page.evaluate(()=>events.filter(e=>e.event==='error')),[]);
  console.log('PASS PC98 real managed players and spectator',JSON.stringify(await page.evaluate(()=>events.filter(e=>e.epoch===3&&e.spectatorPlayback).at(-1))));
  }
  }
}finally{if(page&&!page.isClosed()){console.log('QA errors',JSON.stringify(await page.evaluate(()=>events.filter(e=>e.event==='error'))));console.log('QA tail',JSON.stringify(await page.evaluate(()=>events.filter(e=>e.epoch===3).slice(-6))));console.log('QA relay',relayLog);console.log('QA game',JSON.stringify(await Promise.all(page.frames().filter(f=>f.url().includes('runtimeEpoch=')).map(f=>f.evaluate(()=>({state:globalThis.th03SyncState||null,replayError:globalThis.th03Replay?.error||globalThis.th02Replay?.error||globalThis.th04Replay?.error||'',replayEnd:(globalThis.th03Replay||globalThis.th02Replay||globalThis.th04Replay)?.snapshot()?.end||null,recorderEnded:(globalThis.th03Replay||globalThis.th02Replay||globalThis.th04Replay)?.ended??null,pointError:(globalThis.th03Replay||globalThis.th02Replay||globalThis.th04Replay)?.pointError||'',replayPoints:(globalThis.th03Replay||globalThis.th02Replay||globalThis.th04Replay)?.snapshot()?.points?.map(p=>({frame:p.frame,scene:p.scene}))||[]}))))));}for(const c of clients)c.close();await browser?.close();await new Promise(r=>server.close(r));relay.kill();}
