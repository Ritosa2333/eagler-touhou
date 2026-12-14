import createModule from './th075.mjs';
import {createBrowserKeyboard} from './directory-keyboard.mjs';
import {scanCodes} from './keyboard.mjs';
import {attachDisplay} from './display.mjs';
import {gameplayIdentity,openContentBundle} from './content-bundle.mjs';
import {createSaveSync} from './save-sync.mjs';
import {createNativeLocalReplay} from './local-replay-native.mjs';

const game='th075',protocol='eagler-touhou/1',query=new URLSearchParams(location.search);
const epoch=Number(query.get('runtimeEpoch')),validEpoch=Number.isSafeInteger(epoch)&&epoch>0;
const canvas=document.querySelector('canvas'),$=s=>document.querySelector(s);
const build=/*TH075_EAGLER_BUILD*/{version:'development',completeGame:false};
const crashReporter=globalThis.__eaglerCrashReporterV1;
crashReporter?.identify(build);
let net,replayPrompt,showReplaySavePrompt,replayBaseline=new Set();
let core,bundle,launched=false,stopping=false,busy=false,loopId=0,options={},music='none',commands=Promise.resolve(),roomPreview=false;
const createRoomHud=/*TH075_ROOM_HUD*/null;
let localReplay,roomHud;
let escapeSerial=0,stick={x:0,y:0},direct=null,actionButtons=0;
const actionCode=/^Th075Action[0-7]$/;
const keyboard=createBrowserKeyboard({
  hostContext:{protocol,game,epoch,origin:location.origin,ready:keyboardActive,profile:()=>'th075',reset:clearKeyboard},
  accept:code=>!!scanCodes[code]||actionCode.test(code),
  onClear:()=>core?._th075_keys_clear(),
  send(code,down){
    if(code==='KeyR'&&down&&core?._th075_phase()===2){if(net)core._th075_mp_restart();else core._th075_restart();return;}
    const scan=actionCode.test(code)?256+Number(code.at(-1)):scanCodes[code];
    core?._th075_key(scan,+down);
  },
});
const emit=(event,fields={})=>parent.postMessage({protocol,game,epoch,event,...fields},location.origin);
// The common Launcher fits other games to the available 4:3 player area.
// Keep integer scaling only when an older host explicitly requests it.
const updateDisplay=attachDisplay(canvas,()=>options.displayScaleMode==='integer'?'integer':'fit');
const error=()=>core.UTF8ToString(core._th075_error());
const call=(name,types=[],args=[])=>core.ccall('th075_'+name,'number',types,args,{async:true});
const sync=createSaveSync(()=>core);
function clearKeyboard(){keyboard.clear();}
function runtimeInputActive(){return (launched||roomPreview&&options.netplayMode!=='lan')&&!document.hidden&&!stopping;}
function cancelTouch(){core?._eagler_room_hud_cancel_touch?.();direct=null;stick={x:0,y:0};actionButtons=0;core?._th075_touch_cancel();}
function keyboardActive(){return !!core&&runtimeInputActive()&&!replayPrompt&&!net?.spectator;}
const superseded=e=>e?.name==='AbortError'&&e.message==='EAGLER_RUNTIME_SESSION_SUPERSEDED';
const fatal=e=>{
  if(net){globalThis.__eaglerNetplayFailed=true;globalThis.__eaglerNetplayError=e?.message||String(e);globalThis.__eaglerNetplayLanActive=false;}
  ++loopId;
  const message=e?.message||String(e),stack=String(e?.stack||'').slice(0,32768);
  globalThis.__th075LastError={game,error:message,stack};
  console.error('TH075 runtime failure',e);
  crashReporter?.fatal(e);
  $('#error').textContent=message;
  try{core?._th075_loop_pause(1);}catch{}
  emit('error',{error:message,stack});
};
async function idle(){while(busy)await new Promise(resolve=>setTimeout(resolve,5));}
async function save(){await idle();if(launched&&!core._th075_save_scores())throw Error(error());await sync();}
function closeAudio(){const context=core.SDL3?.audioContext,borrowed=parent!==window&&context===parent.__touhouAudioContext;if(borrowed)core.SDL3.audioContext=undefined;try{core._th075_audio_close();}finally{if(borrowed)core.SDL3.audioContext=context;}}
async function stop(){if(stopping)return;stopping=true;roomHud?.close();localReplay?.close();localReplay=undefined;++loopId;try{await idle();core._th075_loop_pause(1);clearKeyboard();cancelTouch();if(net&&!net.spectator&&!core._th075_mp_save_replay())throw Error(error()||'Unable to save TH075 Replay');await save();net?.close();net=null;replayPrompt?.dispose();replayPrompt=null;closeAudio();launched=false;emit('exit',{code:0,status:'success'});}finally{stopping=false;}}
async function completeMultiplayer(){
  if(stopping||replayPrompt)return;
  const session=net;if(!session||session.spectator)return stop();
  ++loopId;await idle();if(stopping||net!==session)return;
  core._th075_loop_pause(1);clearKeyboard();cancelTouch();
  if(!core._th075_mp_save_replay())throw Error(error()||'Unable to save TH075 Replay');
  await save();if(stopping||net!==session)return;
  session.close();net=null;
  replayPrompt=showReplaySavePrompt({core,baseline:replayBaseline,onReturn:()=>void stop().catch(fatal)});
}

