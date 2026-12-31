import {multiplayerRuntimeIdentity,updateNetworkDiagnostics} from '../../ports/th08-mp/web/sdl-runtime/multiplayer-host.mjs';
import test from 'node:test';
import {checkKeyboardOwnership, controls, count, direct, events, gate, inputDuringWait, lostDisplay, roomFirstFrame, settle, shellPaths} from '../runtime/live-input.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {SourceTextModule,SyntheticModule,createContext} from 'node:vm';

// Execute the complete shell ESM, including its actual message listener and
// async command queue. Only native/platform dependencies are mocked. Override
// TH08_SHELL_UNDER_TEST to run the queue regression against a frozen old shell.
const {IDBFactory}=createRequire(new URL('../../launcher/package.json',import.meta.url))('fake-indexeddb');
const roomShell = shellPaths('th08');
async function until(predicate,label){
  for(let i=0;i<40;++i){if(predicate())return;await settle();}
  assert.fail('Did not reach '+label);
}

async function harness({ordinary=false,multiplayer=!ordinary,holdInitialization=false,temporaryFlags=[],indexedDB=new IDBFactory()}={}){
  const {commonRoot,program}=roomShell;
  const runtime=ordinary?resolve(import.meta.dirname,'../../ports/th08/web/sdl-runtime'):roomShell.runtime;
  const sourcePath=ordinary?resolve(runtime,'shell.mjs'):roomShell.sourcePath;
  const acknowledgments=[],notifications=[],calls=[],errors=[];
  const canvas=events({focus(){},getContext:()=>null,getBoundingClientRect:()=>({left:80,top:0,width:640,height:480})});
  const nodes={canvas,'#screen':canvas,'#error':{textContent:''},'#loading':{textContent:''}};
  const document=events({hidden:false,documentElement:{style:{}},body:events({style:{}}),
    querySelector:selector=>nodes[selector]??null});
  const location=new URL('http://localhost/runtime/th08.html?runtimeEpoch=23&managedData=1&gameGeneration=g1&runtimeVariant='+(multiplayer?'multiplayer':'normal'));
  for(const flag of temporaryFlags)location.searchParams.append('temporarySave',flag);
  const window=events({}),frame={isConnected:true,contentDocument:document,contentWindow:window};
  window.frameElement=frame;
  const parent={location,document:{querySelector:()=>null},postMessage(message){
    const copy=JSON.parse(JSON.stringify(message));
    if (typeof copy.request === 'string') {
      assert(!acknowledgments.some(old => old.request === copy.request), 'Duplicate command ACK');
      acknowledgments.push(copy);
    } else notifications.push(copy);
  },__eaglerPrepareManagedRuntimeDataV1:async()=>({buffer:new ArrayBuffer(32)})};
  let syncBlock=null,resourceBlock=null,audioBlock=null,sequence=0,nextPointer=1024;
  const initialization=gate();if(!holdInitialization)initialization.release();
  const native={fire:false,focus:false,x:0,y:0,bomb:0,escape:0,bombPulses:0,escapePulses:0,opens:0,reopens:0,initializations:0};
  const cancel=()=>{native.focus=false;native.x=native.y=0;calls.push(['cancel']);};
  const begin=()=>{cancel();native.bomb=native.escape=0;};
  const memory={buffer:new ArrayBuffer(65536)},heap=new Uint32Array(memory.buffer);
  const core={
    memory,allocate:bytes=>{const p=nextPointer;nextPointer+=bytes+8;return p;},deallocate(){},
    sdl_canvas(){},sdl_files_variant:()=>1,
    sdl_touch:(...args)=>calls.push(['touch',...args]),sdl_touch_cancel:cancel,
    sdl_touch_options:(...args)=>calls.push(['options',...args]),sdl_touch_gestures(){},sdl_touch_mode(){},sdl_touch_display(){},
    sdl_touch_controls(fire,focus,bomb,escape,x,y){
      calls.push(['controls',fire,focus,bomb,escape,x,y]);native.fire=!!fire;native.focus=!!focus;native.x=x;native.y=y;
      if(bomb!==native.bomb)++native.bombPulses;if(escape!==native.escape)++native.escapePulses;
      native.bomb=bomb;native.escape=escape;
    },
    sdl_key:(p,down)=>calls.push(['key',new TextDecoder().decode(new Uint8Array(memory.buffer,p).subarray(0,new Uint8Array(memory.buffer,p).indexOf(0))),down]),
    sdl_keys_clear:cancel,sdl_game_open(){++native.opens;begin();return 512;},sdl_game_close:cancel,
    sdl_prepare_loading:()=>1,sdl_draw_loading:()=>1,sdl_prepare_total:()=>0,sdl_prepare_next:()=>0,
    sdl_game_initialize(){++native.initializations;return 1;},
    sdl_loop_pause:value=>calls.push(['pause',value]),sdl_loop_start:()=>calls.push(['start']),sdl_loop_stop:()=>calls.push(['stop']),
    sdl_music_enabled(){},sdl_music_source(){},sdl_ogg_decode_mode(){},save(){calls.push(['save']);},
    sdl_room_preview:()=>1,sdl_room_preview_ready:()=>1,
    sdl_room_return(){calls.push(['return']);return 1;},
    sdl_game_status:()=>64,sdl_stats:()=>128,sdl_audio_stats:()=>192,
    multiplayer_netplay_status:()=>320,multiplayer_driver_status:()=>384,multiplayer_replay_status:()=>256,multiplayer_replay_request:()=>0,
    multiplayer_replay_viewer:()=>1,multiplayer_replay_reopen(){++native.reopens;heap[256/4+9]=0;begin();return 512;},
    multiplayer_local_player_visibility(){},
  };
  const files=new Map([['/msgothic.ttc',new Uint8Array(1)]]);
  const FS={mkdirTree(){},mount(_idbfs,_options,path){calls.push(['mount',path]);},analyzePath:()=>({exists:true}),symlink(){},unlink:path=>files.delete(path),stat:()=>({mode:1,size:1}),
    isFile:()=>true,readdir:()=>[],writeFile:(path,bytes)=>files.set(path,bytes),readFile:path=>files.get(path)||new Uint8Array(4),
    syncfs(_populate,callback){calls.push(['sync']);const wait=syncBlock?.promise??Promise.resolve();wait.then(()=>callback(null));}};
  const Module={FS,IDBFS:{DB_STORE_NAME:'FILE_DATA'},SDL3:{audioContext:{state:'running',async resume(){
    calls.push(['audio-resume']);if(audioBlock)await audioBlock.promise;this.state='running';
  }}}};
  const fetch=async input=>{
    const url=new URL(input,location);
    if(url.pathname.endsWith('/held-font.bin')){calls.push(['resource']);if(resourceBlock)await resourceBlock.promise;}
    return {ok:true,url:url.href,json:async()=>url.pathname.endsWith('/manifest.json')?
      {builtAt:'2026-10-12',execution:{sha256:'a'.repeat(64)}}:{schema:'eagler-sdl-resources/1',game:'th08',resources:[]},
      arrayBuffer:async()=>new Uint8Array([1,2,3,4]).buffer};
  };
  const context=createContext({window,parent,document,location,innerWidth:800,innerHeight:480,
    navigator:{},DOMException,URL,URLSearchParams,TextEncoder,TextDecoder,Uint8Array,Uint32Array,Int32Array,ArrayBuffer,
    performance:{now:()=>3000,mark(){}},indexedDB,fetch,
    console:{log(){},warn(){},debug(){},error:value=>errors.push(String(value))},
    setInterval:(fn,ms)=>setInterval(fn,ms).unref(),clearInterval,
    queueMicrotask,requestAnimationFrame:callback=>queueMicrotask(()=>callback(3000)),
    setTimeout:callback=>{queueMicrotask(callback);return 1;},clearTimeout(){},
    CustomEvent:class {constructor(type,fields={}){this.type=type;Object.assign(this,fields);}},
    WebAssembly:{instantiateStreaming:async response=>{
      assert.equal((await response).url,new URL('./'+program.wasm,location).href);
      return {instance:{exports:core},module:{}};
    }}});
  const mocks={
    ['./'+program.loader]:{default:async options=>{await initialization.promise;await options.instantiateWasm({},()=>{});return Module;}},
    './practice.mjs':{createPractice:()=>({configure(){},clear(){},close(){},tick(){},key:()=>false,mouse(){}})},
    './motion-replay.mjs':{exportReplayName:path=>path,importReplayName:path=>path},
    './multiplayer-host.mjs':{multiplayerRuntimeIdentity,validateMultiplayerOptions:options=>options.netplayMode==='lan'?
      {seed:1234,adonisMode:0,spectator:!!options.netplaySpectator}:null,
      configureMultiplayer:async()=>{},updateNetworkDiagnostics:(core,app)=>updateNetworkDiagnostics(core,app,window),networkError:()=>''},
    './adonis-calibration.mjs':{createAdonisCalibration:()=>({stop(){},start(){},pump(){}})},
    './room-hud-bridge.mjs':{createRoomHudBridge:()=>null},
    './startup-branding.mjs':{installStartupBranding:async()=>{}},
  };
  const modules=new Map();
  const dependency=async name=>{
    if(modules.has(name))return modules.get(name);
    let module;
    if(['./runtime-inbox.mjs','./save-sync.mjs','./webgl-presentation.mjs'].includes(name))
      module=new SourceTextModule(readFileSync(resolve(commonRoot,'browser',name),'utf8'),{context,identifier:name});
    else if(name==='./directory-keyboard.mjs'||name==='./eagler-host.mjs'||name==='./save-storage.mjs')
      module=new SourceTextModule(readFileSync(resolve(runtime,name),'utf8'),{context,identifier:name});
    else{
      const values=mocks[name];assert(values,'Unexpected shell dependency '+name);
      module=new SyntheticModule(Object.keys(values),function(){for(const [key,value] of Object.entries(values))this.setExport(key,value);},{context,identifier:name});
    }
    const linked=Promise.resolve(module.link(dependency)).then(()=>module);modules.set(name,linked);return linked;
  };
  const shell=new SourceTextModule(readFileSync(sourcePath,'utf8'),{context,identifier:sourcePath,
    importModuleDynamically:async name=>{const module=await dependency(name);if(module.status==='linked')await module.evaluate();return module;}});
  await shell.link(dependency);await shell.evaluate();
  const send=(fields,overrides={})=>{
    const request='r'+(++sequence),data={protocol:'eagler-touhou/1',game:'th08',epoch:23,request,...fields};
    window.dispatchEvent({type:'message',source:parent,origin:location.origin,data,...overrides});return request;
  };
  const ack=request=>acknowledgments.find(message=>message.request===request);
  const request=async fields=>{const id=send(fields);await until(()=>ack(id),'ACK '+fields.command);assert.equal(ack(id).ok,true,ack(id).error);return ack(id);};
  return {context,core,Module,native,calls,errors,notifications,document,window,frame,parent,canvas,send,ack,request,
    releaseInitialization:initialization.release,
    async ready(){initialization.release();await until(()=>notifications.some(message=>message.event==='ready')||errors.length,'shell ready');assert.deepEqual(errors,[]);},
    async start(extra={}){
      await this.ready();await request({command:'configure',language:'lang_ja',music:'none',
        options:{touchEnabled:true,touchMovementMode:'touch',...(multiplayer?{netplayMode:'lan'}:{}),...extra}});
      await request({command:'launch'});
    },
    blockSync(){const blocked=gate();syncBlock=blocked;return ()=>{syncBlock=null;blocked.release();};},
    blockResource(){const blocked=gate();resourceBlock=blocked;return ()=>{resourceBlock=null;blocked.release();};},
    blockAudio(){const blocked=gate();audioBlock=blocked;Module.SDL3.audioContext.state='suspended';return ()=>{audioBlock=null;blocked.release();};},
    requestReplay(){heap[256/4+9]=1;Module.runtimeFinish(0,0);}
  };
}
for (const ordinary of [true, false]) test(`${ordinary?'ordinary':'multiplayer'} shell: the Launcher owns both accepted and rejected native keys`, async () => {
  const h = await harness({ordinary});
  await h.start();
  checkKeyboardOwnership(h.context, h.window, () => h.calls.filter(call => call[0] === 'key')
    .map(call => call[2] ? 'down' : 'up'));
});
inputDuringWait(harness, until, [false]);

