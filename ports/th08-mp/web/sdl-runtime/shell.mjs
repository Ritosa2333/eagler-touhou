// Platform shell for the upstream eagler-touhou/1 Launcher contract.
// Game construction, input, timing, rendering, text and sound belong to C++.
import {installRuntimeInbox,runtimeErrorText} from './runtime-inbox.mjs';
import {bindWebGLPresentation} from './webgl-presentation.mjs';
import {createBrowserKeyboard} from './directory-keyboard.mjs';
import createModule from './th08.mjs';
import {createPractice} from './practice.mjs';
import {bindOutsideTouches} from './eagler-host.mjs';
import {exportReplayName,importReplayName} from './motion-replay.mjs';
import {normalizeOptions,applyTouchOptions,touchControls,suspendRuntimeAudio,resumeRuntimeAudio,directTouch,ensureSharedFontAlias,installResources as installHostResources,observeMusicWrites,mountManagedData,isSupersededRuntimeError} from './eagler-host.mjs';
import {initializeSaveStorage,migrateLegacySaves} from './save-storage.mjs';
import {createSaveSync,loadTemporarySave,roomSaveBackend} from './save-sync.mjs';
import {multiplayerRuntimeIdentity,validateMultiplayerOptions,configureMultiplayer,updateNetworkDiagnostics,networkError} from './multiplayer-host.mjs';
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
// BEGIN GENERATED LOCAL REPLAY
// Generated from eagler-common/browser/local-replay*.mjs.
// The native adapter owns parsing, stage bootstrap, fixed ticks and EOF.
// This host owns only asynchronous command ordering and presentation pacing.
function createLocalReplay({inspect,open,step,state,present=()=>{},deferPresentation=()=>false,stopLoop,prepare=async()=>{},audioState=()=>true,onState=()=>{},onError=()=>{},raf=fn=>requestAnimationFrame(fn),cancel=id=>cancelAnimationFrame(id),defer,cancelDeferred,now=()=>performance.now(),hidden=()=>document.hidden}) {
  let selected=null,path='',paused=false,rate=1,target=null,startFrame=0,last=null,credit=0,animation=0,continuation=0,closed=false,lastReport=-Infinity;
  let channel=null,pendingTask=null,taskSerial=0;
  function soon(fn){
    if(defer)return defer(fn);
    // Seeking is CPU work, independent of the display refresh rate. Message
    // tasks yield to input/painting between bounded slices without the nested
    // setTimeout clamp, or waiting a whole RAF interval after every slice.
    if(!channel){channel=new MessageChannel();channel.port1.onmessage=event=>{const task=pendingTask;if(task?.id!==event.data)return;pendingTask=null;task.fn(now());};channel.port1.unref?.();channel.port2.unref?.();}
    const id=++taskSerial;pendingTask={id,fn};channel.port2.postMessage(id);return id;
  }
  function cancelScheduled(){if(animation)cancel(animation);if(continuation){if(cancelDeferred)cancelDeferred(continuation);else pendingTask=null;}animation=continuation=0;}
  function report(){if(!selected)return;const native=state();onState({kind:'replay',path,difficulty:selected.difficulty,...native,startFrame,paused,rate,seeking:target!==null,target,description:selected});}
  function syncAudio(){return audioState({paused:closed||!selected||paused,hidden:hidden(),seeking:target!==null,ended:!!selected&&!!state().ended})!==false;}
  function schedule(){if(animation||continuation||closed)return;if(target!==null&&!hidden())continuation=soon(draw);else animation=raf(draw);}
  function draw(time){animation=continuation=0;if(closed||!selected)return;
    try {
      if(!syncAudio()||hidden()){last=null;schedule();return;}
      const delta=last===null?0:Math.min(.25,Math.max(0,(time-last)/1000));last=time;
      const unlimited=target!==null||rate===0;
      credit=Math.min(240,credit+delta*60*rate);
      const deferred=unlimited&&deferPresentation();
      const allowed=paused&&target===null?0:unlimited?4096:Math.floor(credit+1e-9),start=now();let count=0,shown=true,current=state();
      while(count<allowed&&!current.ended&&(count===0||now()-start<8)) {
        if(target!==null&&current.frame>=target&&!current.preparing)break;
        shown=!deferred&&(count===0||count+1===allowed||target!==null&&!current.preparing&&current.frame+1>=target);
        if(step(shown)===false)throw Error('录像原生执行失败');
        count++;current=state();
      }
      // Adapters may defer only the window swap, while keeping every native
      // Calc/Draw and capture operation. Publish the latest complete frame.
      if(count&&!shown)present();
      if(!unlimited)credit=Math.max(0,credit-count);
      if(target!==null&&!current.preparing&&(current.frame>=target||current.ended)){target=null;last=null;credit=0;report();}
      syncAudio();
      if(time-lastReport>=100){lastReport=time;report();}schedule();
    }catch(error){paused=true;target=null;syncAudio();report();onError(error);}
  }
  const reset=()=>{last=null;credit=0;target=null;};
  async function restart(nextPath,stage){
    // Keep the title's startup loop alive until native menu initialization is
    // complete. The startup picture's first-frame notification is too early.
    await prepare();if(closed)throw Error('录像播放器已关闭');
    cancelScheduled();stopLoop();
    try{await open(nextPath,stage);}catch(error){selected=null;reset();syncAudio();onState(null);throw error;}
    if(closed)throw Error('录像播放器已关闭');
    reset();startFrame=state().bootstrapTarget??0;target=startFrame||state().preparing?startFrame:null;
  }
  return {
    async command(message){
      if(closed)throw Error('录像播放器已关闭');
      const {action,value}=message;
      if(action==='inspect')return {description:await inspect(message.path)};
      if(action==='open'){
        const next=await inspect(message.path),stage=message.stage??next.stages[0]?.id;
        if(!next.stages.some(item=>item.id===stage))throw Error('录像没有此关卡');
        await restart(message.path,stage);path=message.path;selected=next;paused=false;schedule();
      }else {
        if(!selected)throw Error('请先选择录像关卡');
        if(action==='pause')paused=true;
        else if(action==='play'){if(state().ended)await restart(path,state().startStage);paused=false;}
        else if(action==='rate'){if(![0,.5,1,2,4,8].includes(value))throw Error('播放速度无效');rate=value;}
        else if(action==='seek'){
          const current=state();if(!Number.isSafeInteger(value)||value<startFrame||value>current.total)throw Error('录像位置无效');
          if(value<current.frame||current.ended)await restart(path,current.startStage);
          reset();target=value;
        }else throw Error('不支持的录像操作');
        last=null;credit=0;cancelScheduled();schedule();
      }
      syncAudio();report();return {};
    },
    close(){closed=true;cancelScheduled();channel?.port1.close();channel?.port2.close();selected=null;syncAudio();},
    get active(){return !!selected&&!closed;},
  };
}


