// Three production multiplayer Wasm instances, real local Relay and private DATA.
// A spectator returns to the native menu and rejoins the same ongoing match.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {spawn} from 'node:child_process';
import puppeteer from 'puppeteer-core';
import {findChromiumExecutable} from '../../lib/chromium-executable.mjs';
import {legacySlots} from '../../../common/contracts/legacy-preload-slots.mjs';
import {PRODUCT_GAMES,multiplayerInputTimingPolicy} from '../../../common/contracts/product-catalog.mjs';
import {assertRoomSaveMounts,supportsTemporarySave} from '../../../tests/runtime/room-save-fixture.mjs';
const game=process.env.ROOM_RUNTIME_GAME;
// Three simultaneous instances can exceed the capacity of software rendering.
// Keep the title's default unless the caller explicitly requests native size.
const renderAtNativeSize=process.env.ROOM_RUNTIME_RENDER_SCALE;
if(renderAtNativeSize!==undefined)assert.equal(renderAtNativeSize,'1','Only scale 1 is supported as an override');
const rendering=renderAtNativeSize&&PRODUCT_GAMES[game]?.renderScales?.includes(1)?{renderScale:1}:{};
const testStall=process.env.ROOM_RUNTIME_STALL==='1';
const testSettlement=process.env.ROOM_RUNTIME_SETTLEMENT==='1';
const pauseExit=process.env.ROOM_RUNTIME_SETTLEMENT==='pause';
if(pauseExit)assert(['th15','th17'].includes(game),'No shared pause exit exercise for '+game);
const settlementDrivers={
  th08:()=>import('../../../tests/th08/multiplayer/room-settlement.mjs'),
  th09:()=>import('../../../tests/th09/web/browser/room-settlement.mjs'),
  th10:()=>import('../../../tests/th10/browser/room-settlement.mjs'),
  th11:()=>import('../../../tests/th11/web/room-settlement.mjs'),
  th15:()=>import('../../../tests/th15/web/room-settlement.mjs'),
  th17:()=>import('../../../tests/th17/web/room-settlement.mjs'),
};
if(testSettlement)assert(Object.hasOwn(settlementDrivers,game),'No settlement exercise for '+game);
const settlementTest=testSettlement?await settlementDrivers[game]():null;
let settlement;
let spectatorLink, spectatorStall;
assert(PRODUCT_GAMES[game]?.multiplayer?.spectator,'ROOM_RUNTIME_GAME must support multiplayer spectators');
const waitOnInputLoss=PRODUCT_GAMES[game].multiplayer.waitOnInputLoss===true;
if(Object.hasOwn(settlementDrivers,game))assert(waitOnInputLoss,'Room lost its wait and exit controls for '+game);
if(testStall)assert(waitOnInputLoss,'No stall exercise for '+game);
// Optional three-player stall uses all three documents as seats, with no spectator.
const playerCount=Number(process.env.ROOM_RUNTIME_STALL_PLAYERS??2);
assert([2,3].includes(playerCount),'ROOM_RUNTIME_STALL_PLAYERS must be 2 or 3');
if(playerCount===3){
  assert(testStall&&PRODUCT_GAMES[game].multiplayer.playerCounts.includes(3),'Three players need a supported stall exercise');
  assert(!testSettlement&&!pauseExit&&process.env.ROOM_RUNTIME_SPECTATOR_STALL!=='1','Run three players separately from settlement and spectator checks');
}
const timing=multiplayerInputTimingPolicy(PRODUCT_GAMES[game].multiplayer);
for(const key of ['ROOM_RUNTIME_ROOT','ROOM_RUNTIME_DATA','EAGLER_SHARED_GOTHIC','EAGLER_SHARED_UNIFONT'])assert(process.env[key],key+' is required');
const runtime=resolve(process.env.ROOM_RUNTIME_ROOT),out=resolve('.cache/native-room-retention',game);
// All three iframes share one profile. The test host must request a
// memory-only copy for each additional document using this save mount.
const separateSaves=await supportsTemporarySave(runtime);
await mkdir(out,{recursive:true});
const data=await readFile(process.env.ROOM_RUNTIME_DATA),fonts=new Map([
  ['/msgothic.ttc',await readFile(process.env.EAGLER_SHARED_GOTHIC)],['/unifont.otf',await readFile(process.env.EAGLER_SHARED_UNIFONT)]]);