test('real shell: initialization and unfinished launch discard input immediately without replaying serial pulses',async()=>{
  const h=await harness({holdInitialization:true});
  for(const message of [direct,controls(7),{command:'touch-cancel'}]){
    const request=h.send(message);await settle();assert(h.ack(request)?.ok);
  }
  assert.equal(count(h,'touch'),0);assert.equal(count(h,'controls'),0);
  await h.ready();await h.request({command:'configure',music:'none',options:{touchEnabled:true,netplayMode:'lan'}});
  const release=h.blockAudio(),launch=h.send({command:'launch'});
  try{
    await until(()=>count(h,'audio-resume')===1,'unfinished audio resume');
    const dropped=h.send(direct);await settle();assert(h.ack(dropped)?.ok);assert.equal(count(h,'touch'),0);
  }finally{release();await until(()=>h.ack(launch),'launch completion');}
  await h.request(controls(7));assert.equal(h.native.bombPulses,0);
  await h.request(controls(8));assert.equal(h.native.bombPulses,1,'first eligible new bomb must survive');
  await h.request(direct);assert.equal(count(h,'touch'),1);
});
test('real shell: hidden input is discarded; native transient cleanup preserves fire and consumes rejected serials',async()=>{
  const h=await harness();await h.start();await h.request(controls(1));
  h.document.hidden=true;h.document.dispatchEvent({type:'visibilitychange'});await settle();
  const before=count(h,'controls');await h.request(direct);await h.request(controls(2));
  assert.equal(count(h,'touch'),0);assert.equal(count(h,'controls'),before);
  assert.equal(h.native.fire,true);assert.equal(h.native.focus,false);assert.equal(h.native.x,0);
  h.document.hidden=false;h.document.dispatchEvent({type:'visibilitychange'});await settle();
  await h.request(controls(2,{focusEnabled:false,joystickX:0,joystickY:0}));assert.equal(h.native.bombPulses,1);
  await h.request(controls(3));assert.equal(h.native.bombPulses,2);
});
test('real shell: closing input is dropped, and a fresh session preserves the source baseline but resets native serial mapping',async()=>{
  const h=await harness();await h.start();await h.request(controls(1));
  const release=h.blockSync(),stopping=h.window.__th08Runtime.stop();
  try{await h.request(direct);await h.request(controls(2));assert.equal(count(h,'touch'),0);assert.equal(h.native.bombPulses,1);}
  finally{release();await stopping;}
  await h.request(direct);assert.equal(count(h,'touch'),0);
  await h.request({command:'launch'});
  await h.request(controls(2));assert.equal(h.native.bombPulses,1,'old source snapshot must not become a new-session bomb');
  await h.request(controls(3));assert.equal(h.native.bombPulses,2,'first new-session press must not be eaten');
});
test('real shell: Replay menu keeps touch, while pending reopen drops input and rebases only native serials',async()=>{
  const h=await harness();await h.start({netplayMode:undefined,replayViewer:true});await h.request(direct);await h.request(controls(1));
  const release=h.blockSync(),syncBefore=count(h,'sync');h.send({command:'sync'});
  await until(()=>count(h,'sync')>syncBefore,'replay queue blocker');
  h.requestReplay();
  try{
    await h.request({...direct,type:'move'});await h.request(controls(2));
    assert.equal(count(h,'touch'),1);assert.equal(h.native.bombPulses,1);assert.equal(h.native.focus,false);
  }finally{release();await until(()=>h.native.reopens===1&&h.native.initializations===2,'Replay reopen');await settle();}
  await h.request(controls(2));assert.equal(h.native.bombPulses,1);
  await h.request(controls(3));assert.equal(h.native.bombPulses,2);
  await h.request(direct);assert.equal(count(h,'touch'),2);
});
test('real shell: spectator rejection still consumes source serials before a later playable session',async()=>{
  const h=await harness();await h.start({netplaySpectator:true});
  await h.request(direct);await h.request(controls(5));assert.equal(count(h,'touch'),0);assert.equal(count(h,'controls'),0);
  await h.window.__th08Runtime.stop();await h.start({netplaySpectator:false});
  await h.request(controls(5));assert.equal(h.native.bombPulses,0);
  await h.request(controls(6));assert.equal(h.native.bombPulses,1);
});
test('real shell: pagehide and a replaced document owner cannot revive old touch',async()=>{
  for(const retiredBy of ['pagehide','detached','replaced']){
    const h=await harness();await h.start();await h.request(controls(1));
    if(retiredBy==='pagehide')h.window.dispatchEvent({type:'pagehide'});
    else if(retiredBy==='detached')h.frame.isConnected=false;
    else h.frame.contentDocument={};
    await h.request(direct);await h.request(controls(2));
    assert.equal(count(h,'touch'),0);assert.equal(h.native.focus,false);
    h.frame.isConnected=true;h.frame.contentDocument=h.document;h.window.dispatchEvent({type:'pageshow'});
    await h.request(direct);assert.equal(count(h,'touch'),0,retiredBy);
  }
});
test('real shell: source/origin/protocol/game/epoch validation remains before realtime dispatch',async()=>{
  const h=await harness();await h.start();
  for(const overrides of [{source:{}},{origin:'http://other.invalid'},
    {data:{...direct,protocol:'wrong',game:'th08',epoch:23,request:'bad'}},
    {data:{...direct,protocol:'eagler-touhou/1',game:'th09',epoch:23,request:'bad'}},
    {data:{...direct,protocol:'eagler-touhou/1',game:'th08',epoch:24,request:'bad'}}]){
    const id=h.send(direct,overrides);await settle();assert.equal(h.ack(id),undefined);
  }
  assert.equal(count(h,'touch'),0);await h.request(direct);assert.equal(count(h,'touch'),1);
});
test('real shell: first valid bomb/escape and uint32 source wrap remain real presses',async()=>{
  const h=await harness({multiplayer:false});await h.start();
  await h.request(controls(1,{escapeSerial:1}));assert.equal(h.native.bombPulses,1);assert.equal(h.native.escapePulses,1);
  await h.request(controls(0xffffffff,{escapeSerial:0xffffffff}));
  await h.request(controls(0,{escapeSerial:0}));
  assert.equal(h.native.bombPulses,3);assert.equal(h.native.escapePulses,3);
});