// Replay workspaces expose one optional folder level. Keep native IDBFS as the
// writer and do not walk arbitrary save/resource subdirectories.
function listLocalReplayFiles(fs,root,validate,describe=(path)=>({path})) {
  const directories=['','/replay','/hint','/autosave'],files=[];
  if(fs.analyzePath(root+'/replay').exists)for(const name of fs.readdir(root+'/replay')){
    if(name==='.'||name==='..'||/[\\/\x00-\x1f]/.test(name))continue;
    if(fs.isDir(fs.stat(root+'/replay/'+name).mode))directories.push('/replay/'+name);
  }
  for(const directory of directories){const full=root+directory;if(!fs.analyzePath(full).exists)continue;
    for(const name of fs.readdir(full)){const path=(directory+'/'+name).replace(/^\//,'');try{validate(path);}catch{continue;}
      const stat=fs.stat(root+'/'+path);if(fs.isFile(stat.mode))files.push({...describe(path),size:stat.size,modifiedAt:stat.mtime?.getTime()});
    }
  }
  return files;
}
// Adapt the small native ABI without teaching the host any Replay file format.
function createNativeLocalReplay({core: getCore,module: getModule,physical,openReplay,stepReplay,replayState,stopLoop,pauseAudio,resumeAudio,onState,onError}) {
  const api=key=>{const c=getCore();return c[key]??c['_'+key];};
  let audioPaused=true,outputPaused=null,wasSeeking=false,resuming=null;
  function discardTransientSounds(){const pool=getModule()?.eaglerSfxOutput;if(pool)for(const voice of pool.voices.values())if(!voice.loop)pool.stop(voice);}
  function audioState({paused,hidden,seeking,ended}){
    audioPaused=paused||hidden||seeking||ended;
    if(seeking!==wasSeeking){discardTransientSounds();wasSeeking=seeking;}
    const context=getModule()?.SDL3?.audioContext;
    const gated=!!context&&context.state!=='running';
    const stop=audioPaused||gated;
    const changed=outputPaused!==stop;
    if(changed){pauseAudio(stop);outputPaused=stop;}
    // A policy-blocked resume may remain pending. It never owns the command
    // queue, and logical playback waits for output instead of queuing SFX.
    if(!audioPaused&&(changed||gated)&&resuming?.context!==context){
      const pending={context};resuming=pending;
      try{Promise.resolve(resumeAudio?resumeAudio():context?.resume()).catch(()=>{}).finally(()=>{if(resuming===pending)resuming=null;});}
      catch{resuming=null;}
    }
    return !gated||audioPaused;
  }
  const heap=()=>getModule().HEAPU8??new Uint8Array(getCore().memory.buffer);
  const text=p=>{if(!p)throw Error('录像无法解析');const b=heap(),end=b.indexOf(0,p);if(end<0||end-p>65536)throw Error('录像信息无效');return new TextDecoder().decode(b.subarray(p,end));};
  // Do not put a NUL escape in an inline shell string. HTML optimizers may
  // materialize it and the HTML parser replaces that byte with U+FFFD.
  const cbytes=value=>{const text=new TextEncoder().encode(value),bytes=new Uint8Array(text.length+1);bytes.set(text);return bytes;};
  function bytesCall(bytes,fn){
    const c=getCore(),alloc=api('eagler_replay_allocate')??api('malloc')??c.allocate??c.graphics_allocate,free=api('eagler_replay_free')??api('free')??c.deallocate??c.release??c.graphics_free;
    const p=alloc(bytes.length);if(!p)throw Error('录像内存不足');
    try{heap().set(bytes,p);return fn(p,bytes.length);}finally{free(p);}
  }
  const bridge=createLocalReplay({
    async prepare(){const ready=api('eagler_replay_ready');if(!ready)return;const deadline=performance.now()+30000;
      while(!ready()){if(performance.now()>deadline)throw Error('录像播放器初始化超时');await new Promise(requestAnimationFrame);}},
    inspect(path){const p=physical(path),fn=api('eagler_replay_inspect');if(!fn)throw Error('此 Runtime 需要更新后才能解析录像');
      const bytes=getModule().FS.readFile(p);if(!bytes.length||bytes.length>64*1024*1024)throw Error('录像大小无效');
      return bytesCall(bytes,(ptr,size)=>bytesCall(cbytes(p),name=>{const d=JSON.parse(text(fn(ptr,size,name)));
        if(Array.isArray(d.nameBytes))d.name=new TextDecoder('shift_jis').decode(new Uint8Array(d.nameBytes)).replace(/\0.*$/,'').trim();return d;}));},
    open(path,stage){outputPaused=null;if(openReplay)return openReplay(path,stage);const bytes=cbytes(physical(path));
      if(bytesCall(bytes,p=>api('eagler_replay_open')(p,stage))!==1)throw Error(api('eagler_replay_error')?text(api('eagler_replay_error')()):'录像原生启动失败');},
    step(render){const ok=stepReplay?stepReplay(render):api('eagler_replay_step')?.(+render)===1;
      if(!ok&&api('eagler_replay_error'))throw Error(text(api('eagler_replay_error')()));
      (api('eagler_replay_audio_pump')??api('sdl_audio_pump'))?.();return ok;},
    present(){api('eagler_replay_present')?.();},
    deferPresentation(){return typeof api('eagler_replay_present')==='function';},
    state(){const preparing=api('eagler_replay_preparing'),extra=preparing?{preparing:!!preparing()}:{};
      if(replayState)return {...replayState(),...extra};const p=api('eagler_replay_state')(),v=Array.from(new Uint32Array(heap().buffer,p,5));return {frame:v[0],total:v[1],ended:!!v[2],stage:v[3],startStage:v[4],...extra};},
    stopLoop,...(pauseAudio?{audioState}:{}),onState,onError,
  });
  return {...bridge,get active(){return bridge.active;},get audioPaused(){return audioPaused;}};
}
// END GENERATED LOCAL REPLAY
const protocol='eagler-touhou/1',game='th08',query=new URLSearchParams(location.search),canvas=document.querySelector('canvas');
const runtimeVariant=query.get('runtimeVariant')??'normal',multiplayerRuntime=runtimeVariant==='multiplayer';
export const temporarySaveVersion=1;
const temporarySave=query.has('temporarySave');
const saveReceipt=temporarySave?{temporarySave,temporarySaveVersion}:{};
const createAdonisCalibration=multiplayerRuntime?(await import('./adonis-calibration.mjs')).createAdonisCalibration:null;
const epoch=Number(query.get('runtimeEpoch'));
const runtimeDocument=document,hosted=parent!==window,ownerFrame=hosted?window.frameElement:null;
let launchSerial=0,roomOwned=false;
const emit=(event,fields={})=>parent.postMessage({protocol,game,epoch,event,...((event==='first-frame'||event==='room-menu')?{launchSerial}:{}),...fields},location.origin);
const spectatorPlayback=createSpectatorPlaybackBridge({
 active:()=>multiplayerRuntime&&launched&&options.netplaySpectator===true&&!closing,memory:()=>new Uint8Array(core.memory.buffer),
 state:()=>core?.multiplayer_spectator_playback_state?.(app)||0,control:(run,action,frame)=>core?.multiplayer_spectator_playback_control?.(app,run,action,frame)||0,
 allocate:size=>core.allocate(size),deallocate:pointer=>core.deallocate(pointer),emit,
 complete:(pointer,size)=>{const ok=core.multiplayer_spectator_result(app,pointer,size);if(ok)applyTouchOptions(core,options);return ok;},
});
const createRoomHud=/*TH08_ROOM_HUD*/null;
let Module,core,roomHud,app=0,launched=false,first=false,closing=false,language=query.get('language')==='lang_zh-hans'?'chs':'jp',options={},music=true;
let initializedReady=false,launchSettled=false,replayReopening=false,touchLifetime=0,touchRetired=false,roomPreview=false;
// Source serials consume every received snapshot, including ineligible input.
// Only accepted changes advance native serials; game open/reopen resets those
// mapped counters, while the source baseline remains owned by this document.
let sourceBomb=0,sourceEscape=0,mappedBomb=0,mappedEscape=0;
let runtimeBuildWords=null,calibration=null;
let runtimeBuildIdentity='',runtimeWasmIdentity='';
let traceRequested=false,traceStarted=false,traceHostButton=null;
const traceGlobalFields=['time','totalTime','timeRequirement','pointValue','clock','score','points','graze','rngSeed','rngBackup','rngCalls','stage','gameFlags','spellFlags','pendingTime',
 'pauseState','scenePaused','retrying','enemyFrames','bulletActive','bulletTimer','bulletCancelFrames','bulletCounter',
 'effectCursor','effectActive','effectFrames','supervisorActive','supervisorTarget','playFrames','gameSupervisor'];
const tracePilotFields=['power','lives','bombs','gauge','deaths','life','predead','lifeTimer','clearFrames','contextPower','contextTime','contextBombs','contextGauge','gameFlags','focus','bombActive','bombTimer','shootTimer','xBits','yBits','buttons','spirit','cancelItem','gaugeLock'];
const traceItemFields=['slot','active','type','state','age','owner','recipient','xBits','yBits','vxBits','vyBits','targetXBits','targetYBits','next','previous','maxValue'];
function traceRead(frame=0xffffffff,detail=false){
 if(!app||!core?.multiplayer_resource_trace_read)return null;
 const pointer=core.multiplayer_resource_trace_read(app,frame,detail?1:0),heap=new Uint8Array(core.memory.buffer);let end=pointer;
 while(end<heap.length&&heap[end])++end;
 return JSON.parse(new TextDecoder().decode(heap.subarray(pointer,end)));
}
function traceStart(){
 if(!multiplayerRuntime||!app||!core?.multiplayer_resource_trace_enable)return false;
 const frame=u32(core.multiplayer_netplay_status(app),12)[3];
 if(!core.multiplayer_resource_trace_enable(app,frame))return false;
 traceStarted=true;
 if(traceHostButton){traceHostButton.disabled=false;traceHostButton.textContent='导出同步记录';}
 return true;
}
function exportResourceTrace(download=true){
 if(!traceStarted||!core.multiplayer_resource_trace_freeze(app))throw Error('同步记录尚未开始，请在进入游戏后导出');
 const meta=traceRead(),records=[];
 if(meta.oldestFrame!==0xffffffff&&meta.latestFrame!==0xffffffff){
  if(meta.latestFrame-meta.oldestFrame>4096)throw Error('Invalid diagnostic frame window');
  for(let frame=meta.oldestFrame;frame<=meta.latestFrame;frame++){
   const sample=traceRead(frame,true);if(sample?.record)records.push(sample.record);
  }
 }
 const {record:_record,...metadata}=traceRead(0xffffffff,true);
 const report={schema:'th08mp/resource-trace/1',runtimeGeneration:runtimeBuildIdentity,wasmSha256:runtimeWasmIdentity,
  capturedAt:new Date().toISOString(),userAgent:navigator.userAgent,metadata,
  valueFields:[...traceGlobalFields,...Array.from({length:meta.playerCount},(_,seat)=>tracePilotFields.map(field=>`P${seat+1}.${field}`)).flat(),'itemCursor','itemCount','itemHead','itemTail'],
  itemFields:traceItemFields,inputFields:['buttons','analogMode','xBits','yBits','unlimited','touchUsed','touchBomb'],
  options:{touchMovementMode:options.touchMovementMode,alwaysHitbox:!!options.alwaysHitbox,multiplayerLocalPlayerVisibility:!!options.multiplayerLocalPlayerVisibility},records};
 // Export reads a frozen observer, not a paused or modified simulation. No
 // Relay URL, TURN credential, save file or private configuration is included.
 if(download){const url=URL.createObjectURL(new Blob([JSON.stringify(report)],{type:'application/json'}));const owner=traceHostButton?.ownerDocument||document;const a=owner.createElement('a');
  a.href=url;a.download=`th08mp-P${meta.localPlayer+1}-${meta.sessionId}-${meta.latestFrame}.json`;owner.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
 if(traceHostButton){traceHostButton.textContent='同步记录已导出';traceHostButton.disabled=true;}
 return report;
}
function removeResourceTraceHostButton(){
 if(traceHostButton){traceHostButton.remove();traceHostButton=null;}
}
function installResourceTrace(){
 if(!multiplayerRuntime||!core.multiplayer_resource_trace_enable)return;
 traceRequested=query.get('th08Trace')==='1';
 try{traceRequested||=new URL(parent.location.href).searchParams.get('th08Trace')==='1';}catch{}
 if(!traceRequested)return;
 try{
  const host=parent.document.querySelector('#player');if(!host)return;
  parent.document.getElementById('th08ResourceTraceExport')?.remove();
  const button=parent.document.createElement('button');button.id='th08ResourceTraceExport';button.type='button';button.textContent='同步记录：待开局';button.disabled=true;
  button.setAttribute('aria-label','导出 TH08 联机同步记录');
  button.style.cssText='position:absolute;z-index:70;top:calc(max(10px,env(safe-area-inset-top)) + 50px);right:max(10px,env(safe-area-inset-right));min-width:104px;height:42px;padding:0 10px;border:0;border-radius:10px;background:rgba(91,27,37,.96);color:#ffe9eb;box-shadow:0 4px 14px rgba(0,0,0,.5),inset 0 0 0 1px rgba(255,126,137,.14);font:700 10px/1 sans-serif;letter-spacing:.03em;pointer-events:auto;touch-action:manipulation;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent';
  for(const name of ['pointerdown','pointermove','pointerup','pointercancel','touchstart','touchmove','touchend','touchcancel','mousedown','mouseup'])
   button.addEventListener(name,event=>event.stopPropagation(),{passive:true});
  button.addEventListener('click',event=>{event.stopPropagation();try{exportResourceTrace(true);}catch(reason){button.disabled=false;button.textContent=String(reason?.message||reason);}});
  host.append(button);traceHostButton=button;
 }catch{}
}
let practice;
function runtimeInputActive(){return !display.lost&&(launched||roomPreview&&options.netplayMode!=='lan')&&!document.hidden&&!closing;}
const keyboard=createBrowserKeyboard({hostContext:{protocol,game,epoch,origin:location.origin,ready:()=>runtimeInputActive()&&(!options.netplaySpectator||globalThis.__eaglerSpectatorMenu===true),reset:clearKeyboard,},
 send(code,down){if(!core)return;if(options.thpracEnabled&&practice?.key(code,down))return;cstring(code,p=>core.sdl_key(p,+down));},
 onClear(){practice?.clear();}
});
function clearKeyboard(){keyboard.clear();core?.sdl_keys_clear();}
let frames=0,lastHealth=0,lastFrame=0,maxGap=0,lastPresented=0,saveTimer=null;
function ownsTouchDocument(){
 try{return document===runtimeDocument&&(!hosted||!!ownerFrame&&ownerFrame.isConnected&&ownerFrame.contentWindow===window&&ownerFrame.contentDocument===runtimeDocument);}
 catch{return false;}
}
function touchReady(){
 return initializedReady&&!!core&&!!app&&(launched&&launchSettled||roomPreview&&options.netplayMode!=='lan')&&!closing&&!replayReopening&&
  !touchRetired&&!document.hidden&&!!options.touchEnabled&&(!options.netplaySpectator||globalThis.__eaglerSpectatorMenu===true)&&ownsTouchDocument();
}
function cancelTouchInput(){
 const delivered=touchReady();cancelTouches();
 // Native cancel_transient already clears focus/stick/short pulses while
 // preserving the Launcher's fire toggle and accepted serial baseline.
 if(!delivered&&initializedReady&&core)core.sdl_touch_cancel();
}
function invalidateTouches(terminal=false){
 ++touchLifetime;launchSettled=false;if(terminal)touchRetired=true;cancelTouchInput();
}
function acceptsTouch(){
 if(!ownsTouchDocument()){if(!touchRetired)invalidateTouches(true);return false;}
 return touchReady();
}
const cancelTouches=bindOutsideTouches(document,canvas,()=>touchReady()?core:null,acceptsTouch);
const error=reason=>{invalidateTouches(true);const message=runtimeErrorText(reason);if(multiplayerRuntime){window.__eaglerNetplayFailed=true;window.__eaglerNetplayError=message;}document.querySelector('#error').textContent=message;emit('error',{message,error:message});console.error(reason);};
const u32=(ptr,count)=>new Uint32Array(core.memory.buffer,ptr,count);
const cstring=(text,fn)=>{const bytes=new TextEncoder().encode(text+'\0'),p=core.allocate(bytes.length);try{new Uint8Array(core.memory.buffer,p,bytes.length).set(bytes);return fn(p);}finally{core.deallocate(p);}};
let storage;
const root=()=>storage.root(language);
const sync=temporarySave?async()=>{}:createSaveSync(()=>Module);
async function migrateSaves(){
 await migrateLegacySaves(storage,{indexedDB,filesystem:Module.FS,sync,importReplayName:(path,bytes)=>importReplayName(path,bytes,8)});
}
async function mountData(){await mountManagedData(Module,{game,parentWindow:parent,query,emit});}
async function installResources(resources=[]){return installHostResources(Module,resources,{game,emit});}
// thcrap-style offline language pack (eagler-touhou/1 configure.runtimePack):
// bytes arrive inline, already hash-verified by the Launcher. The shell
// re-validates schema/game/language/paths/sizes before touching MEMFS.
let runtimePackFiles=[];
function assertRuntimePackManifest(manifest,pack){
 if(manifest?.schema!=='eagler-touhou/thcrap-static-pack/1'||manifest.game!==game||
    manifest.language!==pack.language||typeof manifest.runtimeVersion!=='string'||
    !Array.isArray(manifest.files)||manifest.files.length>256)throw Error('Invalid TH08 language pack manifest');
 for(const file of manifest.files)
  if(typeof file?.path!=='string'||!file.path.startsWith('/thcrap/th08/')||file.path.includes('\\')||file.path.includes('..')||
     !Number.isInteger(file.bytes)||file.bytes<0)throw Error('Invalid TH08 language pack file');
}
async function installRuntimePack(pack){
 if(launched)throw Error('Runtime resources cannot be changed after launch');
 if(typeof pack?.url!=='string'||typeof pack.language!=='string'||
    !Number.isInteger(pack.bytes)||pack.bytes<=0||
    !pack.manifest||!Array.isArray(pack.files))throw Error('Invalid TH08 language pack');
 const url=new URL(pack.url,location.href);
 if(url.origin!==location.origin)throw Error('Cross-origin TH08 language pack');
 assertRuntimePackManifest(pack.manifest,pack);
 const expected=new Map(pack.manifest.files.map(file=>[file.path,file]));
 if(pack.files.length!==expected.size)throw Error('TH08 language pack file count mismatch');
 const verified=[];
 for(const file of pack.files){
  if(typeof file?.path!=='string'||!file.path.startsWith('/thcrap/th08/')||file.path.includes('\\')||file.path.includes('..')||
     !(file.bytes instanceof Uint8Array))throw Error('Invalid TH08 language pack path');
  const declaration=expected.get(file.path);
  if(!declaration||file.bytes.length!==declaration.bytes)throw Error(file.path+': size mismatch');
  verified.push({path:file.path,bytes:file.bytes});
 }
 for(const path of runtimePackFiles){try{Module.FS.unlink(path);}catch{}}
 runtimePackFiles=[];
 for(const file of verified){
  Module.FS.mkdirTree(file.path.slice(0,file.path.lastIndexOf('/')));
  Module.FS.writeFile(file.path,file.bytes,{canOwn:true});runtimePackFiles.push(file.path);
 }
}
function applyOptions(){applyTouchOptions(core,options.netplaySpectator&&!globalThis.__eaglerSpectatorMenu?{...options,touchEnabled:false}:options);core.sdl_touch_display?.(options.alwaysHitbox?1:0);if(app&&multiplayerRuntime)core.multiplayer_local_player_visibility?.(app,options.multiplayerLocalPlayerVisibility&&(!options.netplaySpectator||globalThis.__eaglerSpectatorMenu===true)&&!options.replayViewer?1:0);practice?.configure({...options,thpracEnabled:options.thpracEnabled&&options.netplayMode!=='lan'});}
function status(){return Array.from(new Int32Array(core.memory.buffer,core.sdl_game_status(),10));}
function save(){if(app)core.save(app);return sync(false);}
// Backgrounding only persists the runtime filesystem. core.save() runs the
// result-screen score save, which attaches the result scene and flushes the
// shared renderer; that must not run against a title/practice frame whose
// pending batch has no valid texture.
function persist(){return sync(false);}
async function resumeForegroundAudio(forcePause=false){
 if(display.lost)return false;
 if(localReplay.active&&localReplay.audioPaused)return false;
 if(!core||!app||!launched||closing||touchRetired||!ownsTouchDocument()||document.hidden)return false;
 if(forcePause)core.sdl_loop_pause(1);
 return resumeRuntimeAudio(Module,core,()=>!display.lost&&(!localReplay.active||!localReplay.audioPaused)&&!!core&&!!app&&launched&&!closing&&!touchRetired&&ownsTouchDocument()&&!document.hidden);
}
async function stop(leaveRun=false){
 if(closing)return;
 if(roomOwned&&!options.replayViewer&&!display.lost){
  const serial=launchSerial;
  closing=true;
  try{
   await save();
   if(!launched||launchSerial!==serial||touchRetired||!ownsTouchDocument())return;
   await command({command:'return-room',leaveRun,launchSerial:serial});
   emit('room-menu');
  }finally{closing=false;}
  return;
 }
 roomHud?.close();closing=true;localReplay.close();spectatorPlayback.stop();invalidateTouches();calibration?.stop();clearKeyboard();try{practice?.close();core.sdl_loop_stop();await save();core.sdl_game_close();window.dispatchEvent(new CustomEvent('touhou-midi-close'));await sync(false);app=0;launched=false;emit('exit',{code:0,status:'success'});}finally{removeResourceTraceHostButton();closing=false;}}
let localReplayStart=0;
const localReplay=createNativeLocalReplay({core:()=>core,module:()=>Module,
 physical:value=>root()+'/'+storage.relativeSave(value),stopLoop:()=>{clearKeyboard();core.sdl_loop_stop();},pauseAudio:paused=>core.sdl_loop_pause(+paused),resumeAudio:()=>resumeForegroundAudio(),
 openReplay:async(path,stage)=>{if(!multiplayerRuntime){return cstring(root()+'/'+storage.relativeSave(path).replace(/\.rpyx$/i,'.rpy'),p=>{if(!core.eagler_replay_open(p,stage))throw Error('录像原生启动失败');});}localReplayStart=stage;replayReopening=true;try{await reopenReplay(path,stage);core.sdl_loop_stop();}finally{replayReopening=false;}},
 stepReplay:()=>core.sdl_loop_tick(app,1/60,17)===0,
 replayState:()=>{if(!multiplayerRuntime){const v=Array.from(new Uint32Array(core.memory.buffer,core.eagler_replay_state(),5));return {frame:v[0],total:v[1],ended:!!v[2],stage:v[3],startStage:v[4]};}const s=replayWords();return {frame:s[4],total:s[5],ended:!!(s[9]||s[11]),stage:status()[1],startStage:localReplayStart,bootstrapTarget:s[8]};},
 onState:playback=>emit('runtime-info',{playback}),onError:error});
async function initializeTitle({roomTitle=false}={}){
 if(app){
  display.requireCurrent();
  const multiplayer=multiplayerRuntime?validateMultiplayerOptions(options):null;
  if(multiplayer)await configureMultiplayer(core,app,options,{runtimeBuildWords});
  return multiplayer;
 }
 clearKeyboard();
 const {installStartupBranding}=await import('./startup-branding.mjs');
 const build=await(await fetch('./manifest.json')).json();
 await installStartupBranding(Module,{theme:{ink:'#eaddff',shadow:'#24103e'},builtAt:build.builtAt});
 ensureSharedFontAlias(Module);
 // Localized text falls back to Unifont for glyphs MS Gothic does not carry
 // (sdl/FontHost.cpp). Alias it into the canonical /fonts layout when a
 // language pack or a Chinese UI language is in play.
 if(language==='chs'||runtimePackFiles.length){
  try{Module.FS.stat('/unifont.otf');try{Module.FS.unlink('/fonts/unifont.otf');}catch{}Module.FS.symlink('/unifont.otf','/fonts/unifont.otf');}
  catch{console.warn('th08: /unifont.otf unavailable; CJK glyph fallback disabled');}
 }
 traceStarted=false;
 const mode=Module.touhouMusicMode||'none';music=mode!=='none';core.sdl_ogg_decode_mode?.(options.oggDecodeMode==='full');core.sdl_music_source?.(mode==='midi'?2:1);
 const multiplayer=multiplayerRuntime?validateMultiplayerOptions(options):null;
 const replayViewer=multiplayerRuntime&&options.replayViewer===true;
 const multiplayerPreflight=multiplayerRuntime&&options.multiplayerPreflight===true;
 if((replayViewer&&multiplayer)||(multiplayerPreflight&&(multiplayer||replayViewer))||(roomTitle&&(multiplayer||replayViewer)))
  throw Error('Conflicting TH08 multiplayer Runtime role');
 if(multiplayerRuntime&&!multiplayer&&!replayViewer&&!multiplayerPreflight&&!roomTitle)
  throw Error('TH08 multiplayer Runtime requires a room start, preflight or Replay viewer');
 if(!multiplayerRuntime&&options.netplayMode==='lan')throw Error('Network session requires the multiplayer Runtime');
 core.sdl_music_enabled?.(music);app=core.sdl_game_open(multiplayer?multiplayer.seed:Date.now()>>>0);if(!app)throw Error('C++ game initialization failed');
 mappedBomb=mappedEscape=0;
 try{
 const drawLoading=advance=>{
  const ok=core.sdl_draw_loading(advance);
  display.requireCurrent();
  if(!ok)throw Error(advance?'开头加载画面绘制失败':'开头加载画面初始化失败');
 };
 if(!core.sdl_prepare_loading())throw Error('开头加载画面初始化失败');
 drawLoading(0);
 const startupImageAt=performance.now();
 // Two RAF boundaries let the original frame reach the compositor before
 // resource work resumes. There is no minimum splash duration.
 await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);
 display.requireCurrent();
 let loadingPaint=performance.now();
 const total=core.sdl_prepare_total();
 for(let i=0;i<total;i++){
  if(core.sdl_prepare_next()<0)throw Error('资源预载失败 '+i);
  if(i%12!==11)continue;
  const now=performance.now();
  if(now-loadingPaint>=1000/60){
   drawLoading(1);loadingPaint=now;
   await new Promise(requestAnimationFrame);
  }else await new Promise(resolve=>setTimeout(resolve,0));
  display.requireCurrent();
 }
 if(replayViewer&&!core.multiplayer_replay_viewer(app))throw Error('TH08 native Replay viewer rejected');
 // Spectator protection precedes native initialize(), which itself writes the
 // config/score namespace. Waiting until the first gameplay frame is too late.
 if(multiplayer?.spectator)await configureMultiplayer(core,app,options,{runtimeBuildWords});
 display.requireCurrent();
 if(!core.sdl_game_initialize())throw Error('永夜抄初始化失败');
 await new Promise(resolve=>setTimeout(resolve,Math.max(0,2000-(performance.now()-startupImageAt))));
 display.requireCurrent();
 performance.mark('eagler-startup-menu-ready');document.querySelector('#loading').textContent='';
 if(multiplayer&&!multiplayer.spectator)await configureMultiplayer(core,app,options,{runtimeBuildWords});
 }catch(reason){calibration?.stop();core.sdl_game_close();app=0;throw reason;}
 return multiplayer;
}
async function launch(){
 if(launched)return;const touchTicket=touchLifetime;launchSettled=false;clearKeyboard();
 if(roomPreview)core.sdl_loop_stop();
 const multiplayer=await initializeTitle();display.requireCurrent();roomPreview=false;
 if(multiplayer){window.__eaglerNetplayFailed=false;window.__eaglerNetplayError='';updateNetworkDiagnostics(core,app);if(multiplayer.adonisMode&&!multiplayer.spectator)calibration?.start();else calibration?.stop();}
 applyOptions();launched=true;first=false;
 // A retained title and previous runs share this renderer. Only a new
 // presentation can acknowledge the current launch serial.
 lastPresented=u32(core.sdl_stats(),6)[5];lastHealth=performance.now();lastFrame=0;frames=0;maxGap=0;
 canvas.focus({preventScroll:true});core.sdl_loop_pause(1);if(!document.hidden)await resumeForegroundAudio();display.requireCurrent();
 if(query.get('manual')!=='1')core.sdl_loop_start();
 launchSettled=touchTicket===touchLifetime&&!touchRetired&&!closing&&!!app&&ownsTouchDocument();
 if(launchSettled&&multiplayerRuntime&&options.netplayMode==='lan'&&!options.netplaySpectator&&!options.replayViewer){
  const transport=globalThis.__eaglerPeerTransport,owner=app,serial=launchSerial;
  if(transport)transport.pollHiddenInput=()=>launched&&launchSettled&&app===owner&&launchSerial===serial&&
   !closing&&!roomPreview&&!replayReopening&&!touchRetired&&ownsTouchDocument()&&core.multiplayer_network_poll(owner);
 }
 if(options.netplaySpectator)spectatorPlayback.start();
 emit('runtime-info',{renderer:'SDL3 / WebGL2 / C++',architecture:'eagler-touhou/1',version:'3.4.1-sdl3'});
}
function replayWords(){const p=core.multiplayer_replay_status(app);return Array.from(new Uint32Array(core.memory.buffer,p,12));}
function replayByteCall(bytes,callback){const p=core.allocate(bytes.length);if(!p)throw Error('Replay allocation failed');
 try{new Uint8Array(core.memory.buffer,p,bytes.length).set(bytes);return callback(p,bytes.length);}finally{core.deallocate(p);}}
async function reopenReplay(path,stage){
 // This is an internal Runtime lifecycle, not a Launcher room command or
 // synthetic playback engine. Reconstruct a fresh native world and leave the
 // parent epoch, filesystem mount and room ownership unchanged.
 const bytes=path?Module.FS.readFile(root()+'/'+storage.relativeSave(path)):null;
 const seed=bytes?replayByteCall(bytes,(p,n)=>core.multiplayer_replay_seed(p,n)):0;
 if(seed===0xffffffff)throw Error('Invalid multiplayer Replay');
 core.sdl_loop_stop();
 window.dispatchEvent(new CustomEvent('touhou-midi-close'));
 app=core.multiplayer_replay_reopen(seed);if(!app)throw Error('Replay native world allocation failed');
 mappedBomb=mappedEscape=0;
 if(bytes){if(!replayByteCall(bytes,(p,n)=>core.multiplayer_replay_load(app,p,n,stage)))throw Error('Replay native bootstrap rejected');}
 else if(!core.multiplayer_replay_viewer(app))throw Error('Replay viewer bootstrap rejected');
 const total=core.sdl_prepare_total();for(let i=0;i<total;++i){
  if(core.sdl_prepare_next()<0)throw Error('Replay resource preparation failed');
  if(i%12===11){await new Promise(resolve=>setTimeout(resolve,0));display.requireCurrent();}
 }
 if(!core.sdl_game_initialize())throw Error('Replay native initialization failed');
 core.sdl_keys_clear();applyOptions();
 core.sdl_loop_pause(1);if(!document.hidden)await resumeForegroundAudio();
 display.requireCurrent();
 if(query.get('manual')!=='1')core.sdl_loop_start();
 replayReopening=false;
}
async function command(message){
 if(display.lost&&['launch','playback','prepare-room','return-room','spectator-playback'].includes(message.command))display.requireCurrent();
 if(temporarySave&&(message.command==='write'||message.command==='remove'))
  throw Error('临时存档不能导入或删除文件。请在主页面管理存档。');
 if(multiplayerRuntime&&launched&&options.netplaySpectator&&!globalThis.__eaglerSpectatorMenu&&
    ['keyboard','thprac-mouse'].includes(message.command))return {};
 switch(message.command){
 case 'configure':if(launched)throw Error('Cannot configure a running game');language=message.language==='lang_zh-hans'?'chs':'jp';options=normalizeOptions(message.options);if(multiplayerRuntime)options.thpracEnabled=false;if(!['ogg','midi','none'].includes(message.music))throw Error('Invalid music mode');Module.touhouMusicMode=message.music;Module.eaglerOptions=options;music=message.music!=='none';await installResources(message.sharedResources);await installResources(message.runtimeResources);await installResources(message.resources);if(message.runtimePack)await installRuntimePack(message.runtimePack);applyOptions();return {};
 case 'resources':if(multiplayerRuntime&&launched&&!options.replayViewer)throw Error('Cannot replace resources during a multiplayer run');await installResources(message.resources);return {};
 case 'keyboard':if(runtimeInputActive()&&!roomHud?.ownsKey(message))keyboard.event(message,!!message.down,'hosted');return {};
 case 'thprac-mouse':practice?.mouse(message);return {};
 case 'keyboard-clear':clearKeyboard();return {};
 case 'touch-cancel':cancelTouchInput();return {};
 case 'direct-touch':if(acceptsTouch())directTouch(core,canvas,message,{width:innerWidth,height:innerHeight});return {};
 case 'touch-controls':{
  const controls=message.controls??message,bomb=controls.bombSerial>>>0,escape=controls.escapeSerial>>>0;
  const changedBomb=bomb!==sourceBomb,changedEscape=escape!==sourceEscape;
  sourceBomb=bomb;sourceEscape=escape;if(!acceptsTouch())return {};
  const nextBomb=(mappedBomb+Number(changedBomb))>>>0,nextEscape=(mappedEscape+Number(changedEscape))>>>0;
  touchControls(core,options,{controls:{...controls,bombSerial:nextBomb,escapeSerial:nextEscape}});
  mappedBomb=nextBomb;mappedEscape=nextEscape;return {};
 }
 case 'spectator-playback':return spectatorPlayback.command(message);
 case 'playback':if(!launched||options.replayViewer!==true)throw Error('请先打开录像管理器');return localReplay.command(message);
 case 'prepare-room':{
  if(!multiplayerRuntime||launched)throw Error('Invalid room preview owner');
  roomOwned=true;
  await initializeTitle({roomTitle:true});display.requireCurrent();
  if(!core.sdl_room_preview())throw Error('Native room preview rejected');
  roomPreview=true;core.sdl_loop_start();
  const deadline=performance.now()+60000;
  while(!core.sdl_room_preview_ready()){
   display.requireCurrent();
   if(closing||touchRetired||!ownsTouchDocument()||performance.now()>deadline)throw Error('Native room title did not become ready');
   await new Promise(requestAnimationFrame);
  }
  display.requireCurrent();
  return {presented:true};
 }
 case 'return-room':{
  if(message.leaveRun===true&&(!launched||!Number.isSafeInteger(launchSerial)||launchSerial<1||
     message.launchSerial!==launchSerial||touchRetired||!ownsTouchDocument()))
   throw Error('Expired TH08 room launch');
  if(!multiplayerRuntime||!core.sdl_room_return)throw Error('Room menu return is unavailable');
  roomOwned=true;
  if(message.leaveRun===true&&options.netplayMode==='lan'&&!options.netplaySpectator&&!options.replayViewer)
   globalThis.__eaglerPeerTransport?.notifyRunDeparture?.();
  roomHud?.close();spectatorPlayback.stop();calibration?.stop();clearKeyboard();core.sdl_loop_stop();
  display.requireCurrent();
  if(!core.sdl_room_return())throw Error('Native room return rejected');
  roomPreview=true;core.sdl_loop_pause(document.hidden?1:0);core.sdl_loop_start();const deadline=performance.now()+60000;
  while(!core.sdl_room_preview_ready()){
   display.requireCurrent();
   if(touchRetired||!ownsTouchDocument()||performance.now()>deadline)throw Error('Native room title did not become ready');
   await new Promise(requestAnimationFrame);
  }
  display.requireCurrent();
  launched=false;launchSettled=false;return {presented:true};
 }
 case 'launch':if(!launched){launchSerial=Number(message.launchSerial)||0;await launch();}return {};
 case 'sync':await save();return saveReceipt;
 case 'list':return {files:listLocalReplayFiles(Module.FS,root(),storage.relativeSave,path=>({path:multiplayerRuntime?path:exportReplayName(path,Module.FS.readFile(root()+'/'+path),8)}))};
 case 'read':{let path=storage.relativeSave(message.path);if(!multiplayerRuntime&&path.endsWith('.rpyx'))path=path.slice(0,-1);return {bytes:Array.from(Module.FS.readFile(root()+'/'+path))};}
 case 'write':{if(multiplayerRuntime&&launched&&!options.replayViewer)throw Error('Cannot import saves during a multiplayer run');if(!Array.isArray(message.bytes)||message.bytes.length>16*1024*1024||message.bytes.some(b=>!Number.isInteger(b)||b<0||b>255))throw Error('Invalid save bytes');const bytes=new Uint8Array(message.bytes),relative=storage.relativeSave(message.path);
  if(multiplayerRuntime&&relative.startsWith('replay/')&&(!relative.endsWith('.rpyx')||!replayByteCall(bytes,(p,n)=>core.multiplayer_replay_validate(p,n))))throw Error('Invalid TH08 multiplayer Replay');
  const path=multiplayerRuntime?relative:importReplayName(relative,bytes,8);Module.FS.writeFile(root()+'/'+path,bytes);await sync(false);return {};}
 case 'remove':{if(multiplayerRuntime&&launched&&!options.replayViewer)throw Error('Cannot remove saves during a multiplayer run');let path=storage.relativeSave(message.path);if(!multiplayerRuntime&&path.endsWith('.rpyx'))path=path.slice(0,-1);Module.FS.unlink(root()+'/'+path);await sync(false);return {};}
 default:throw Error('Unsupported runtime command: '+message.command);
 }
}
const enqueue=installRuntimeInbox(window,parent,{
  protocol,game,epoch,origin:location.origin,initialized:()=>initialized,command,error,immediateTouch:true,
});
document.addEventListener('visibilitychange',()=>{cancelTouchInput();if(!core||!launched)return;clearKeyboard();if(document.hidden){suspendRuntimeAudio(Module,core);enqueue(persist);}else void resumeForegroundAudio(true);});
window.addEventListener('blur',()=>{cancelTouchInput();if(core){practice?.clear();clearKeyboard();}});
window.addEventListener('pagehide',()=>{invalidateTouches(true);clearKeyboard();removeResourceTraceHostButton();if(core&&launched){suspendRuntimeAudio(Module,core);void persist().catch(console.error);}});
window.addEventListener('pageshow',()=>{if(core&&launched&&!document.hidden)void resumeForegroundAudio(true);});
const display=bindWebGLPresentation(canvas,'图形环境已失效，请退出后重新开始。',message=>{
 clearKeyboard();
 if(localReplay.active)localReplay.close();
 spectatorPlayback.stop();
 calibration?.stop();
 core?.sdl_loop_stop();
 error(message);
});
for(const name of ['pointerdown','keydown'])window.addEventListener(name,()=>{if(Module?.SDL3?.audioContext?.state!=='running')void resumeForegroundAudio(true);},{capture:true});
for(const name of ['keydown','keyup'])window.addEventListener(name,event=>{
 if(!core||!runtimeInputActive()||roomHud?.ownsKey(event))return;
 if(keyboard.mapNative(event,name==='keydown')){event.preventDefault();event.stopImmediatePropagation();return;}
 // Rejected mapped input belongs to the browser/UI, never the raw game lane.
 if(keyboard.mapped())return;
 const handled=keyboard.event(event,name==='keydown');
 if(handled&&options.thpracEnabled&&/^(Backspace|Tab|F[1-7]|F12)$/.test(event.code))event.preventDefault();
},{capture:true});
const initialized=(async()=>{
 if(!Number.isSafeInteger(epoch)||epoch<=0)throw Error('Invalid runtimeEpoch navigation binding');
 if(temporarySave&&(!multiplayerRuntime||query.getAll('temporarySave').length!==1||query.get('temporarySave')!=='1'))
  throw Error('无效的临时存档参数。');
 if(multiplayerRuntime){
  const manifest=await fetch('./manifest.json').then(response=>{if(!response.ok)throw Error('Missing TH08 Runtime manifest');return response.json();});
  const identity=multiplayerRuntimeIdentity(manifest,location.href);
  runtimeBuildIdentity=identity.generation;
  runtimeWasmIdentity=identity.sha256;
  runtimeBuildWords=identity.buildWords;
 }
 let audioContext;try{audioContext=parent.__touhouAudioContext||parent.__th10AudioContext;}catch{}
 Module=await createModule({canvas,noInitialRun:true,resetBrowserKeyboard:()=>keyboard.clear(),...(audioContext?{SDL3:{audioContext}}:{}),print:console.log,printErr:console.error,
  instantiateWasm(imports,ready){return WebAssembly.instantiateStreaming(fetch('./th08.wasm'),imports).then(({instance,module})=>{core=instance.exports;ready(instance,module);return core;});}
 });
 storage=await initializeSaveStorage({game,runtimeVariant,setCompiledVariant:value=>core.sdl_files_variant(value),filesystem:Module.FS,sync,
  idbfs:multiplayerRuntime&&!temporarySave?roomSaveBackend(Module.IDBFS,parent,game,epoch):Module.IDBFS,
  loadTemporary:temporarySave?args=>loadTemporarySave({...args,indexedDB}):null,
  beforeMount(){window.Module=Module;window.FS=Module.FS;observeMusicWrites(Module,core,game);}});
 practice=createPractice({core,getApp:()=>app,canvas,clearKeys:clearKeyboard,setMusic:value=>core.sdl_music_enabled(value),setPaused:value=>core.sdl_loop_pause(value||document.hidden?1:0)});
 Module.FS.mkdirTree(storage.namespace+'/replay');await migrateSaves();await mountData();cstring('#screen',core.sdl_canvas);
 roomHud=createRoomHud?.({module:Module,heap:()=>new Uint8Array(core.memory.buffer),clearKeys:clearKeyboard,onReturn:()=>{
  const serial=launchSerial;
  enqueue(()=>{if(launched&&serial===launchSerial)return stop(true);});
 }});
 if(roomHud)window.__eaglerRoomHud=roomHud;
 Module.runtimePrepare=()=>!document.hidden&&!display.lost;
 calibration=createAdonisCalibration?.({core,getApp:()=>app,getOptions:()=>options,emit,game,
  build:runtimeBuildIdentity,onError:error,pause:()=>core.sdl_loop_pause(1)});
 Module.runtimeFinish=(result,duration)=>{
  if(!display.confirmed())return;
  if(replayReopening)return;
  roomHud?.frame();
  if(traceRequested&&!traceStarted&&app)traceStart();
  if(multiplayerRuntime&&app&&options.replayViewer&&core.multiplayer_replay_status){
   const state=replayWords(),pointer=core.multiplayer_replay_request(app);
   const memory=new Uint8Array(core.memory.buffer);let end=pointer;while(pointer&&end<memory.length&&memory[end]&&end-pointer<512)++end;
   const path=pointer?new TextDecoder().decode(memory.subarray(pointer,end)):'';
   if(path||state[9]){replayReopening=true;cancelTouchInput();core.sdl_loop_pause(1);
    enqueue(()=>reopenReplay(path,state[10]));return;}
  }
  practice.tick();
  if(multiplayerRuntime){
   const retired=updateNetworkDiagnostics(core,app);calibration?.pump();
   // The last shared frame precedes local ending, name entry and replay saves.
   // Return this player's room ownership once the game actually reaches Title.
   if(retired&&roomOwned&&launched&&!roomPreview&&!closing&&!result&&
      options.netplayMode==='lan'&&!options.netplaySpectator&&!options.replayViewer){
    const [scene,,failed]=status();
    if(scene===1&&!failed){
     const serial=launchSerial;
     core.sdl_loop_pause(1);
     enqueue(()=>{if(launched&&serial===launchSerial&&!roomPreview)return stop();});
     return;
    }
   }
  }
  if(multiplayerRuntime&&window.__eaglerNetplaySpectatorFinished&&!closing){
   // Admission belongs to the observed run. Close this Runtime, not the
   // parent-owned room; a new generation requires a new lobby admission.
   core.sdl_loop_pause(1);queueMicrotask(()=>void stop().catch(error));return;
  }
  const now=performance.now(),p=u32(core.sdl_stats(),6)[5];if(p!==lastPresented){frames++;if(lastFrame)maxGap=Math.max(maxGap,now-lastFrame);lastFrame=now;lastPresented=p;if(!first&&launched&&!roomPreview){first=true;emit('first-frame');}}
  if(result||status()[2]){if(status()[2]){error((multiplayerRuntime&&networkError(core,app))||'Game error '+status()[2]);core.sdl_loop_pause(1);}else queueMicrotask(()=>void stop().catch(error));}
  if(now-lastHealth>=1000){emit('frame-health',{fps:frames*1000/(now-lastHealth),maxGapMs:maxGap,frameMs:duration});const a=u32(core.sdl_audio_stats(),12);emit('audio-health',{queuedMs:a[5]*1000/44100,minQueuedMs:a[7]*1000/44100,backend:'script',underruns:0,robust:true});frames=0;maxGap=0;lastHealth=now;}
 };
 Module.runtimeFileChanged=()=>{if(saveTimer!==null)return;saveTimer=setTimeout(()=>{saveTimer=null;enqueue(()=>sync(false));},0);};
 Module.runtimeStopped=()=>{};Module.runtimeNotice=message=>emit('notice',{message});Module.runtimeMidi=(op,data)=>{if(op===62&&music&&Module.touhouMusicMode==='midi')window.dispatchEvent(new CustomEvent('touhou-midi',{detail:{bytes:Array.from(data||[])}}));if(op===61)window.dispatchEvent(new CustomEvent('touhou-midi-close'));};Module.callMain=launch;
 window.__th08Runtime={core,Module,get app(){return app;},status,launch,stop,command,resourceTrace:{start:traceStart,read:traceRead,export:exportResourceTrace}};
 installResourceTrace();
 initializedReady=true;
 emit('ready',multiplayerRuntime?{roomPreview:true,roomReturn:typeof core.sdl_room_return==='function',...saveReceipt}:{});
})().catch(e=>{
 if(isSupersededRuntimeError(e)){console.debug('Runtime navigation superseded');return false;}
 error(e);
 if(temporarySave)return false;
 throw e;
});