// TH06/07 mount individual files in MEMFS before preparing the room.
// Accept a local TH06 preload container or the single TH07 DAT.
const resources=[],parts=new Map();
if(legacySlots[game]){
  let offset=0;
  for(const [path,size] of legacySlots[game]){
    const url='/part/'+parts.size;
    parts.set(url,data.subarray(offset,offset+size));offset+=size;
    resources.push({path,url});
  }
  assert.equal(data.length,offset,'ROOM_RUNTIME_DATA does not match the '+game+' package layout');
}
let relayLog='',browser,page;
const clients=[],errors=[],requests=[],relay=spawn(process.execPath,['services/relay/src/netplay-relay.mjs'],{
  cwd:resolve('..'),windowsHide:true,env:{...process.env,EAGLER_NETPLAY_RELAY_HOST:'127.0.0.1',EAGLER_NETPLAY_RELAY_PORT:'0',EAGLER_NETPLAY_STUN_URLS:'',EAGLER_NETPLAY_TH09_SPECTATOR_TIMELINE:'1'},stdio:['ignore','pipe','pipe']});
relay.stdout.on('data',b=>relayLog+=b);relay.stderr.on('data',b=>relayLog+=b);
async function wait(check,label,timeout=90000){const until=Date.now()+timeout;while(Date.now()<until){if(await check())return;await new Promise(r=>setTimeout(r,30));}throw Error(label+' timed out\n'+relayLog);}
const html=`<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><style>body{margin:0;background:#111;display:flex}iframe{width:640px;height:480px;border:0}</style><script>
window.events=[];window.__eaglerPrepareManagedRuntimeDataV1=async()=>{const buffer=await(await fetch('/data')).arrayBuffer();return{buffer,bytes:buffer.byteLength};};
addEventListener('message',e=>{if(e.data?.protocol==='eagler-touhou/1')events.push(e.data)});
window.addRuntime=n=>{const f=document.createElement('iframe');f.id='p'+n;f.src='/runtime/${game}.html?hosted=1&managedData=1&runtimeVariant=multiplayer&runtimeEpoch='+(n+1)+(n&&${separateSaves}?'&temporarySave=1':'');document.body.append(f);};
window.rpc=(n,command,fields={})=>new Promise((ok,no)=>{const f=document.querySelector('#p'+n),request=crypto.randomUUID(),timer=setTimeout(()=>{removeEventListener('message',recv);no(Error(command+' timeout'));},90000);function recv(e){if(e.source===f.contentWindow&&e.data?.event==='exit'){clearTimeout(timer);removeEventListener('message',recv);no(Error('Native exit: '+e.data.status));return;}if(e.source===f.contentWindow&&e.data?.request===request){clearTimeout(timer);removeEventListener('message',recv);e.data.ok?ok(e.data):no(Error(e.data.error));}}addEventListener('message',recv);f.contentWindow.postMessage({protocol:'eagler-touhou/1',game:'${game}',epoch:n+1,request,command,...fields},location.origin);});</script>`;
const server=createServer(async(req,res)=>{try{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/'){res.setHeader('content-type','text/html');res.end(html);return;}
  if(parts.has(path)){res.end(parts.get(path));return;}
  if(!parts.size&&path==='/data'){res.end(data);return;}
  if(fonts.has(path)){res.end(fonts.get(path));return;}
  if(!path.startsWith('/runtime/'))throw Error('route');
  const file=resolve(runtime,path.slice(9));if(!file.startsWith(runtime+sep))throw Error('path');
  res.setHeader('content-type',({'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.wasm':'application/wasm','.json':'application/json','.css':'text/css'})[extname(file)]||'application/octet-stream');res.end(await readFile(file));
}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
function send(client,message,predicate){return new Promise((ok,no)=>{const timer=setTimeout(()=>{cleanup();no(Error('Relay timeout '+JSON.stringify(message)));},15000);
  function receive(e){const m=JSON.parse(e.data);if(m.type==='error'){cleanup();no(Error(m.error));}else if(predicate(m)){cleanup();ok(m);}}
  function cleanup(){clearTimeout(timer);client.removeEventListener('message',receive);}
  client.addEventListener('message',receive);if(message)client.send(JSON.stringify(message));});}
const playerFrame=()=>{
  if(typeof globalThis.__eaglerNetplayLanFrame==='number')return globalThis.__eaglerNetplayLanFrame;
  const c=globalThis.Module;return c?._th09_rollback_info?c.HEAPU32[(c._th09_rollback_info()>>>2)+1]:0;
};
const versusPlayback=()=>{const c=Module;return Array.from(c.HEAPU32.subarray(c._th09_spectator_playback_info()>>>2,(c._th09_spectator_playback_info()>>>2)+11));};
async function runRetention(){
  await wait(()=>/listening ws:\/\/127.0.0.1:(\d+)/.test(relayLog),'Relay startup');
  const port=/listening ws:\/\/127.0.0.1:(\d+)/.exec(relayLog)[1],room=game+'mp-1234';
  if(process.env.ROOM_RUNTIME_SPECTATOR_STALL==='1'){
    assert.equal(game,'th10','No spectator upload exercise for '+game);
    const {openSpectatorLink}=await import('../../../tests/th10/browser/spectator-stall.mjs');
    spectatorLink=await openSpectatorLink(port);
  }
  // On slower renderers the viewer's extra history rebuild can outlast a
  // Normal Stage 1 run. Use the original Easy spectator setting in this case.
  const difficulty=(game==='th08'||game==='th17')&&testSettlement?3:game==='th10'&&(!testSettlement||spectatorLink)?0:1;
  for(let actor=0;actor<3;actor++){
    const client=new WebSocket('ws://127.0.0.1:'+port+'/?'+new URLSearchParams({room,lobby:'retention_client_'+actor,member:'retention_member_'+actor,intent:actor?'join':'create',players:String(playerCount),difficulty:String(difficulty)}));clients.push(client);
    client.addEventListener('message',e=>{const message=JSON.parse(e.data);if(message.room)client.retentionRoom=message.room;});
    await send(client,null,m=>m.type==='state');
    await send(client,actor<playerCount?{type:'take-seat',seat:actor,loadout:actor}:{type:'spectate'},m=>actor<playerCount?!!m.room?.seats[actor]:m.room?.spectators?.some(s=>s.clientId==='retention_client_2'));
  }
  browser=await puppeteer.launch({executablePath:await findChromiumExecutable(),headless:true,args:['--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
  page=await browser.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
  page.on('dialog',dialog=>{errors.push(dialog.message());void dialog.dismiss();});
  page.on('console',m=>{
    const message=m.text();
    if(parts.size&&/GL_INVALID_OPERATION.*feedback loop/i.test(message))errors.push(message);
    console.log('Runtime:',message);
  });
  await page.setViewport({width:1920,height:540});await page.goto('http://127.0.0.1:'+server.address().port);
  await page.evaluate(()=>{for(let n=0;n<3;n++)addRuntime(n);});
  await page.waitForFunction(()=>events.filter(e=>e.event==='ready'&&e.roomReturn).length===3,{timeout:120000});
  if(separateSaves)await assertRoomSaveMounts(page,3,{roomReturn:true});
  if(resources.length)await page.evaluate(async resources=>{
    for(let n=0;n<3;n++)await rpc(n,'resources',{resources});
  },resources);
  await page.evaluate(async rendering=>{for(let n=0;n<3;n++){await rpc(n,'configure',{music:'none',resources:[],runtimeResources:[],sharedResources:[{path:'/msgothic.ttc',url:'/msgothic.ttc'},{path:'/unifont.otf',url:'/unifont.otf'}],options:{...rendering,touchEnabled:false}});await rpc(n,'prepare-room');}},rendering);
  const frames=()=>page.frames().filter(f=>f.url().includes('runtimeEpoch='));
  for(const frame of frames())await frame.evaluate(()=>{window.retainedModule=Module;window.retainedDocument=document;});
  for(let actor=0;actor<playerCount;actor++)await send(clients[actor],{type:'set-ready',ready:true},m=>m.room?.seats[actor]?.ready);
  const start=await send(clients[0],{type:'start',inputDelay:0,adonisMode:timing.rollback?0:1,predictionLimit:timing.predictionLimit},m=>m.type==='start');
  const roomInstance=start.room.roomInstance;
  assert.ok(roomInstance);
  let run=start.serial,roles=[0,1,null],seed=1234;
  const gamePort=actor=>spectatorLink&&actor===2&&run===1?spectatorLink.port:port;
  const options=actor=>({...rendering,touchEnabled:testStall&&actor===0&&run===2,netplayMode:'lan',netplayUrl:'ws://127.0.0.1:'+gamePort(actor)+'/?'+new URLSearchParams({room,roomInstance,run:String(run),member:'retention_member_'+actor,...roles[actor]===null?{spectator:'retention_client_'+actor}:{player:String(roles[actor])}}),netplayPlayer:roles[actor]??0,netplayPlayerCount:2,netplaySeed:seed,netplayDifficulty:difficulty,netplayLoadouts:[{character:0,shot:0},{character:1,shot:0}],netplayInputDelay:0,netplayInputDelayAuto:false,netplayAdonisMode:timing.rollback?0:1,netplayPredictionLimit:timing.predictionLimit,netplaySpectator:roles[actor]===null,netplaySpectatorId:roles[actor]===null?'retention_client_'+actor:'',netplaySpectatorCount:1,netplaySpectatorTimeline:true,...(game==='th09'?{netplayInGameSelection:true}:{})});
  const configure=async(actor,serial,settings=options(actor))=>{
    await page.evaluate(async({actor,options})=>rpc(actor,'configure',{music:'none',options,resources:[],runtimeResources:[],sharedResources:[]}),{actor,options:settings});
    // Give the running native title several ticks between protocol commands.
    // Configuration must not initialize or connect the upcoming run early.
    await new Promise(r=>setTimeout(r,500));
    assert(await frames()[actor].evaluate(()=>!globalThis.__eaglerPeerTransport || globalThis.__eaglerPeerTransport.closed),
      'room configuration leaves the native title offline until launch');
    await page.evaluate(({actor,serial})=>rpc(actor,'launch',{launchSerial:serial}),{actor,serial});
  };
  if(playerCount===3){
    assert.equal(start.room.playerCount,3);
    roles=[0,1,2];
    const players=roles.map(actor=>({actor,launchSerial:actor+2,frame:frames()[actor],client:clients[actor]}));
    const netplayLoadouts=roles.map(seat=>{
      const {character,shot}=PRODUCT_GAMES[game].multiplayer.loadouts[start.room.seats[seat].loadout];
      return {character,shot};
    });
    await Promise.all(players.map(({actor,launchSerial})=>configure(actor,launchSerial,{
      ...options(actor),touchEnabled:actor===0,netplayPlayerCount:playerCount,netplayLoadouts,netplaySpectatorCount:0,
    })));
    await wait(async()=>(await Promise.all(players.map(({frame})=>frame.evaluate(playerFrame)))).every(frame=>frame>120),
      'three players advancing');
    const {exerciseRoomStall}=await import('../../../tests/runtime/room-input-stall.mjs');
    const stall=await exerciseRoomStall({page,send,run,players});
    assert.deepEqual(errors,[]);
    const result={passed:true,game,difficulty,...rendering,playerCount,stall};
    await writeFile(resolve(out,'three-players.json'),JSON.stringify(result,null,2));
    console.log(JSON.stringify(result));
    return;
  }
  await Promise.all([configure(0,1),configure(1,1)]);
  const selectVersus=async actors=>{
  if(game!=='th09')return;
  await wait(async()=>{const reports=await Promise.all(actors.map(n=>frames()[n].evaluate(()=>Array.from(Module.HEAPU32.subarray(Module._th09_title_status()/4,Module._th09_title_status()/4+8)))));return reports.every(s=>s[2]===7&&s[3]===1&&s[5]>=10);},'native versus selection menu');
  for(let press=0;press<3;press++){
    if(settlementTest&&run===1&&press===1)await settlementTest.selectHandicap(page,frames()[1]);
    for(const down of [true,false]){
      await page.evaluate(async({down,actors})=>Promise.all(actors.map(n=>rpc(n,'keyboard',{code:'KeyZ',key:'z',keyCode:90,location:0,down}))),{down,actors});
      await new Promise(r=>setTimeout(r,400));
    }
  }
  };
  await selectVersus([0,1]);
  await wait(async()=>{const values=await Promise.all(frames().slice(0,2).map(f=>f.evaluate(playerFrame)));return values.every(v=>v>120);},'native players advancing');
  // On slower renderers idle TH10 players can both reach Game Over before
  // the third spectator visit. Play in separate lanes while testing reentry.
  const moveApart=down=>page.evaluate(down=>Promise.all(['ArrowLeft','ArrowRight'].map((code,n)=>
    rpc(n,'keyboard',{code,key:code,keyCode:n?39:37,location:0,down}))),down);
  if(game==='th10')await moveApart(true);
  const initialRequests=requests.length,viewer=frames()[2],cycles=[];
  for(let attempt=0;attempt<3;attempt++){
    await configure(2,attempt+1);
    await page.waitForFunction(serial=>events.some(e=>e.epoch===3&&e.event==='first-frame'&&e.launchSerial===serial),{timeout:90000},attempt+1);
    if(game==='th09')await wait(async()=>{const p=await viewer.evaluate(versusPlayback);return p[2]>30&&p[1]>0;},'native versus spectator playback');
    else if(spectatorLink&&attempt===0)
      await page.waitForFunction(()=>events.some(e=>e.epoch===3&&e.spectatorPlayback?.edge>30),{timeout:90000});
    else await page.waitForFunction(()=>events.some(e=>e.epoch===3&&e.spectatorPlayback?.position>30),{timeout:90000});
    if(attempt===0&&game==='th09'){
      await viewer.evaluate(()=>document.getElementById('spectatorPause').click());
      await wait(async()=>(await viewer.evaluate(versusPlayback))[5]===1,'versus spectator pause');
      await wait(()=>viewer.evaluate(()=>{const c=Module,p=c.HEAPU32[c._th09_spectator_playback_info()/4+1],view=__th09Runtime.netplay.spectatorTape.timeline(p);return view&&view.edge-view.min>=240;}),'versus spectator retained seek range');
      const target=await viewer.evaluate(()=>{const range=document.getElementById('spectatorSeek'),position=Math.floor((Number(range.min)+Number(range.max))/2),target=__th09Runtime.netplay.spectatorTape.locate(position);if(!target)throw Error('Spectator seek requires retained match history');range.value=String(position);range.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft'}));range.dispatchEvent(new Event('input',{bubbles:true}));range.dispatchEvent(new Event('change',{bubbles:true}));return target.frame;});
      await wait(async()=>{const p=await viewer.evaluate(versusPlayback);return !p[6]&&p[4]===target&&p[1]>=target;},'versus spectator exact seek');
      await wait(()=>viewer.evaluate(()=>!document.getElementById('spectatorLive').disabled),'versus spectator Live available');
      await viewer.evaluate(()=>document.getElementById('spectatorLive').click());
      await wait(async()=>{const p=await viewer.evaluate(versusPlayback);return !!p[7]&&!p[6];},'versus spectator Live');
    }else if(attempt===0){
      const control=async(action,frame)=>page.evaluate(async({action,frame})=>{
        const run=events.findLast(e=>e.epoch===3&&e.spectatorPlayback)?.spectatorPlayback.run;
        await rpc(2,'spectator-playback',{run,action,...frame===undefined?{}:{frame}});
      },{action,frame});
      await control('pause');
      await page.waitForFunction(()=>{const p=events.findLast(e=>e.epoch===3&&e.spectatorPlayback)?.spectatorPlayback;return p?.paused&&!p.seeking;});
      const target=await page.evaluate(()=>{const p=events.findLast(e=>e.epoch===3&&e.spectatorPlayback).spectatorPlayback;return Math.floor((p.min+p.edge)/2);});
      await control('seek',target);
      await page.waitForFunction(target=>{const p=events.findLast(e=>e.epoch===3&&e.spectatorPlayback)?.spectatorPlayback;return p?.paused&&!p.seeking&&p.position===target;},{timeout:30000},target);
      await control('live');
      await page.waitForFunction(()=>{const p=events.findLast(e=>e.epoch===3&&e.spectatorPlayback)?.spectatorPlayback;return p?.following&&!p.paused&&!p.seeking;});
      if(spectatorLink)spectatorStall=await spectatorLink.exercise(page,wait);
    }else if(spectatorLink&&attempt===1){
      await spectatorLink.leaveDuringLiveSeek(page);
    }
    if(game==='th09'&&settlementTest&&attempt===2)settlement=await settlementTest.checkSettlement(page,frames());
    if(pauseExit&&attempt===2){
      const {checkPauseExit}=await import('../../../tests/runtime/room-pause-exit.mjs');
      settlement=await checkPauseExit(page,frames(),game,attempt+1);
      cycles.push({attempt:attempt+1,sharedExit:true});
      break;
    }
    if(game==='th09'&&attempt===1){
      await viewer.evaluate(()=>__th09Runtime.netplay.close('Spectator connection interrupted'));
      await page.waitForFunction(()=>events.some(e=>e.epoch===3&&e.event==='room-menu'&&e.launchSerial===2));
    }
    await page.evaluate(async()=>{await rpc(2,'sync');await rpc(2,'return-room');});
    assert(await viewer.evaluate(()=>Module===retainedModule&&document===retainedDocument&&(!Module._eagler_room_preview_ready||!!Module._eagler_room_preview_ready())),'spectator returns to the same native title');
    const beforeIdle=await Promise.all(frames().slice(0,2).map(f=>f.evaluate(playerFrame)));
    await new Promise(r=>setTimeout(r,1500));
    const players=await Promise.all(frames().slice(0,2).map(async f=>({frame:await f.evaluate(playerFrame),failed:await f.evaluate(()=>globalThis.__eaglerNetplayFailed)})));
    assert(players.every((s,i)=>!s.failed&&s.frame>beforeIdle[i]),'players keep advancing while the spectator stays at the menu');cycles.push({attempt:attempt+1,players});
    await page.evaluate(()=>{events=events.filter(e=>e.epoch!==3);});
  }
  if(game==='th10')await moveApart(false);
  // TH09 settles with the spectator still connected. Cooperative games
  // finish after the spectator's idle-player and reentry checks.
  if(game!=='th09'&&settlementTest)settlement=await settlementTest.checkSettlement(page,frames());
  if(game==='th15'&&!settlement?.returnedToRoom){
    // Disconnect starts an asynchronous save. Hold its IDBFS completion
    // while the launcher also asks the same player to return to the room.
    await page.evaluate(async writer=>{
      const saves=await Promise.all([rpc(0,'sync'),rpc(1,'sync')]);
      if(saves[writer].temporarySave)throw Error('TH15 needs a persistent save for the disconnect race');
      const player=document.getElementById('p'+writer).contentWindow;
      const peer=player.__eaglerPeerTransport,fs=player.FS;
      const saved=new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>reject(Error('TH15 did not save after peer departure')),30000);
        const disconnected=peer.onDisconnect;
        peer.onDisconnect=()=>{
          peer.onDisconnect=disconnected;
          const sync=fs.syncfs;
          fs.syncfs=(populate,done)=>{
            fs.syncfs=sync;
            sync.call(fs,populate,error=>{clearTimeout(timeout);resolve(()=>done(error));});
          };
          disconnected();
        };
      });
      await rpc(1-writer,'return-room');
      const release=await saved;
      const delivered=new Promise(resolve=>{
        function receive({data}){
          if(data?.command!=='return-room')return;
          player.removeEventListener('message',receive);
          resolve();
        }
        player.addEventListener('message',receive);
      });
      const returning=rpc(writer,'return-room');
      await delivered;
      await new Promise(requestAnimationFrame);
      const premature=player.Module._th15_phase()===0||peer.closed;
      release();
      await returning;
      if(premature)throw Error('TH15 returned before the disconnected player finished saving');
    },separateSaves?0:1);
  }else if(!settlement?.returnedToRoom){
    await page.evaluate(async()=>Promise.all([0,1].map(async n=>{await rpc(n,'sync');await rpc(n,'return-room');})));
  }
  await wait(()=>clients[0].retentionRoom?.phase==='lobby','both players return to the same room');
  await send(clients[2],{type:'leave-spectator'},m=>m.room&&!m.room.spectators.some(s=>s.clientId==='retention_client_2'));
  await send(clients[1],{type:'spectate'},m=>m.room?.spectators.some(s=>s.clientId==='retention_client_1'));
  await send(clients[2],{type:'take-seat',seat:1,loadout:1},m=>m.room?.seats[1]?.clientId==='retention_client_2');
  for(const [actor,seat] of [[0,0],[2,1]])await send(clients[actor],{type:'set-ready',ready:true},m=>m.room?.seats[seat]?.ready);
  const next=await send(clients[0],{type:'start',inputDelay:0,adonisMode:timing.rollback?0:1,predictionLimit:timing.predictionLimit},m=>m.type==='start');
  assert.equal(next.room.roomInstance,roomInstance);
  run=next.serial;roles=[0,null,1];seed=settlementTest?.nextSeed??seed;
  await Promise.all([configure(0,2),configure(2,4)]);
  await selectVersus([0,2]);
  await configure(1,2);
  await page.waitForFunction(()=>events.some(e=>e.epoch===3&&e.event==='first-frame'&&e.launchSerial===4),{timeout:90000});
  await wait(async()=>{const values=await Promise.all([0,2].map(n=>frames()[n].evaluate(playerFrame)));return values.every(v=>v>120);},'former spectator advances as a player');
  if(waitOnInputLoss){
    // A delayed exit from the first game must leave this same iframe and its new peer intact.
    const before=await Promise.all([0,2].map(n=>frames()[n].evaluate(playerFrame)));
    await assert.rejects(page.evaluate(()=>rpc(0,'return-room',{launchSerial:1,leaveRun:true})));
    await wait(async()=>{const after=await Promise.all([0,2].map(n=>frames()[n].evaluate(playerFrame)));
      return after.every((frame,i)=>frame>before[i]+30);},'both players continue after a stale return');
  }
  await settlementTest?.checkNextRecording?.(page,frames(),settlement);
  for(const frame of frames())assert(await frame.evaluate(()=>Module===retainedModule&&document===retainedDocument),'role changes retain every native game instance');
  const roleSwap={spectatorToPlayer:true,playerToSpectator:true,run};
  assert(!requests.slice(initialRequests).some(u=>/\.(?:data|wasm|js|mjs)(?:\?|$)/.test(u)||u.endsWith('/data')||parts.has(new URL(u).pathname)),'spectator return/rejoin never reloads program or DATA');
  await page.screenshot({path:resolve(out,'retained-role-swap.png')});
  let stall;
  if(testStall){
    const {exerciseRoomStall}=await import('../../../tests/runtime/room-input-stall.mjs');
    stall=await exerciseRoomStall({page,send,run,players:[[0,2],[2,4]].map(([actor,launchSerial])=>
      ({actor,launchSerial,client:clients[actor],frame:frames()[actor]}))});
  }
  assert.deepEqual(errors,[]);
  await writeFile(resolve(out,'result.json'),JSON.stringify({passed:true,game,difficulty,...rendering,cycles,roleSwap,stall,spectatorStall,settlement,sameDocument:true,sameModule:true,noProgramOrDataReload:true,scope:'Production Wasm and original DATA, two local players and one spectator, real local Relay. No physical device or public-network acceptance.'},null,2));
  console.log(JSON.stringify({passed:true,game,difficulty,...rendering,cycles,roleSwap,stall,spectatorStall,settlement}));
}
try{await runRetention();}
catch(error){if(page){await writeFile(resolve(out,'failure.json'),JSON.stringify({error:String(error),errors,relayLog,events:await page.evaluate(()=>window.events).catch(()=>[]),native:await Promise.all(page.frames().filter(f=>f.url().includes('runtimeEpoch=')).map(f=>f.evaluate(()=>{const r=globalThis.__th08Runtime;return {globals:Object.fromEntries(Object.keys(globalThis).filter(k=>k.startsWith('__eaglerNetplay')&&['number','boolean','string'].includes(typeof globalThis[k])).map(k=>[k,globalThis[k]])),peer:(()=>{const p=globalThis.__eaglerPeerTransport;return p&&{closed:p.closed,retained:p.retainSpectatorHistory,route:p.route,relay:p.relay?.readyState};})(),th08:r&&{status:r.status(),netplay:Array.from(new Uint32Array(r.core.memory.buffer,r.core.multiplayer_netplay_status(r.app),15)),spectator:Array.from(new Uint32Array(r.core.memory.buffer,r.core.multiplayer_spectator_status(r.app),8))}};}).catch(()=>null)))},null,2));await page.screenshot({path:resolve(out,'failure.png')}).catch(()=>{});}throw error;}
finally{spectatorLink?.close();for(const client of clients)client.close();await browser?.close();server.closeAllConnections();server.close();relay.kill();}