test('real shell: letterbox pointers share lifecycle eligibility and cannot revive a cancelled gesture',async()=>{
  const h=await harness({multiplayer:false});await h.start();
  const target={setPointerCapture(){}};
  const pointer=(type,clientX)=>h.document.dispatchEvent({type,pointerType:'touch',pointerId:45,target,clientX,clientY:240,
    preventDefault(){},stopPropagation(){}});
  pointer('pointerdown',60);pointer('pointermove',70);assert.equal(count(h,'touch'),2);
  h.document.hidden=true;h.document.dispatchEvent({type:'visibilitychange'});
  pointer('pointermove',90);pointer('pointerdown',60);assert.equal(count(h,'touch'),2);
  h.document.hidden=false;h.document.dispatchEvent({type:'visibilitychange'});await settle();
  pointer('pointermove',90);assert.equal(count(h,'touch'),2);
  pointer('pointerdown',60);assert.equal(count(h,'touch'),3);
});

test('TH08 returns to the lobby only after leaving the local results and replay menus',async()=>{
  const h=await harness();
  await h.ready();
  await h.request({command:'configure',music:'none',options:{}});
  await h.request({command:'prepare-room'});
  const words=new Uint32Array(h.core.memory.buffer);
  const finish=(scene,retired)=>{
    words[h.core.sdl_game_status()/4]=scene;
    words[h.core.multiplayer_netplay_status()/4+11]=Number(retired);
    h.Module.runtimeFinish(0,1);
  };
  const start=async(launchSerial,spectator=false)=>{
    await h.request({command:'configure',music:'none',options:{netplayMode:'lan',netplaySpectator:spectator}});
    await h.request({command:'launch',launchSerial});
    h.context.__eaglerPeerTransport={notifyRunDeparture(){h.calls.push(['depart']);}};
  };
  const returns=()=>h.notifications.filter(m=>m.event==='room-menu').map(m=>m.launchSerial);
  await start(1);
  finish(1,false);
  for(const scene of [2,9,6,5])finish(scene,true);
  await settle();
  assert.deepEqual(returns(),[]);
  finish(1,true);finish(1,true);
  await until(()=>returns().length,'settled game returned to its room');
  assert.deepEqual(returns(),[1]);
  await start(2,true);
  finish(1,true);
  await settle();
  assert.deepEqual(returns(),[1]);
  assert.equal(count(h,'return'),1);
  assert.equal(count(h,'depart'),0);
});