export function userPath(value){
  if(typeof value!=='string'||value.includes('\\'))throw Error('Invalid save path');
  const path=value.replace(/^\/savesth075(?:mp)?\//,'').replace(/^\//,'');
  if(!/^(?:score\.dat|config\.dat|replay\/[a-zA-Z0-9_(). -]+\.rep)$/.test(path)||path.includes('..')||path.length>240)throw Error('Invalid save path');
  return path;
}
async function resource(r){
  if(!r||!(/^(?:\/msgothic\.ttc|\/unifont\.otf|\/music\/[a-zA-Z0-9_-]+\.ogg)$/.test(r.path)))throw Error('Invalid resource path');
  const url=new URL(r.url,location.href);
  if(url.origin!==location.origin||!['http:','https:','blob:'].includes(url.protocol))throw Error('Invalid resource origin');
  const response=await fetch(url);if(!response.ok)throw Error('Resource '+r.path+' HTTP '+response.status);
  const bytes=new Uint8Array(await response.arrayBuffer()),expected=r.bytes??r.size;
  if(!bytes.length||bytes.length>64*1024*1024||(expected!=null&&bytes.length!==expected))throw Error('Invalid resource size: '+r.path);
  core.FS.mkdirTree(r.path.slice(0,r.path.lastIndexOf('/'))||'/');core.FS.writeFile(r.path,bytes,{canOwn:true});
  core.resourceFiles.add(r.path.slice(1));emit('transfer',{mode:r.path.startsWith('/music/')?'ogg':'runtime',path:r.path,loaded:bytes.length,total:bytes.length});
}
function applyTouch(){
  const bits=options.touchEnabled?actionButtons:0;
  core._th075_touch_controls(+!!options.touchEnabled,bits&1,bits&2,bits&4,bits&8,0);
  let x=stick.x,y=stick.y;
  if(direct){const scale=Math.min(3,Math.max(1,Number(options.touchSensitivity||100)/100));x=Math.max(-32767,Math.min(32767,(direct.x-direct.startX)*32767*scale/.08));y=Math.max(-32767,Math.min(32767,(direct.y-direct.startY)*32767*scale/.08));}
  core._th075_touch_stick(x,y);
}
function touch(m){
  const sensitivity=(m.controls||m).touchSensitivity;
  if(sensitivity!=null&&!(Number.isFinite(sensitivity)&&sensitivity>=100&&sensitivity<=300))throw Error('Invalid touch sensitivity');
  const t=m.controls||m;actionButtons=Number.isInteger(t.actionButtons)?t.actionButtons&15:0;
  stick={x:Number(t.joystickX)||0,y:Number(t.joystickY)||0};
  if(Number.isFinite(t.touchSensitivity))options.touchSensitivity=Math.max(100,Math.min(300,t.touchSensitivity));
  const serial=t.escapeSerial>>>0;
  if(options.touchEnabled&&serial!==escapeSerial){escapeSerial=serial;keyboard.event({code:'Escape'},true,'touch-pause');setTimeout(()=>keyboard.event({code:'Escape'},false,'touch-pause'),80);}
  applyTouch();
}
function directTouch(m){
  if(m.type==='cancel'){cancelTouch();return;}
  if(!options.touchEnabled||!['down','move','up'].includes(m.type)||![m.id,m.x,m.y].every(Number.isFinite))return;
  if(roomHud?.active&&core._eagler_room_hud_touch(({down:0,move:1,up:2})[m.type],m.id,m.x,m.y))return;
  if(m.type==='down'&&!direct)direct={id:m.id,startX:m.x,startY:m.y,x:m.x,y:m.y};
  else if(direct?.id===m.id){if(m.type==='up')direct=null;else{direct.x=m.x;direct.y=m.y;}}
  applyTouch();
}
function loop(){
  const id=++loopId;let first=true,last=performance.now(),presents=0,ticks=core._th075_frame(),maximum=0;
  const frame=async time=>{
    if((!launched&&!roomPreview)||id!==loopId)return;
    if(document.hidden){requestAnimationFrame(frame);return;}
    busy=true;const start=performance.now();
    try{
      if(!await call('tick',['number'],[time])){if(core._th075_phase()===4){busy=false;await stop();return;}throw Error(error());}
      // The C++ tick commits the shared renderer before returning. Do not use ready as presentation proof.
      if(first){first=false;emit('first-frame');}net?.frame();roomHud?.frame();
      presents++;maximum=Math.max(maximum,performance.now()-start);
      const now=performance.now();
      if(now-last>=1000){const current=core._th075_frame(),pointer=core._th075_audio_statistics();
        if(pointer){const a=core.HEAPU32.subarray(pointer>>>2,(pointer>>>2)+5);emit('audio-health',{ready:!!a[0],queuedFrames:a[1],queuedMs:a[1]*1000/44100,track:a[2],suspended:!!a[3],musicEnabled:!!a[4],backend:'SDL3'});}
        emit('frame-health',{fps:presents*1000/(now-last),simulationFps:Math.max(0,current-ticks)*1000/(now-last),maxGapMs:maximum});last=now;ticks=current;presents=0;maximum=0;}
    }catch(e){fatal(e);return;}finally{busy=false;}
    requestAnimationFrame(frame);
  };requestAnimationFrame(frame);
}

// Share one input owner across the same-origin fast path and postMessage fallback.
function dispatchInput(m){if(net?.spectator&&['keyboard','keyboard-clear','touch-controls','touch-cancel','direct-touch'].includes(m.command))return true;switch(m.command){
  case 'keyboard':if(keyboardActive()&&!roomHud?.ownsKey(m))keyboard.event(m,!!m.down,'hosted');return true;
  case 'keyboard-clear':clearKeyboard();return true;
  case 'touch-controls':if(runtimeInputActive())touch(m);return true;
  case 'touch-cancel':cancelTouch();return true;
  case 'direct-touch':if(runtimeInputActive())directTouch(m);return true;
  default:return false;
}}
if(validEpoch)Object.defineProperty(window,'__eaglerDirectInputBridge',{configurable:true,value:Object.freeze({
  schema:'eagler-touhou/direct-input/1',protocol,game,epoch,origin:location.origin,
  submit(m){
    if(!core||!runtimeInputActive()||!m||m.protocol!==protocol||m.game!==game||m.epoch!==epoch||m.request!=null)return false;
    return dispatchInput(m);
  },
})});
function replayPlayer(){
 if(!localReplay)localReplay=createNativeLocalReplay({
  core:()=>core,module:()=>core,physical:path=>'/save/'+userPath(path),
  stepReplay:async render=>await core.ccall('eagler_replay_step','number',['number'],[+render],{async:true})===1,
  stopLoop:()=>{++loopId;clearKeyboard();cancelTouch();},
  async openReplay(path,stage){
   if(!await core.ccall('eagler_replay_open','number',['string','number'],['/save/'+userPath(path),stage],{async:true}))throw Error(error());
  },
  pauseAudio:paused=>core._th075_loop_pause(+paused),
  onState:playback=>emit('runtime-info',{playback}),onError:fatal,
 });
 return localReplay;
}
async function command(m){if(dispatchInput(m))return {};switch(m.command){
  case 'configure':
    if(launched)throw Error('Cannot configure a running game');
    if(!['ogg','none'].includes(m.music))throw Error('Unsupported TH075 music mode');
    if(m.runtimePack){
      const pack=m.runtimePack,manifest=pack.manifest;
      if(!manifest||manifest.schema!=='eagler-touhou/thcrap-static-pack/1'||manifest.game!==game||manifest.language!==pack.language||!/^lang_[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(pack.language)||!Array.isArray(pack.files)||pack.files.length>256||manifest.files.length!==pack.files.length)throw Error('Invalid TH075 language pack');
      const expected=new Map(manifest.files.map(f=>[f.path,f.bytes])),staged=new Map();
      for(const f of pack.files){
        if(!/^\/thcrap\/th075\/(?:(?:images|text)\/(?:data\/(?:system|character)\/[a-zA-Z0-9_/]+\.(?:dat|sce)|musicroom\.dat)\.bin|images\/base\/data\/system\/replay\.dat\.bin|fonts\/(?:language\.(?:ttf|ttc|otf)|LICENSE\.txt)|localization\/options\.json)$/.test(f.path)||f.path.includes('..')||staged.has(f.path))throw Error('Unsupported TH075 language path');
        const bytes=new Uint8Array(f.bytes);if(!bytes.length||bytes.length>128*1024*1024||expected.get(f.path)!==bytes.length)throw Error('Invalid TH075 language file size');staged.set(f.path,bytes);
      }
      const config=staged.get('/thcrap/th075/localization/options.json');
      if(!config)throw Error('Incomplete TH075 language pack');
      const font=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(config));
      if(font.schema!=='th075-localization/2')throw Error('Update the th075 language pack to use font files');
      if(!['/unifont.otf','/msgothic.ttc'].includes(font.fontFile)&&
          !/^\/thcrap\/th075\/fonts\/language\.(?:ttf|ttc|otf)$/.test(font.fontFile))throw Error('Invalid th075 language font');
      if(font.fontFile.startsWith('/thcrap/')&&!staged.has(font.fontFile))throw Error('Missing th075 language font');
      if(!Array.isArray(font.encoding)||!font.encoding.length||font.encoding.length>65536)throw Error('Invalid th075 language encoding');
      const codes=new Set();
      for(const row of font.encoding){
        if(!Array.isArray(row)||row.length!==2)throw Error('Invalid th075 language encoding');
        const [code,unicode]=row;
        if(!Number.isInteger(code)||code<0||code>65535||codes.has(code)||
            !Number.isInteger(unicode)||unicode<32||unicode>0x10ffff||(unicode>=0xd800&&unicode<=0xdfff))throw Error('Invalid th075 language encoding');
        codes.add(code);
      }
      for(const [path,bytes]of staged){core.FS.mkdirTree(path.slice(0,path.lastIndexOf('/')));core.FS.writeFile(path,bytes);}
      core.th075Language=pack.language;
    }else if(!m.language||m.language==='ja'){
      core.th075Language=null;
    }else if(m.language!==core.th075Language){
      // Binding a prepared room sends new options without resending its language pack.
      throw Error('Missing selected TH075 language pack');
    }
    options={...(m.options||{})};music=m.music;core.gameLanguage='ja';
    for(const r of [...(m.sharedResources||[]),...(m.runtimeResources||[]),...(m.resources||[])])await resource(r);
    core._th075_music_enabled(+(music==='ogg'));cancelTouch();clearKeyboard();updateDisplay();return {};
  case 'resources':for(const r of m.resources||[])await resource(r);return {};
  case 'spectator-playback':
    await idle();
    if(!launched||!net?.spectator)throw Error('Spectator playback is not active');
    return net.playback(m);
  case 'prepare-room':
    if(!build.multiplayer||launched)throw Error('Invalid room preview owner');
    if(!roomPreview){
      if(!await call('initialize',['number'],[options.renderScale===1?1:2]))throw Error(error());
      // The shared room publishes readiness before the signaling run starts.
      // Warm only the native selection atlases here, so a cold on-demand peer
      // cannot join that run after its already-imported opponent's deadline.
      if(!await call('mp_prepare_selection',['number','number'],[0,1])||!await call('room_preview',['number'],[1]))throw Error(error());
      roomPreview=true;$('#loading').textContent='';core._th075_loop_pause(0);loop();
    }
    {const deadline=performance.now()+60000;while(core._th075_scene()!==2||busy){if(stopping||performance.now()>deadline)throw Error('Native title preview timeout');await new Promise(requestAnimationFrame);}}return {presented:true};
  case 'launch':
    if(launched)return {};
    if(build.multiplayer&&options.netplayMode!=='lan'&&!options.replayViewer)throw Error('Launch TH075 multiplayer from its shared room');
    if(roomPreview){++loopId;await idle();core._th075_loop_pause(1);if(!await call('room_preview',['number'],[0]))throw Error(error());roomPreview=false;}
    core._th075_music_enabled(+(music==='ogg'));
    if(!await call('initialize',['number'],[options.renderScale===1?1:2]))throw Error(error());
    if(build.multiplayer&&options.netplayMode==='lan'){
      const multiplayer=await import('./multiplayer.mjs');
      showReplaySavePrompt=multiplayer.showReplaySavePrompt;
      replayBaseline=new Set(core.FS.readdir('/save/replay'));
      net=new multiplayer.Multiplayer({core,options,build,emit,onError:fatal,
        onFinished:()=>void completeMultiplayer().catch(fatal),onReplaySaved:()=>void save().catch(fatal),isBusy:()=>busy});
      await net.connect();
    }
    else if(build.multiplayer&&options.replayViewer){if(!await call('mp_replay_viewer'))throw Error(error());}
    launched=true;$('#loading').textContent='';updateDisplay();core._th075_loop_pause(0);
    emit('runtime-info',{renderer:'SDL3 / WebGL2 / C++',...build});loop();return {};
  case 'playback':
    if(m.action!=='inspect'&&(!launched||!options.replayViewer))throw Error('Open the shared Replay workspace first');
    if(m.action==='open')await idle();
    return replayPlayer().command(m);
  case 'sync':await save();return {};
  case 'exit':await stop();return {};
  case 'list':{const files=[];for(const directory of ['','/replay'])for(const name of core.FS.readdir('/save'+directory)){const path=(directory+'/'+name).slice(1);try{userPath(path);}catch{continue;}const stat=core.FS.stat('/save/'+path);if(core.FS.isFile(stat.mode))files.push({path,size:stat.size});}return {files};}
  case 'read':return {bytes:Array.from(core.FS.readFile('/save/'+userPath(m.path)))};
  case 'write':{
    if(launched)throw Error('Exit the game before importing saves');
    const path=userPath(m.path),bytes=new Uint8Array(m.bytes||[]);
    if(!bytes.length||bytes.length>64*1024*1024)throw Error('Invalid user file size');
    const pointer=core._malloc(bytes.length);if(!pointer)throw Error('File allocation failed');
    let valid;try{core.HEAPU8.set(bytes,pointer);valid=core._th075_validate_file(path==='score.dat'?0:path==='config.dat'?2:1,pointer,bytes.length);}finally{core._free(pointer);}
    if(!valid)throw Error('Invalid TH075 save/config/Replay');
    core.FS.writeFile('/save/'+path,bytes);await sync();return {};
  }
  case 'remove':if(launched)throw Error('Exit the game before removing saves');core.FS.unlink('/save/'+userPath(m.path));await sync();return {};
  default:throw Error('Unsupported Runtime command');
}}
window.addEventListener('message',event=>{
  const m=event.data;
  if(event.source!==parent||event.origin!==location.origin||m?.protocol!==protocol||m.game!==game||!validEpoch||m.epoch!==epoch||typeof m.command!=='string')return;
  commands=commands.then(async()=>{
    if(await initialized===false)return;
    try {
      const result=await command(m);
      if(typeof m.request==='string')emit(undefined,{request:m.request,ok:true,...result});
    } catch(e) {
      if(typeof m.request==='string'){
        if(!launched&&!superseded(e)&&(m.command==='launch'||m.command==='prepare-room'||m.command==='configure'))crashReporter?.fatal(e,{source:'runtime-'+m.command});
        emit(undefined,{request:m.request,ok:false,error:String(e),errno:e?.errno});
      }else if(!superseded(e))fatal(e);
    }
  }).catch(fatal);
});
for(const type of ['keydown','keyup'])window.addEventListener(type,event=>{
  const down=type==='keydown';
  if(!keyboardActive()||roomHud?.ownsKey(event)||(down&&(event.altKey||event.metaKey)))return;
  if(keyboard.mapped()){
    if(keyboard.mapNative(event,down)){event.preventDefault();event.stopImmediatePropagation();}
  }else if(keyboard.event(event,down)){event.preventDefault();event.stopPropagation();}
},{capture:true});
window.addEventListener('blur',()=>{clearKeyboard();cancelTouch();});
document.addEventListener('visibilitychange',()=>{clearKeyboard();cancelTouch();if(launched){core._th075_loop_pause(+document.hidden);if(document.hidden)void save().catch(fatal);}});
window.addEventListener('pagehide',()=>{++loopId;clearKeyboard();cancelTouch();core?._th075_loop_pause(1);if(core)void save().catch(()=>{});});
for(const type of ['pointerdown','keydown'])window.addEventListener(type,()=>core?.SDL3?.audioContext?.resume().catch(()=>{}),{capture:true});
canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();fatal(Error('WebGL context lost; restart the game.'));});
setInterval(()=>{if(launched&&!busy&&!document.hidden)void save().catch(fatal);},30000);
const initialized=(async()=>{
  if(!validEpoch||parent===window||parent.location.origin!==location.origin)throw Error('Launch TH075 through eagler-touhou');
  if(query.get('managedData')!=='1'||typeof parent.__eaglerPrepareManagedRuntimeDataV1!=='function')throw Error('Launch TH075 through eagler-touhou');
  const {buffer,blob,th075Resources}=await parent.__eaglerPrepareManagedRuntimeDataV1({game,generation:query.get('gameGeneration'),epoch,preferBlob:true,th075Resources:1});
  bundle=th075Resources??await openContentBundle(blob??buffer);
  core=await createModule({canvas,th075OnDemandAssets:true,eaglerProgressiveMusic:true,resourceFiles:new Set(bundle.paths.map(path=>path.slice(1))),
    async readAsset(path){
      if(path.startsWith('/music/')&&path.endsWith('.ogg')){
        try{return core.FS.readFile(path).buffer;}catch{if(!th075Resources)throw Error('Music must be installed through Package Store');}
      }
      const read=async signal=>{const bytes=await bundle.read(path,signal);return bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);};
      if(!th075Resources||!core.th075BattleLoadDeadline)return read();
      const remaining=core.th075BattleLoadDeadline-performance.now();
      if(remaining<=0)throw Error('TH075 battle assets did not finish loading in time');
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),remaining);
      try{return await read(controller.signal);}finally{clearTimeout(timer);}
    },
    onAbort:reason=>crashReporter?.fatal(new Error(String(reason)),{source:'wasm-abort'}),
    printErr:console.error,onAssetLoading(path,on){$('#loading').textContent=on?'正在准备场景…':'';},
    onAssetError(path,message){console.error('TH075 asset read failed',path,message);}});
  roomHud=createRoomHud?.({module:core,versus:true,clearKeys:clearKeyboard,onReturn:()=>void stop().catch(fatal)});
  if(roomHud)window.__eaglerRoomHud=roomHud;
  let identity;
  core.th075ContentIdentity = () => bundle.gameplayIdentity ?? (identity ??= gameplayIdentity(bundle.paths, bundle.read)
    .catch(error => {identity = undefined; throw error;}));
  core.SDL3=core.SDL3||{};if(parent.__touhouAudioContext)core.SDL3.audioContext=parent.__touhouAudioContext;
  crashReporter?.bindCore(core,{hookAbort:false,context:()=>({
    language:core.th075Language||'ja',music,roomPreview,
    role:options.netplaySpectator===true?'spectator':options.netplayMode==='lan'?'player':options.replayViewer?'replay':'local',
    player:options.netplayPlayer,playerCount:options.netplayPlayerCount,adonisMode:options.netplayAdonisMode,
    inputDelay:options.netplayInputDelay,inputDelayAuto:options.netplayInputDelayAuto,predictionLimit:options.netplayPredictionLimit,
  })});
  window.Module=core;window.FS=core.FS;core.resetBrowserKeyboard=()=>keyboard.clear();
  const saveRoot=build.multiplayer?'/savesth075mp':'/savesth075';
  core.FS.mkdirTree(saveRoot);core.FS.mount(core.IDBFS,{},saveRoot);await sync(true);
  core.FS.mkdirTree(saveRoot+'/replay');core.FS.symlink(saveRoot,'/save');
  const mapping=await fetch('./fonts/cp932.bin');
  if(!mapping.ok)throw Error('CP932 map HTTP '+mapping.status);
  const cp932=new Uint8Array(await mapping.arrayBuffer());
  if(cp932.length!==131072)throw Error('Invalid CP932 mapping size');
  core.FS.mkdirTree('/fonts');core.FS.writeFile('/fonts/cp932.bin',cp932);
  core.FS.mkdirTree('/music');core.FS.writeFile('/music/catalog.bin',await bundle.read('/music/catalog.bin'));
  emit('ready',{roomPreview:build.multiplayer===true});
})().catch(e=>{if(superseded(e))return false;fatal(e);throw e;});
