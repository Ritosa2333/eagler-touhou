// th16 启动器壳：eagler-touhou/1 协议（与 ports/th20 同一传输层）。游戏构造、输入、计时、绘制、文字与声音都在 C++。
//   数据：启动器经 __eaglerPrepareManagedRuntimeDataV1 交付 th16.dat → MEMFS /game/th16.dat；resources.json 列出 OGG 与共享字体
//   多人录像按 jp / chs 分目录挂载到 /savesth16mp。
//   输入：启动器托管键（keyboard 命令 / 页面 keydown）→ sdl_key(DOM code)；触屏按钮 → sdl_touch_controls
import {createBrowserKeyboard} from './directory-keyboard.mjs';
import {createNativeLocalReplay,listLocalReplayFiles} from './local-replay-native.mjs';
import createModule from './th16-sdl.mjs';
import {bindOutsideTouches,normalizeOptions,applyTouchOptions,touchControls,suspendRuntimeAudio,resumeRuntimeAudio,directTouch,ensureSharedFontAlias,mountLanguagePack,installResources as installHostResources,observeMusicWrites,mountManagedData,isSupersededRuntimeError} from './eagler-host.mjs';
// BEGIN GENERATED SPECTATOR PLAYBACK
// Generated from eagler-common/browser/spectator-playback.mjs.
// Native playback owns every cursor and restore. The shell only transports
// authenticated Launcher commands and publishes native reports.
function createSpectatorPlaybackBridge({active,memory,state,control,allocate,deallocate,emit,
  replay=()=>globalThis.__eaglerPeerTransport?.spectatorReplay,
  complete,
  schedule=globalThis.setInterval,cancel=globalThis.clearInterval}) {
  let timer=null,last=null,menuSession=null;
  const clear=()=>{if(last){last=null;emit('runtime-info',{spectatorPlayback:null});}};
  const closeMenu=()=>{if(menuSession){menuSession=null;globalThis.__eaglerSpectatorMenu=false;emit('runtime-info',{spectatorMenu:false});}};
  function poll() {
    if(!active()){closeMenu();clear();return null;}
    const file=replay();
    if(menuSession){clear();return null;}
    try {
      const pointer=state();
      if(!pointer){clear();return null;}
      const heap=memory();
      if(!(heap instanceof Uint8Array)||!Number.isInteger(pointer)||pointer<1||pointer>=heap.length)
        throw Error('Invalid native spectator report address');
      const limit=Math.min(heap.length,pointer+131072);let end=pointer;
      while(end<limit&&heap[end])++end;
      if(end===limit)throw Error('Native spectator report exceeds its bound');
      const report=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(heap.subarray(pointer,end)));
      if(report?.version!==1||typeof report.run!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(report.run)||
         !Number.isInteger(report.revision)||report.revision<1||report.revision>0xfffffffe||
         !Array.isArray(report.nodes)||report.nodes.length>512)throw Error('Invalid native spectator report');
      if(complete&&!menuSession&&report.ended&&!report.paused&&!report.seeking&&report.position>=report.received&&
         report.run.startsWith('s'+file?.session+'_')&&file?.bytes instanceof Uint8Array){
        const pointer=allocate(file.bytes.length);
        if(!Number.isInteger(pointer)||pointer<1)throw Error('Spectator result allocation failed');
        try{const heap=memory();if(pointer>heap.length-file.bytes.length)throw Error('Invalid spectator result allocation');heap.set(file.bytes,pointer);
          if(complete(pointer,file.bytes.length)){menuSession=file.session;globalThis.__eaglerSpectatorMenu=true;emit('runtime-info',{spectatorMenu:true});}
        }finally{deallocate(pointer);}
        if(menuSession){clear();return null;}
      }
      if(last?.run===report.run&&(report.revision<=last.revision||report.received<last.received))return last;
      last=report;emit('runtime-info',{spectatorPlayback:report});return report;
    } catch(error) {
      clear();return null;
    }
  }
  function command(message) {
    if(!active())throw Error('Spectator playback is not active');
    if(typeof message?.run!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(message.run)||
       !['pause','play','seek','live'].includes(message.action)||
       (message.action==='seek'&&(!Number.isInteger(message.frame)||message.frame<0||message.frame>0xfffffffe)))
      throw Error('Invalid spectator playback command');
    const report=poll();
    if(!report||message.run!==report.run)throw Error('Spectator playback run has changed');
    if(message.action==='seek'&&(message.frame<report.min||message.frame>report.edge))
      throw Error('Spectator seek is outside received history');
    // Keep terminators as zero bytes. The classic inline HTML optimizer can
    // turn a JS NUL escape into a literal NUL, which HTML replaces by U+FFFD.
    const run=new TextEncoder().encode(message.run),action=new TextEncoder().encode(message.action);
    const actionOffset=run.length+1,bytes=new Uint8Array(actionOffset+action.length+1);
    bytes.set(run);bytes.set(action,actionOffset);
    const pointer=allocate(bytes.length);
    if(!Number.isInteger(pointer)||pointer<1)throw Error('Spectator command allocation failed');
    try {
      const heap=memory();
      if(pointer>heap.length-bytes.length)throw Error('Invalid spectator command allocation');
      heap.set(bytes,pointer);
      if(!control(pointer,pointer+actionOffset,message.action==='seek'?message.frame:0))
        throw Error('Spectator playback command could not be applied');
    } finally {deallocate(pointer);}
    poll();return {};
  }
  return Object.freeze({poll,command,
    start(){if(timer===null)timer=schedule(poll,250);poll();},
    stop(){if(timer!==null)cancel(timer);timer=null;closeMenu();clear();},
  });
}
// END GENERATED SPECTATOR PLAYBACK
const protocol='eagler-touhou/1',game='th16',query=new URLSearchParams(location.search),canvas=document.querySelector('canvas');
const epoch=Number(query.get('runtimeEpoch'));
const validEpoch=Number.isSafeInteger(epoch)&&epoch>0;
let roomPreview=false,launchSerial=0;
const emit=(event,fields={})=>parent.postMessage({protocol,game,epoch,event,...((event==='first-frame'||event==='room-menu')?{launchSerial}:{}),...fields},location.origin);
let Module,core,app=0,launched=false,first=false,closing=false,language=query.get('language')||'ja',options={},music=true;
let languageFiles=[];
const foreground=()=>!!core&&(launched||roomPreview)&&!document.hidden&&!closing;
const inputActive=()=>foreground()&&(!roomPreview||options.netplayMode!=='lan');
const keyboard=createBrowserKeyboard({hostContext:{protocol,game,epoch,origin:location.origin,ready:inputActive,reset:clearKeyboard},
 send(code,down){if(!core)return;cstring(code,p=>core.sdl_key(p,+down));},
});
function clearKeyboard(){keyboard.clear();core?.sdl_keys_clear();}
let frames=0,lastHealth=0,lastFrame=0,maxGap=0,lastPresented=0,saveTimer=null;
const cancelTouches=bindOutsideTouches(document,canvas,()=>core,()=>inputActive()&&options.touchEnabled);
const error=reason=>{const message=reason?.stack||String(reason);document.querySelector('#error').textContent=message;emit('error',{message,error:message});console.error(reason);};
const u32=(ptr,count)=>new Uint32Array(core.memory.buffer,ptr,count);
const cstring=(text,fn)=>{const bytes=new TextEncoder().encode(text+'\0'),p=core.graphics_allocate(bytes.length);try{new Uint8Array(core.memory.buffer,p,bytes.length).set(bytes);return fn(p);}finally{core.graphics_free(p);}};
const saveRoot='/savesth16mp';
const root=()=>saveRoot+(language==='lang_zh-hans'?'/chs':'/jp');
let storageSync=Promise.resolve();
const sync=populate=>{const current=storageSync.then(()=>new Promise((resolve,reject)=>Module.FS.syncfs(populate,e=>e?reject(e):resolve())));storageSync=current.catch(()=>{});return current;};
function relativeSave(path){
 if(typeof path!=='string'||path.length>200)throw Error('Invalid save path');
 path=path.replaceAll('\\','/');
 if(path.startsWith(saveRoot+'/'))path=path.slice(saveRoot.length+1).replace(/^(?:jp|chs)\//,'');
 else path=path.replace(/^\//,'');
 const valid=/^replay\/(?:[^./\\\x00-\x1f][^/\\\x00-\x1f]{0,127}\/)?th16mp_(?:\d{2}|ud[a-f0-9]{4})\.rpyx?$/i;
 if(!valid.test(path))throw Error('Invalid save path: '+path);
 return path;
}
async function mountData(){await mountManagedData(Module,{game,parentWindow:parent,query,emit});}
async function installResources(resources=[]){return installHostResources(Module,resources,{game,emit});}
// 0x459240 文字：CP932 → Unicode 表由浏览器 Shift_JIS 解码器生成（FontPainter 读 /fonts/cp932.bin，131072 字节）
function installCodePage(){
 const decoder=new TextDecoder('shift_jis'),mapping=new Uint16Array(65536);
 for(let n=0;n<65536;++n){const v=decoder.decode(n<256?Uint8Array.of(n):Uint8Array.of(n>>8,n&255));mapping[n]=v.length===1&&v!=='\ufffd'?v.charCodeAt(0):0x30fb;}
 Module.FS.mkdirTree('/fonts');Module.FS.writeFile('/fonts/cp932.bin',new Uint8Array(mapping.buffer));
}
function applyOptions(){applyTouchOptions(core,options);}
function status(){return Array.from(new Int32Array(core.memory.buffer,core.sdl_game_status(),10));}
async function save(){
 const saved=!app||core.application_save(app);
 await sync(false);
 if(!saved)throw Error(roomPreview?'th16 房间设置保存失败':'th16 多人录像保存失败，请检查剩余槽位和存储空间');
}
async function resumeForegroundAudio(forcePause=false){
 if(!foreground())return false;
 if(localReplay)return Module.SDL3?.audioContext?.resume().catch(()=>{});
 if(forcePause)core.sdl_loop_pause(1);
 return resumeRuntimeAudio(Module,core,foreground);
}
async function stop(){
 if(closing||!launched)return;
 closing=true;clearKeyboard();cancelTouches();localReplay?.close();localReplay=null;core.sdl_loop_stop();
 try{await save();}
 finally{closeGame();launched=false;closing=false;}
 if(options.netplayMode==='lan'){showRoom();emit('room-menu');return;}
 emit('exit',{code:0,status:'success'});
}
async function runtimeBuild(){
 const manifest=await(await fetch('./manifest.json')).json(),build=manifest.execution?.sha256;
 if(manifest.product!=='th16mp'||manifest.features?.multiplayer!==true||!/^[a-f\d]{64}$/i.test(build??''))throw Error('th16 多人运行包身份无效');
 return Array.from({length:4},(_,i)=>parseInt(build.slice(i*8,i*8+8),16));
}
function withBytes(bytes,callback){
 const pointer=core.graphics_allocate(bytes.byteLength);
 if(!pointer)throw Error('录像内存不足');
 try{Module.HEAPU8.set(bytes,pointer);return callback(pointer,bytes.byteLength);}
 finally{core.graphics_free(pointer);}
}
function cancelAudioCallback(){
 const node=Module.SDL3?.audio_playback?.scriptProcessorNode;
 if(node)node.onaudioprocess=null;
}
function closeGame(){
 spectatorPlayback.stop();cancelAudioCallback();core.sdl_game_close();app=0;
}
function openGame(renderScale){
 app=core.sdl_game_open(language==='lang_zh-hans'?1:0,Date.now()&65535,renderScale);
 if(!app)throw Error('C++ game initialization failed: '+Module.UTF8ToString(core.th16_error()));
 core.sdl_music_enabled(music);applyOptions();
}
let localReplay=null,replayAudioPaused=true;
function createReplayViewer(renderScale){
 const physical=path=>root()+'/'+relativeSave(path);
 let seeking=false,rate=1,build;
 return createNativeLocalReplay({
  core:()=>core,module:()=>Module,physical,
  stopLoop:()=>{clearKeyboard();core.sdl_loop_stop();},
  pauseAudio:paused=>{replayAudioPaused=paused;core.sdl_loop_pause(+paused);},
  waitForAudio:false,
  async openReplay(path,stage){
   build??=new Uint32Array(await runtimeBuild());
   const bytes=Module.FS.readFile(physical(path));
   cancelAudioCallback();
   const ready=withBytes(new Uint8Array(build.buffer),identity=>withBytes(bytes,(pointer,size)=>
    core.th16_mp_replay_load(pointer,size,identity,stage)));
   if(!ready){closeGame();throw Error('多人录像无法读取，请使用录制时的 th16 多人运行包');}
   openGame(renderScale);
  },
  replayState(){
   const [frame,total,ended,stage,startStage,bootstrapTarget]=u32(core.eagler_replay_state(),6);
   return {frame,total,ended:!!ended,stage,startStage,bootstrapTarget};
  },
  onState(playback){
   if(playback){
    if((seeking&&!playback.seeking)||rate!==playback.rate)core.eagler_replay_audio_sync();
    seeking=playback.seeking;rate=playback.rate;
   }
   emit('runtime-info',{playback});
  },onError:error,
 });
}
async function openRoom(){
 if(options.netplayMode!=='lan'||!options.netplayUrl)throw Error('请先加入 th16 房间');
 const {netplayPlayerCount:count,netplaySeed:seed,netplayDifficulty:difficulty,netplayLoadouts:loadouts,netplayInputDelay:delay=0}=options;
 const spectator=options.netplaySpectator===true,seat=spectator?0:options.netplayPlayer,viewer=spectator?options.netplaySpectatorId:'';
 const relay=new URL(options.netplayUrl),room=relay.searchParams.get('room'),run=relay.searchParams.get('run');
 const inRange=(value,limit)=>Number.isInteger(value)&&value>=0&&value<=limit;
 const {netplayAdonisMode:mode=0,netplayChallengeMode:challenge=false,netplayChallengeKeepBullets:keep=false}=options;
 const {netplayPrivateSeasonItems:privateSeasonItems=true}=options;
 const limit=mode===0?12:0;
 if(![0,1].includes(mode)||options.netplayInputDelayAuto||mode===0&&delay!==0||
    typeof challenge!=='boolean'||typeof keep!=='boolean'||keep&&!challenge||typeof privateSeasonItems!=='boolean'||
    (options.netplayPredictionLimit!==undefined&&options.netplayPredictionLimit!==limit)||options.replayPath||options.thpracEnabled||
    !['ws:','wss:'].includes(relay.protocol)||relay.username||relay.password||relay.hash||
    !room?.startsWith('th16mp-')||!/^[1-9]\d*$/.test(run??'')||![2,3].includes(count)||
    !inRange(seat,count-1)||!inRange(seed,65535)||!inRange(difficulty,4)||!inRange(delay,9)||
    !Array.isArray(loadouts)||loadouts.length!==count||loadouts.some(pilot=>!inRange(pilot?.character,3)||!inRange(pilot?.shot,3))||
    spectator&&(typeof viewer!=='string'||!viewer))throw Error('th16 房间配置无效');
 const build=await runtimeBuild();
 const digest=async value=>new DataView(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)));
 const pairs=loadouts.flatMap(pilot=>[pilot.character,pilot.shot]);
 const session=await digest(`th16mp:${room}:${run}`),gameplay=await digest(JSON.stringify([build,count,difficulty,delay,limit,challenge,keep,privateSeasonItems,...pairs]));
 const words=[count,seat,difficulty,seed,delay,session.getUint32(0,true),session.getUint32(4,true)||1,gameplay.getUint32(0,true)||1,...pairs];
 const params=core.graphics_allocate(20*4);
 if(!params)throw Error('th16 房间内存不足');
 try{
  const values=u32(params,20);values.fill(0);values.set(words);values.set(build,14);
  values[18]=limit;values[19]=Number(challenge)+2*Number(keep)+4*Number(privateSeasonItems);
  if(!cstring(relay.href,url=>cstring(viewer,id=>core.th16_room_open(params,20,url,id))))throw Error('th16 房间连接失败');
 }finally{core.graphics_free(params);}
 globalThis.__eaglerNetplayLanActive=true;globalThis.__eaglerNetplaySpectator=spectator;
 globalThis.__eaglerNetplayInputDelayFrames=delay;globalThis.__eaglerNetplayAdonisMode=mode;
}
const spectatorPlayback=createSpectatorPlaybackBridge({
 active:()=>launched&&options.netplaySpectator===true,
 memory:()=>Module.HEAPU8,state:()=>core.th16_spectator_state(),
 control:(run,action,frame)=>core.th16_spectator_control(run,action,frame),
 allocate:n=>core.graphics_allocate(n),deallocate:p=>core.graphics_free(p),emit,
});
function reportRoom(){
 if(options.netplayMode!=='lan'||options.netplaySpectator)return;
 const p=core.th16_room_rollback();
 if(!p)return;
 const [frame,confirmed,corrections,replayedFrames]=u32(p,4);
 globalThis.__eaglerNetplayLanFrame=frame;globalThis.__eaglerNetplayLanConfirmed=confirmed;
 globalThis.__eaglerNetplayLanRollback=corrections;globalThis.__eaglerNetplayLanResimulated=replayedFrames;
 globalThis.__eaglerNetplayRollback={enabled:globalThis.__eaglerNetplayAdonisMode===0,corrections,replayedFrames};
}
const gameScale=()=>[options.renderScale,Number(query.get('renderScale'))].find(scale=>scale===1||scale===2)??2;
function prepareResources(){
 ensureSharedFontAlias(Module);installCodePage();
 core.sdl_ogg_decode_mode(options.oggDecodeMode==='full');
}
function startLoop(){
 first=false;lastPresented=0;lastHealth=performance.now();lastFrame=0;frames=0;maxGap=0;
 core.sdl_loop_start(app);
 if(document.hidden)core.sdl_loop_pause(1);else void resumeForegroundAudio();
}
function showRoom(){
 globalThis.__eaglerNetplayLanActive=false;globalThis.__eaglerNetplaySpectator=false;
 if(!roomPreview){
  openGame(gameScale());
  if(!core.th16_room_preview()){
   const reason=Module.UTF8ToString(core.th16_error());closeGame();
   throw Error(reason||'th16 房间标题加载失败');
  }
  roomPreview=true;startLoop();
 }
 return {presented:true};
}
async function launch(serial=0){
 if(launched)return;
 launchSerial=Number(serial)||0;clearKeyboard();cancelTouches();
 if(roomPreview){
  await save();
  closeGame();roomPreview=false;
 }else prepareResources();
 const renderScale=gameScale();
 if(options.multiplayerPreflight===true){
  if(!core.th16_room_open||options.netplayMode||options.netplayUrl||options.replayViewer||options.replayPath)throw Error('th16 联机预检配置冲突');
 }else if(options.replayViewer===true){
  if(options.netplayMode==='lan'||options.netplayUrl||options.thpracEnabled)throw Error('多人录像不能启动联机或练习模式');
  localReplay=createReplayViewer(renderScale);
  launched=true;first=true;emit('first-frame');return;
 }else await openRoom();
 openGame(renderScale);launched=true;
 if(options.netplaySpectator)spectatorPlayback.start();
 canvas.focus({preventScroll:true});startLoop();
 emit('runtime-info',{renderer:'SDL3 / WebGL2 / C++',architecture:'eagler-touhou/1',version:'1.0.0-sdl3'});
}
async function command(message){
 switch(message.command){
 case 'configure':
  if(launched)throw Error('Cannot configure a running game');
  if(!['ogg','none'].includes(message.music))throw Error('Invalid music mode');
  if(roomPreview&&((message.language||'ja')!==language||message.runtimePack))throw Error('请重新加载游戏以切换语言');
  if(!roomPreview&&message.language&&message.language!=='ja'&&!message.runtimePack)throw Error('Missing TH16 language pack');
  await installResources(message.sharedResources);
  await installResources(message.runtimeResources);
  await installResources(message.resources);
  if(!roomPreview){
   languageFiles=mountLanguagePack(Module.FS,message.runtimePack,message.language,languageFiles);
   language=message.language||'ja';
  }
  options=normalizeOptions(message.options);
  Module.touhouMusicMode=message.music;
  Module.eaglerOptions=options;
  music=message.music!=='none';
  core.sdl_music_enabled(music);
  applyOptions();
  return {};
 case 'prepare-room':
  if(!Module.touhouMusicMode||launched||options.netplayMode==='lan'||options.replayViewer)throw Error('请先配置多人游戏');
  if(!roomPreview)prepareResources();
  return showRoom();
 case 'return-room':
  if(!roomPreview&&(!launched||localReplay))throw Error('请先进入 th16 房间');
  clearKeyboard();cancelTouches();
  if(launched){closeGame();launched=false;}
  return showRoom();
 case 'resources':await installResources(message.resources);return {};
 case 'keyboard':if(inputActive())keyboard.event(message,!!message.down,'hosted');return {};
 case 'keyboard-clear':clearKeyboard();return {};
 case 'touch-cancel':cancelTouches();return {};
 case 'direct-touch':if(inputActive())directTouch(core,canvas,message,{width:innerWidth,height:innerHeight});return {};
 case 'touch-controls':{
  if(inputActive()&&options.touchEnabled)touchControls(core,options,message);
  const controls=message.controls??message;
  Module.eaglerControls={...controls,
   thpracMobilePanelsEnabled:options.thpracEnabled===true&&controls.thpracMobilePanelsEnabled===true,
   thpracMobilePanelsVisible:options.thpracEnabled===true&&controls.thpracMobilePanelsVisible===true};
  return {};
 }
 case 'thprac-mouse':{
  if(options.thpracEnabled&&['down','move','up'].includes(message.type)&&
     [message.x,message.y].every(Number.isFinite))practicePointer(message.type,message.x,message.y);
  return {};
 }
 case 'launch':await launch(message.launchSerial);return {};
 case 'spectator-playback':return spectatorPlayback.command(message);
 case 'playback':
  if(!launched||!localReplay)throw Error('请先打开 th16 多人录像管理器');
  return localReplay.command(message);
 case 'sync':await save();return {};
 case 'list':return {files:listLocalReplayFiles(Module.FS,root(),relativeSave)};
 case 'read':{const path=relativeSave(message.path);return {bytes:Array.from(Module.FS.readFile(root()+'/'+path))};}
 case 'write':
 case 'remove':{
  if(launched&&!localReplay)throw Error('请先退出联机游戏');
  const file=root()+'/'+relativeSave(message.path);
  if(message.command==='remove')Module.FS.unlink(file);
  else{
   if(!Array.isArray(message.bytes)||message.bytes.length>16*1024*1024||message.bytes.some(b=>!Number.isInteger(b)||b<0||b>255))throw Error('Invalid save bytes');
   const bytes=new Uint8Array(message.bytes);
   if(!withBytes(bytes,(p,size)=>core.eagler_replay_inspect(p,size)))throw Error('无效的 th16 多人录像');
   Module.FS.mkdirTree(file.slice(0,file.lastIndexOf('/')));
   Module.FS.writeFile(file,bytes);
  }
  await sync(false);return {};
 }
 default:throw Error('Unsupported runtime command: '+message.command);
 }
}
function practicePointer(type,x,y){
 const rect=canvas.getBoundingClientRect();
 if(rect.width<=0||rect.height<=0)return;
 core.th16_thprac_mouse(type==='down'?1:type==='up'?2:0,(x-rect.left)*640/rect.width,(y-rect.top)*480/rect.height);
}
for(const [event,type] of [['pointerdown','down'],['pointermove','move'],['pointerup','up'],['pointercancel','up']]){
 canvas.addEventListener(event,e=>{
  if(!inputActive())return;
  if(e.pointerType==='touch'){
   if(!options.touchEnabled&&!options.thpracEnabled)return;
   if(e.type==='pointercancel'){core.sdl_touch_cancel();return;}
   const rect=canvas.getBoundingClientRect();
   if(rect.width<=0||rect.height<=0)return;
   if(e.type==='pointerdown')canvas.setPointerCapture?.(e.pointerId);
   core.sdl_touch(type==='down'?0:type==='up'?2:1,e.pointerId,(e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height);
  }else if(options.thpracEnabled&&(e.button===0||type==='move'))practicePointer(type,e.clientX,e.clientY);
 });
}
canvas.addEventListener('wheel',event=>{
 if(!launched||!options.thpracEnabled)return;
 practicePointer('move',event.clientX,event.clientY);
 if(event.deltaY)core.th16_thprac_scroll(-Math.sign(event.deltaY));
 event.preventDefault();
},{passive:false});
let queue=Promise.resolve();
async function dispatchCommand(m){
 try{const result=await command(m);if(typeof m.request==='string')parent.postMessage({protocol,game,epoch,request:m.request,ok:true,...result},location.origin);}
 catch(e){if(typeof m.request==='string')parent.postMessage({protocol,game,epoch,request:m.request,ok:false,error:String(e),errno:e?.errno},location.origin);else error(e);}
}
window.addEventListener('message',event=>{const m=event.data;if(!validEpoch||event.source!==parent||event.origin!==location.origin||m?.protocol!==protocol||m.game!==game||m.epoch!==epoch||typeof m.command!=='string')return;
 if(m.command==='keyboard'||m.command==='keyboard-clear'){void dispatchCommand(m);return;}
 queue=queue.then(async()=>{if(await initialized===false)return;await dispatchCommand(m);}).catch(error);
});
document.addEventListener('visibilitychange',()=>{
 if(!core||!(launched||roomPreview))return;
 clearKeyboard();cancelTouches();
 if(localReplay){core.sdl_loop_pause(+(document.hidden||replayAudioPaused));return;}
 if(document.hidden){suspendRuntimeAudio(Module,core);queue=queue.then(save).catch(error);}
 else void resumeForegroundAudio(true);
});
window.addEventListener('blur',()=>{if(core){clearKeyboard();cancelTouches();}});
window.addEventListener('pagehide',()=>{clearKeyboard();cancelTouches();if(core&&(launched||roomPreview)){suspendRuntimeAudio(Module,core);void save().catch(console.error);}});
window.addEventListener('pageshow',()=>{if(foreground())void resumeForegroundAudio(true);});
canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();clearKeyboard();core?.sdl_loop_pause(1);error('图形环境已失效，请退出后重新开始。');});
for(const name of ['pointerdown','keydown'])window.addEventListener(name,()=>{if(Module?.SDL3?.audioContext?.state!=='running')void resumeForegroundAudio(true);},{capture:true});
for(const name of ['keydown','keyup'])window.addEventListener(name,event=>{
 if(!inputActive())return;
 if(keyboard.mapNative(event,name==='keydown')){event.preventDefault();event.stopImmediatePropagation();return;}
 if(keyboard.mapped())return;
 if(keyboard.event(event,name==='keydown')&&options.thpracEnabled&&
  /^(?:F(?:[1-9]|1[0-2])|Tab|Backspace|KeyU)$/.test(event.code))event.preventDefault();
},{capture:true});
const initialized=(async()=>{
 let audioContext;try{audioContext=parent.__touhouAudioContext;}catch{}
 Module=await createModule({canvas,noInitialRun:true,...(audioContext?{SDL3:{audioContext}}:{}),print:console.log,printErr:console.error,
  instantiateWasm(imports,ready){return WebAssembly.instantiateStreaming(fetch('./th16-sdl.wasm'),imports).then(({instance,module})=>{core=instance.exports;ready(instance,module);return core;});}
 });
 window.Module=Module;window.FS=Module.FS;observeMusicWrites(Module,core,game);Module.FS.mkdirTree(saveRoot);Module.FS.mount(Module.IDBFS,{},saveRoot);await sync(true);
 for(const lang of ['jp','chs'])Module.FS.mkdirTree(saveRoot+'/'+lang+'/replay');await mountData();cstring('#canvas',core.sdl_canvas);
 Module.runtimePrepare=()=>!document.hidden;
 Module.runtimeFinish=(result,duration)=>{
  if(launched)reportRoom();
  const now=performance.now(),p=u32(core.sdl_stats(),6)[5];
  if(p!==lastPresented){
   frames++;if(lastFrame)maxGap=Math.max(maxGap,now-lastFrame);lastFrame=now;lastPresented=p;
   if(launched&&!first){
    first=true;emit('first-frame');
    if(options.netplaySpectator)spectatorPlayback.poll();
   }
  }
  if(core.application_error(app)){error('Game error: '+Module.UTF8ToString(core.th16_error()));core.sdl_loop_pause(1);}
  else if(result)queue=queue.then(stop).catch(error);
  if(now-lastHealth>=1000){emit('frame-health',{fps:frames*1000/(now-lastHealth),maxGapMs:maxGap,frameMs:duration});const a=u32(core.sdl_audio_stats(),12);emit('audio-health',{queuedMs:a[5]*1000/44100,minQueuedMs:a[7]*1000/44100,backend:'script',underruns:0,robust:true});frames=0;maxGap=0;lastHealth=now;}
 };
 Module.runtimeFileChanged=()=>{if(saveTimer!==null)return;saveTimer=setTimeout(()=>{saveTimer=null;queue=queue.then(()=>sync(false)).catch(error);},0);};
 Module.runtimeStopped=()=>{};Module.callMain=launch;
 window.__th16Runtime={core,Module,get app(){return app;},status,launch,stop,command};
 emit('ready',{roomPreview:true,roomReturn:true});
})().catch(e=>{if(isSupersededRuntimeError(e)){console.debug('Runtime navigation superseded');return false;}error(e);throw e;});