test('only an explicit departure from the active TH08 launch notifies its peer', async()=>{
  const h=await harness();
  await h.ready();
  await h.request({command:'configure',music:'none',options:{}});
  await h.request({command:'prepare-room'});
  const start=async(launchSerial,spectator=false)=>{
    await h.request({command:'configure',music:'none',options:{netplayMode:'lan',netplaySpectator:spectator}});
    await h.request({command:'launch',launchSerial});
    h.context.__eaglerPeerTransport={notifyRunDeparture(){h.calls.push(['depart',launchSerial]);}};
  };
  const leaves=()=>h.calls.filter(([name])=>name==='depart'||name==='return');
  await start(1);
  await h.request({command:'return-room'});
  await start(2);
  await h.request({command:'launch',launchSerial:99});
  const stale=h.send({command:'return-room',leaveRun:true,launchSerial:1});
  await until(()=>h.ack(stale),'expired launch');
  assert.equal(h.ack(stale).ok,false);
  assert.deepEqual(leaves(),[['return']]);
  const reply=await h.request({command:'return-room',leaveRun:true,launchSerial:2});
  assert.equal(reply.presented,true);
  assert.deepEqual(leaves(),[['return'],['depart',2],['return']]);
  const duplicate=h.send({command:'return-room',leaveRun:true,launchSerial:2});
  await until(()=>h.ack(duplicate),'already returned');
  assert.equal(h.ack(duplicate).ok,false);
  await start(3,true);
  await h.request({command:'return-room',leaveRun:true,launchSerial:3});
  assert.deepEqual(leaves(),[['return'],['depart',2],['return'],['return']]);
  await start(4);
  let previews=0;
  h.core.sdl_room_preview_ready=()=>++previews>1;
  await h.window.__th08Runtime.stop(true);
  assert.equal(previews,2);
  assert.equal(h.notifications.at(-1).event,'room-menu');
  assert.deepEqual(leaves().slice(-2),[['depart',4],['return']]);
});

test('a temporary TH08 room reads the current score and never mounts a writer',async t=>{
  const indexedDB=new IDBFactory(),root='/savesth08-multiplayer';
  const db=await new Promise((resolve,reject)=>{
    const request=indexedDB.open(root,21);
    request.onupgradeneeded=()=>request.result.createObjectStore('FILE_DATA')
      .put({mode:0o100644,contents:Uint8Array.of(8)},root+'/score.dat');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  t.after(()=>db.close());
  const h=await harness({temporaryFlags:['1'],indexedDB});
  await h.ready();
  const ready=h.notifications.find(row=>row.event==='ready');
  assert.equal(ready.temporarySave,true);
  assert.equal(ready.temporarySaveVersion,1);
  const read=async()=> (await h.request({command:'read',path:'score.dat'})).bytes;
  assert.deepEqual(await read(),[8]);
  for(const command of ['write','remove']){
    const id=h.send({command,path:'score.dat',bytes:[1,2]});
    await until(()=>h.ack(id),command);
    assert.equal(h.ack(id).ok,false);
    assert.match(h.ack(id).error,/临时存档/);
  }
  await h.request({command:'configure',music:'none',options:{}});
  await h.request({command:'prepare-room'});
  for(const launchSerial of [1,2]){
    await h.request({command:'configure',music:'none',options:{netplayMode:'lan'}});
    await h.request({command:'launch',launchSerial});
    h.Module.FS.writeFile(root+'/score.dat',Uint8Array.of(launchSerial));
    h.Module.runtimeFileChanged();
    h.document.hidden=true;
    h.document.dispatchEvent({type:'visibilitychange'});
    const reply=await h.request({command:'sync'});
    assert.equal(reply.temporarySave,true);
    assert.equal(reply.temporarySaveVersion,1);
    h.document.hidden=false;
    h.document.dispatchEvent({type:'visibilitychange'});
    await h.window.__th08Runtime.stop();
    assert.deepEqual(await read(),[launchSerial]);
  }
  await h.start();
  h.window.dispatchEvent({type:'pagehide'});
  await settle();
  assert.equal(count(h,'mount'),0);
  assert.equal(count(h,'sync'),0);
  assert.equal(count(h,'save'),4);
  assert.deepEqual(h.errors,[]);
});

async function ordinarySaveMount(){
  const h=await harness({ordinary:true,holdInitialization:true});
  const writer=new AbortController(),bindings=[],directions=[];
  h.parent.__eaglerSoloSaveSignalV1=(...args)=>{bindings.push(args);return writer.signal;};
  const {FS,IDBFS}=h.Module;
  let backend;
  FS.analyzePath=path=>({exists:path!=='/savesth08/.migration-v3'});
  FS.mount=(type,options,path)=>{assert.equal(path,'/savesth08');backend=type;};
  FS.syncfs=(populate,done)=>backend.syncfs({},populate,done);
  IDBFS.syncfs=(_,populate,done)=>IDBFS.reconcile(populate?'remote':'local',populate?'local':'remote',done);
  IDBFS.getLocalSet=(_,done)=>done(null,'local');
  IDBFS.getRemoteSet=(_,done)=>done(null,'remote');
  IDBFS.reconcile=(from,to,done)=>{directions.push([from,to]);done();};
  return {h,writer,bindings,directions};
}

for(const phase of ['mount','populate','migration'])test(`ordinary TH08 reports a released writer once during ${phase}`,async()=>{
  const {h,writer,directions}=await ordinarySaveMount();
  if(phase==='mount')writer.abort();
  else h.Module.IDBFS.getRemoteSet=(_,done)=>{
    if(phase==='populate'||directions.length)writer.abort();
    done(null,'remote');
  };
  h.releaseInitialization();
  await until(()=>h.errors.length,'aborted initialization');
  h.send({command:'launch'});
  await settle();
  assert.deepEqual(directions,phase==='migration'?[['remote','local']]:[]);
  assert.deepEqual(h.notifications.map(message=>message.event),['error']);
  assert.match(h.notifications[0].error,/AbortError/);
  assert.equal(h.native.opens,0);
});

test('the ordinary TH08 mount guards migration and rejects writes after the parent releases it',async()=>{
  const {h,writer,bindings,directions}=await ordinarySaveMount();
  const {FS}=h.Module;
  await h.ready();
  assert.deepEqual(directions,[['remote','local'],['local','remote']]);
  assert.deepEqual([...FS.readFile('/savesth08/.migration-v3')],[1]);
  await h.request({command:'write',path:'score.dat',bytes:[9]});
  writer.abort();
  const id=h.send({command:'write',path:'score.dat',bytes:[7]});
  await until(()=>h.ack(id),'rejected stale save');
  assert.equal(h.ack(id).ok,false);
  assert.equal(directions.length,3);
  assert.deepEqual(bindings,[['th08',23]]);
});

test('the primary TH08 runtime retains its writable mount and original replies',async()=>{
  for(const options of [{ordinary:true},{multiplayer:false},{multiplayer:true}]){
    const h=await harness(options);
    await h.ready();
    const ready=h.notifications.find(row=>row.event==='ready');
    assert(!('temporarySave' in ready));
    assert(!('temporarySaveVersion' in ready));
    assert.equal(count(h,'mount'),1);
    await h.request({command:'write',path:'score.dat',bytes:[9]});
    assert.deepEqual((await h.request({command:'read',path:'score.dat'})).bytes,[9]);
    await h.request({command:'remove',path:'score.dat'});
    const reply=await h.request({command:'sync'});
    assert(!('temporarySave' in reply));
    assert.equal(count(h,'sync'),4);
  }
});

test('ambiguous TH08 temporary flags cannot fall back to a writable mount',async()=>{
  for(const [multiplayer,temporaryFlags] of [[false,['1']],[true,['0']],[true,['1','1']],[true,['']]]){
    const h=await harness({multiplayer,temporaryFlags});
    await until(()=>h.errors.length,'reject invalid temporary save');
    assert.match(h.errors[0],/临时存档/);
    assert(!h.notifications.some(row=>row.event==='ready'));
    assert.equal(count(h,'mount'),0);
  }
});

test('unreadable temporary data fails before a writable mount or game startup',async()=>{
  const indexedDB={open(){throw Error('storage denied');}};
  const h=await harness({temporaryFlags:['1'],indexedDB});
  await until(()=>h.errors.length,'snapshot rejection');
  assert.match(h.errors[0],/storage denied/);
  assert(!h.notifications.some(row=>row.event==='ready'));
  assert.equal(h.native.opens,0);
  assert.equal(count(h,'mount'),0);
  assert.equal(count(h,'sync'),0);
});

roomFirstFrame(harness, {netplayMode:'lan'});
lostDisplay('th08', ordinary => harness({ordinary}), until);

for (const ordinary of [true, false]) {
  test((ordinary ? 'ordinary' : 'room') + ' startup checks the loading image before opening the world', async () => {
    for (const lostAt of [0, 1]) {
      const h = await harness({ordinary});
      await h.ready();
      await h.request({command:'configure', music:'none', options:{}});
      let lost = false;
      let now = 0;
      h.context.performance.now = () => now += 20;
      h.canvas.getContext = () => ({isContextLost: () => lost});
      h.core.sdl_draw_loading = advance => {
        if (advance === lostAt) lost = true;
        return 1;
      };
      h.core.sdl_prepare_total = () => 24;
      const launch = h.send({command:ordinary ? 'launch' : 'prepare-room'});
      await until(() => h.ack(launch), 'lost loading image');
      assert.match(h.ack(launch).error, /图形环境/);
      assert.equal(count(h,'start'), 0);
      assert.equal(h.native.initializations, 0);
      assert.ok(!h.notifications.some(e => ['runtime-info','first-frame'].includes(e.event)));
    }
  });
}
