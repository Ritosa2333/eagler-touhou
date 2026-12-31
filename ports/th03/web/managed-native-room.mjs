import {prepareRoomSelection} from './native-room-selection.mjs';
import {setRoomRules} from './native-room-rules.mjs';
import {createNativeMusic,nativeMusicSource} from './native-music-player.mjs';
import {createManagedTransport} from './managed-transport.mjs';
import {createNativeMatch} from './native-match.mjs';
import {createRollbackMatch} from './native-match-rollback.mjs';
import {createRoomSelectionInput} from './native-versus-input.mjs';
import {queueConfirmedAudio,synthesizeConfirmedAudio} from './native-confirmed-audio.mjs';
import {prepareRoomChannel} from './native-room-start.mjs';
import {packTouch,MAX_INPUT} from './touch-input.js';
import {drawLogicFrame,drawHitPoint,showHitPoint} from './native-hit-point.mjs';
import {decodeReplay,unpackReplayFrame} from './native-replay.mjs';
import {createRoomRecorder} from './native-room-recorder.mjs';
import {createNativeReplayPlayer} from './native-replay-player.mjs';
import {createConfirmedDriver,createConfirmedReplica} from './native-confirmed-driver.mjs';
import {validChargeSample} from './native-charge-history.mjs';
import {createPc98SpectatorPublisher} from './pc98-spectator-publisher.mjs';
import {createPc98SpectatorChannel} from './pc98-spectator-channel.mjs';
import {createLocalSpectator} from './pc98-local-spectator.mjs';
import {pc98SelectionPacket,validPc98Selection,PC98_SELECTION_INTRO} from './pc98-selection.mjs';
import {roomDisplayLanguage,storyLanguages} from './story-languages.mjs';
import {nativeFrameClock,nativePresentationClock,TH03_TICK_MS} from './native-frame-clock.mjs';
import {installNativeFont,loadNativeFont,obsoleteGlyphAsset,readNativeAsset} from './managed-data.mjs';

let roomRules,engine, transport, match, timer, animation, publisher, viewer, reportTimer, replayPlayer, bgm, run, revision=0, frames=0, audio, audioTime=0, stopped=true, localSeat=0, localPoint=false, roomHitboxes=false, lastPlaying=false, menuChoice=0, displayLanguage=storyLanguages[0],musicMode='ogg';
let selectionView,spectatorGestures,spectatorPause,spectatorPaint,spectatorSelection,roomRecorder;
let roomLoad,advance,recoveryTasks;
let musicLevel=1,effectsLevel=1,effectsGain;
const canvas = () => document.querySelector('#canvas');
let frameImage,frameBuffer,framePointer,drawnEngine,drawnFrame,drawnRollbacks,drawnCanvas,drawnPhase,drawnSelection;
let activePauseSurface,drawnPause;
function drawPause(pause,state){
 if(state?.owner==null){
  if(activePauseSurface){activePauseSurface.hidden=true;activePauseSurface=drawnPause=undefined;}
  return;
 }
 if(!activePauseSurface){
  activePauseSurface=document.querySelector('#versus-pause-surface');
  activePauseSurface.hidden=false;
 }
 const surface=activePauseSurface;
 const rect=surface.getBoundingClientRect(),width=Math.round(rect.width*devicePixelRatio),height=Math.round(rect.height*devicePixelRatio);
 const key=`${state.owner}:${state.choice}:${displayLanguage.locale}:${width}:${height}`;
 if(drawnPause===key)return;
 if(surface.width!==width)surface.width=width;
 if(surface.height!==height)surface.height=height;
 const context=surface.getContext('2d');
 // Text is sampled at the display resolution; the game canvas stays pixel-scaled.
 context.setTransform(width/640,0,0,height/400,0,0);
 context.clearRect(0,0,640,400);
 pause.draw(context,displayLanguage.locale);
 drawnPause=key;
}
function scheduleRecovery(callback){
 if(!recoveryTasks)recoveryTasks=new MessageChannel();
 recoveryTasks.port1.onmessage=callback;
 recoveryTasks.port2.postMessage(null);
}
function report(error){if(!stopped){stop();globalThis.__eaglerPC98Emit({event:'error',message:String(error?.message||error)});}}
function readMusicTrack(id){return engine.FS.readFile('/content/YUME1.DAT/'+id.toUpperCase()+'.M');}
function roomMusic(source,music,outputEnabled=true){
 return createNativeMusic({source,muted:music==='none',outputEnabled,outputGain:musicLevel,readTrack:readMusicTrack,
  onError:error=>__eaglerPC98Emit({event:'music-error',message:error.message})});
}
function unlock(){
 if(!audio){
  audio=new AudioContext({sampleRate:48000});
  effectsGain=audio.createGain();
  effectsGain.gain.value=effectsLevel;
  effectsGain.connect(audio.destination);
 }
 bgm?.unlock(audio);
 if(audio.state==='suspended')void audio.resume().catch(()=>{});
}
function draw(){
 if(stopped)return;
 advance?.(performance.now());
 if(stopped)return;
 if(match?.recovering){animation=requestAnimationFrame(draw);return;}
 if(!spectatorPaint&&spectatorSelection?.draw()){drawPause(null,null);animation=requestAnimationFrame(draw);return;}
 const frame=match?.frame??viewer?.frame??0,rollbacks=match?.rollbacks??0,target=canvas();
 const pause=match?.pause??spectatorPause,pauseState=pause?.state;
 const paused=pauseState?.owner!=null;
 const phase=engine&&!paused?engine._th03_classic_present_phase():256;
 // A repair of the last painted battle tick is not a new presentation tick.
 // Keep that image until the corrected simulation advances, instead of
 // briefly showing two different positions for the same instant.
 const sameTickRepair=engine&&engine===drawnEngine&&target===drawnCanvas&&frame===drawnFrame&&rollbacks!==drawnRollbacks&&!paused&&engine._th03_classic_scene()===9;
 const moved=selectionView&&engine._th03_classic_scene()===3&&
  selectionView.previewLocal(localSeat,match.pendingSelection(),frame!==drawnFrame);
 if(engine&&!sameTickRepair&&(moved||engine!==drawnEngine||frame!==drawnFrame||rollbacks!==drawnRollbacks||target!==drawnCanvas||phase!==drawnPhase)){
  const pointer=engine._th03_classic_present(phase);
  if(pointer){
   const context=target.getContext('2d',{alpha:false}),buffer=engine.HEAPU8.buffer;
   if(frameBuffer!==buffer||framePointer!==pointer){frameBuffer=buffer;framePointer=pointer;frameImage=new ImageData(new Uint8ClampedArray(buffer,pointer,640*400*4),640,400);}
   context.putImageData(frameImage,0,0);
   drawLogicFrame(context,engine._th03_classic_logic_frame());
   drawnSelection=engine._th03_classic_selection_state()>=0;
   if(drawnSelection)selectionView?.draw(context);
   if(roomHitboxes){drawHitPoint(context,engine._th03_classic_point_x(),engine._th03_classic_point_y());drawHitPoint(context,engine._th03_classic_point_x2(),engine._th03_classic_point_y2());}
   else if(replayPlayer&&localPoint)drawHitPoint(context,engine._th03_classic_point_x(),engine._th03_classic_point_y());
   drawnEngine=engine;drawnFrame=frame;drawnRollbacks=rollbacks;drawnCanvas=target;drawnPhase=phase;frames++;
  }
 }
 drawPause(pause,engine?pauseState:null);
 if(spectatorPaint&&drawnEngine===engine&&drawnFrame===frame)spectatorPaint();
 animation=requestAnimationFrame(draw);
}
function toAudioBuffer(src){
 const n=src.length/2,buf=audio.createBuffer(2,n,48000);
 const left=buf.getChannelData(0),right=buf.getChannelData(1),volume=engine._th03_classic_master_volume()/100;
 for(let i=0;i<n;i++){left[i]=src[i*2]/2147483648*volume;right[i]=src[i*2+1]/2147483648*volume;}
 return buf;
}
function play(saved){
 const n=saved?saved.length/2:engine._th03_classic_audio_frames();if(!audio||audio.state!=='running'||!n)return;
 const p=saved?0:engine._th03_classic_audio()>>>2,buf=toAudioBuffer(saved??engine.HEAP32.subarray(p,p+n*2));
 if(audioTime<audio.currentTime)audioTime=audio.currentTime+.04;
 const node=audio.createBufferSource();node.buffer=buf;node.connect(effectsGain);node.start(audioTime);audioTime+=n/48000;
}
function prepareShot(engine){
 const count=engine._th03_classic_prepare_shot();
 if(!count)throw Error('原生开火音效准备失败');
 const start=engine._th03_classic_shot_audio()>>>2,pcm=engine.HEAP32.slice(start,start+count*2);
 let buffer;
 return ()=>{
  if(audio?.state!=='running')return false;
  buffer??=toAudioBuffer(pcm);
  const node=audio.createBufferSource();node.buffer=buffer;node.connect(effectsGain);node.start();
  return true;
 };
}
function stop(){globalThis.__eaglerPC98Input?.roomBattle(false);selectionView=undefined;stopped=true;drawPause(null,null);roomLoad?.abort();roomLoad=undefined;spectatorSelection?.stop();spectatorSelection=undefined;spectatorGestures?.abort();spectatorGestures=undefined;bgm?.stop();bgm=undefined;replayPlayer?.stop();replayPlayer=undefined;roomRecorder?.stop();roomRecorder=undefined;clearInterval(reportTimer);publisher?.stop();publisher=undefined;viewer?.stop();viewer=undefined;clearInterval(timer);cancelAnimationFrame(animation);advance=undefined;match?.stop();match=undefined;recoveryTasks?.port1.close();recoveryTasks?.port2.close();recoveryTasks=undefined;transport?.close();transport=undefined;engine?._th03_classic_destroy();engine=drawnEngine=drawnCanvas=frameImage=frameBuffer=undefined;canvas()?.removeEventListener('pointerdown',clickMenu);canvas()?.removeEventListener('pointerdown',unlock);removeEventListener('keydown',unlock);delete globalThis.__eaglerPC98Input.menuPointer;void audio?.close();audio=effectsGain=undefined;audioTime=0;}
function menuPointer(message){const state=match?.pause.state;if(!state||state.owner===null)return false;if(state.owner===localSeat&&message.type==='down'){const r=canvas().getBoundingClientRect(),scale=Math.min(r.width/640,r.height/400),x=(message.x*r.width-(r.width-640*scale)/2)/scale,y=(message.y*r.height-(r.height-400*scale)/2)/scale,left=16+localSeat*320,row=Math.floor((y-100)/46);if(x>=left&&x<left+288&&row>=0&&row<3&&(y-100)%46<40&&(row===0||state.allowed))menuChoice=row+1;}return true;}
function clickMenu(event){unlock();if(event.pointerType==='touch')return;const r=canvas().getBoundingClientRect(),scale=Math.min(r.width/640,r.height/400),left=r.left+(r.width-640*scale)/2,top=r.top+(r.height-400*scale)/2;menuPointer({type:'down',x:(event.clientX-left)/(640*scale),y:(event.clientY-top)/(400*scale)});}
const contentReads=new WeakMap();
function readContent(content){
 if(!contentReads.has(content))contentReads.set(content,(async()=>{
  const entries=[...content.files.keys()].filter(name=>name.startsWith('native-th03/')&&!obsoleteGlyphAsset(name)),files=[];
  if(!entries.length)throw Error('缺少原生梦时空资源，请重新构建游戏包');
  for(let start=0;start<entries.length;start+=16){
   files.push(...await Promise.all(entries.slice(start,start+16).map(async path=>{
    return [path.slice('native-th03/'.length),await readNativeAsset(content,path)];
   })));
  }
  return files;
 })());
 return contentReads.get(content);
}
function installContent(target,files){
 target._th03_classic_story_language(displayLanguage.native);
 target.FS.mkdir('/content');target.FS.mkdir('/user');target.FS.mkdir('/user/REPLAY');
 const dirs=new Set(['/content']);
 for(const [path,bytes] of files){
  const parts=path.split('/');let dir='/content';
  for(const part of parts.slice(0,-1)){dir+='/'+part;if(!dirs.has(dir)){target.FS.mkdir(dir);dirs.add(dir);}}
  target.FS.writeFile('/content/'+path,bytes);
 }
 for(const name of ['PODD.CFG','YUME.CFG']){
  const bytes=globalThis.__eaglerPC98Files.memory.get(name);
  if(bytes)target.FS.writeFile('/user/'+name,bytes);
 }
}
async function prepareEngine(signal){
 const [target,files]=await Promise.all([moduleFactory(),readContent(globalThis.__eaglerPC98Content)]);
 signal?.throwIfAborted();
 installContent(target,files);
 await installNativeFont(target.FS);
 signal?.throwIfAborted();
 return target;
}
async function moduleFactory(){
 if(!globalThis.createTh03Classic) await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='./native-classic.js';script.onload=resolve;script.onerror=()=>reject(Error('原生运行时加载失败'));document.head.append(script);});
 return globalThis.createTh03Classic({locateFile:name=>name.endsWith('.wasm')?'./native-classic.wasm':name});
}
export function bootToSelection(engine,bgm){
 bgm?.commands(engine.HEAPU8.slice(engine._th03_classic_audio_commands(),engine._th03_classic_audio_commands()+engine._th03_classic_audio_command_count()*4));
 const result=engine._th03_classic_step_pair(0,0,0,0);
 bgm?.commands(engine.HEAPU8.slice(engine._th03_classic_audio_commands(),engine._th03_classic_audio_commands()+engine._th03_classic_audio_command_count()*4));
 if(result!==0||engine._th03_classic_scene()!==3)throw Error('原生选人界面启动失败：'+result);
}

function waitForMatch(){
 const ctx=canvas().getContext('2d',{alpha:false});ctx.fillStyle='#000';ctx.fillRect(0,0,640,400);
 const labels={ja:'対戦開始を待っています',en:'Waiting for the match','zh-CN':'等待对战开始','zh-TW':'等待對戰開始'};
 ctx.fillStyle='#ddd';ctx.font='20px TH03Runtime';ctx.textAlign='center';ctx.fillText(labels[displayLanguage.locale],320,200);
}
function openMatchHeader(target,bytes){
 const pointer=target._malloc(bytes.length);
 if(!pointer)throw Error('观战初始化内存不足');
 try{target.HEAPU8.set(bytes,pointer);if(target._th03_classic_open_match_header(pointer,bytes.length)!==1)throw Error('观战开局初始化失败');}
 finally{target._free(pointer);}
}
function spectatorReport(){if(!viewer)return;const position=viewer.frame,received=viewer.received;
 globalThis.__eaglerPC98Emit({event:'runtime-info',spectatorPlayback:{version:1,run,revision:++revision,min:viewer.min,position,received,edge:received,target:viewer.target,paused:viewer.paused,seeking:viewer.seeking,following:viewer.following,ended:viewer.ended,nodes:viewer.nodes}});
}
async function startSpectator(options,music){bgm=roomMusic(options.musicSource,music,false);
 const url=new URL(options.netplayUrl);run='pc98_03_'+url.searchParams.get('run');revision=0;
 const loadSignal=roomLoad.signal;
 let channel,previewView,selectionEngine,selectionLoading,paintedSelection,paintedScene,previewStage=false,previewClock;
 const shownSelection=()=>!viewer.paused&&(!viewer.received||viewer.ended)&&validPc98Selection(channel.selection)?channel.selection:undefined;
 const bootSelection=target=>{
  setRoomRules(target,options.netplayDifficulty,options.netplaySeed);target._th03_classic_external_music(1);target._th03_classic_silent_audio(1);
  if(target._th03_classic_create_versus()!==1)throw Error('原生选人界面启动失败');
  target._th03_classic_enable_live_selection();
  bootToSelection(target);target._th03_classic_step_pair(0,0,0,0);
 };
 const paintSelection=()=>{
  const pointer=selectionEngine._th03_classic_present(256);
  if(!pointer)return;
  const pixels=new Uint8ClampedArray(selectionEngine.HEAPU8.buffer,pointer,640*400*4);
  const ctx=canvas().getContext('2d',{alpha:false});
  ctx.putImageData(new ImageData(pixels,640,400),0,0);
  if(selectionEngine._th03_classic_scene()===3)previewView.draw(ctx);
  paintedScene=selectionEngine._th03_classic_scene();drawnEngine=undefined;frames++;
 };
 const advanceSelection=()=>{
  // Only the confirmed replica may present combat.
  if(selectionEngine._th03_classic_scene()===9)return;
  if(selectionEngine._th03_classic_scene()===3)previewView.state.preview(paintedSelection,true);
  const result=selectionEngine._th03_classic_step_pair(0,0,0,0);
  if(result!==0){report(Error('原生观战选人画面失败'));return;}
  const scene=selectionEngine._th03_classic_scene();
  if(scene===3||scene===11)paintSelection();
 };
 spectatorSelection={get active(){return paintedSelection!==undefined;},get state(){return paintedSelection;},
 get scene(){return paintedScene;},
 battleReady(){paintedSelection=undefined;previewClock=undefined;},draw(){
  const state=shownSelection();
  if(viewer.paused){paintedSelection=undefined;previewClock=undefined;return false;}
  if(state===undefined){previewClock?.(performance.now());return paintedSelection!==undefined;}
  // Prepare the next match during selection, including rematches.
  if(!preload)preload=preloadMatch();
  if(!selectionEngine){
   selectionLoading??=prepareEngine(loadSignal).then(target=>{
    loadSignal.throwIfAborted();selectionEngine=target;bootSelection(target);
    previewView=prepareRoomSelection(target,options.netplaySeed,displayLanguage.locale);
   }).catch(error=>{if(!loadSignal.aborted)report(error);});
   return false;
  }
  if(state!==paintedSelection&&(state&PC98_SELECTION_INTRO)&&paintedSelection===(state^PC98_SELECTION_INTRO)){
   paintedSelection=state;previewStage=true;
  }else if(state!==paintedSelection){
   const intro=!!(state&PC98_SELECTION_INTRO);
   if(previewStage){bootSelection(selectionEngine);previewClock=undefined;}
   previewView.state.preview(state);
   if(selectionEngine._th03_classic_show_selection(previewView.state.snapshot(true)&0xfff)!==1){report(Error('观战选人状态无效'));return false;}
   paintedSelection=state;previewStage=intro;paintSelection();
   previewClock??=nativeFrameClock(advanceSelection);
  }
  previewClock?.(performance.now());
  return true;
 },stop(){selectionEngine?._th03_classic_destroy();selectionEngine=undefined;}};
 viewer=createLocalSpectator({game:'03',options,smoothPresentation:true,orderedLive:true,joinLive:false,
  stable:JSON.stringify,
  validateHeader(h){if(!h||h.game!=='03'||h.players!==2||h.spectatorInputOnly!==true||h.nativeMatch!==true||typeof h.initial!=='string'||h.initial.length>16000||h.version!==1||h.tickMs!==1000*9328/526315||typeof h.focus!=='boolean'||h.showHitboxes!==undefined&&typeof h.showHitboxes!=='boolean'||h.difficulty!==undefined&&(!Number.isInteger(h.difficulty)||h.difficulty<0||h.difficulty>3)||h.seed!==undefined&&(!Number.isInteger(h.seed)||h.seed<0||h.seed>0xffffffff))throw Error('观战开局数据无效');},
  validateRow(row){if(!row||!Array.isArray(row.inputs)||row.inputs.length!==2||row.inputs.some(v=>!Number.isSafeInteger(v)||v<0||v>MAX_INPUT)||row.charge!==undefined&&(!Array.isArray(row.charge)||row.charge.length!==2||row.charge.some(sample=>!validChargeSample(sample)))||![0,1].includes(row.scene)||!Number.isInteger(row.round)||row.round< -1||row.round>255||row.scene!==1&&row.round!==-1)throw Error('观战输入无效');},
  channelFactory:()=>{channel=createPc98SpectatorChannel(options,report);globalThis.__th03PeerTransport={peers:new Map(),get relay(){return channel.relay;}};return channel;},
  async createReplica(header,{onFrame,signal}){roomHitboxes=header.showHitboxes===true;roomRules={difficulty:header.difficulty??1,seed:header.seed??0};
   const native=await (preload??prepareEngine(signal));preload=null;signal.throwIfAborted();
   engine=native;setRoomRules(engine,header.difficulty,header.seed);engine._th03_classic_room_hit_recovery(+(header.shortKnockback===true));engine._th03_classic_external_music(1);openMatchHeader(engine,Uint8Array.from(atob(header.initial),c=>c.charCodeAt(0)));if(!header.chargeOpener)engine._th03_classic_legacy_charge();if(typeof options.th03ReducedFlash==='boolean')engine._th03_classic_reduced_flash(+options.th03ReducedFlash);
   bgm.commands(native.HEAPU8.slice(native._th03_classic_audio_commands(),native._th03_classic_audio_commands()+native._th03_classic_audio_command_count()*4));
   const driver=createConfirmedReplica(engine,{focus:header.focus});
   spectatorPause=driver.pause;
   function advance(row){
    const stepped=driver.step(row),audible=!viewer.paused&&!viewer.catching;
    // Follow BGM state during silent catch-up: its one-shot stage cue may
    // already be behind the viewer by the time live presentation begins.
    if(!audible)bgm.setOutputEnabled(false);
    if(stepped){const at=native._th03_classic_audio_commands(),count=native._th03_classic_audio_command_count();
      if(count)bgm.commands(native.HEAPU8.subarray(at,at+count*4));
      if(audible)play();}
    if(audible)bgm.setOutputEnabled(true);
   }
   return {get frame(){return driver.frame;},get executed(){return driver.frame;},advanceBatch(rows){
    const audible=!viewer.paused&&!viewer.catching,deadline=performance.now()+7;
    native._th03_classic_silent_audio(audible?0:1);
    for(const row of rows){advance(row);if(performance.now()>=deadline)break;}
   },present(){
    spectatorSelection.battleReady();onFrame();
    if(viewer.catching||document.hidden||drawnEngine===native&&drawnFrame===driver.frame)return;
    // The live viewer advances on a timer, but the canvas paints on rAF.
    // Keep the next confirmed tick from replacing this one before it is drawn.
    return new Promise(resolve=>{spectatorPaint=()=>{spectatorPaint=undefined;resolve();};});
   },stop(){native._th03_classic_destroy();if(engine===native){spectatorPaint?.();spectatorPause=undefined;engine=undefined;}}};
  },onHeader(header){run='pc98_03_'+header.match;revision=0;},onError:report});
 waitForMatch();
 function preloadMatch(){
  const ready=prepareEngine(loadSignal);
  void ready.catch(error=>{if(!loadSignal.aborted)report(error);});
  return ready;
 }
 let preload=preloadMatch();
 // Spectators interact with Launcher controls, not the gameplay input bridge.
 // Start with the join gesture's activation, and retry directly in a trusted
 // event on either document if the browser requires a fresh interaction.
 spectatorGestures=new AbortController();
 const gestures=spectatorGestures;
 const gesture=event=>{if(event.isTrusted)unlock();};
 for(const target of [window,parent])for(const type of ['click','keydown'])target.addEventListener(type,gesture,{capture:true,signal:gestures.signal});
 addEventListener('pagehide',()=>gestures.abort(),{once:true,signal:gestures.signal});
 unlock();
 reportTimer=setInterval(spectatorReport,200);document.querySelector('#cover').hidden=true;animation=requestAnimationFrame(draw);
}

export const managedAPI={
 setAudioLevels(music,effects){
  musicLevel=music;effectsLevel=effects;
  bgm?.setOutputGain(music);
  if(effectsGain)effectsGain.gain.value=effects;
 },
 display({reducedFlash}){__eaglerPC98Options().th03ReducedFlash=reducedFlash;engine?._th03_classic_reduced_flash(+reducedFlash);return {};},
 async start({options,music,language:requestedLanguage}){musicMode=music;
  await loadNativeFont();
  displayLanguage=roomDisplayLanguage(requestedLanguage,options.th03PauseLocale);
  if(options.replayViewer){roomHitboxes=false;stopped=false;frames=1;document.querySelector('#cover').hidden=true;return;}
  if(options.netplayPlayerCount!==2||!options.netplaySpectator&&![0,1].includes(options.netplayPlayer))throw Error('梦时空需要双人房间');
  stopped=false;frames=0;roomLoad=new AbortController();const {signal}=roomLoad;
  roomRules={difficulty:options.netplayDifficulty??1,seed:options.netplaySeed??0};roomHitboxes=options.netplayShowHitboxes===true;if(options.netplaySpectator){await startSpectator(options,music);return;}
  const roles=['host','guest'],seat=options.netplayPlayer;localSeat=seat;localPoint=false;lastPlaying=false;menuChoice=0;
  let starting=true;
  transport=createManagedTransport(options,roles,error=>starting?inbox.fail(error):report(error));
  const channel=transport.channelFor(roles[1-seat]),inbox=prepareRoomChannel(channel);
  transport.connect();
  const [native]=await Promise.all([prepareEngine(signal),inbox.opened]);signal.throwIfAborted();engine=native;
  bgm=roomMusic(options.musicSource,music);engine._th03_classic_external_music(1);
  setRoomRules(engine,options.netplayDifficulty,options.netplaySeed);engine._th03_classic_room_hit_recovery(0);const result=engine._th03_classic_create_versus();if(result!==1)throw Error('原生游戏启动失败：'+result);if(typeof options.th03ReducedFlash==='boolean')engine._th03_classic_reduced_flash(+options.th03ReducedFlash);
  bgm.setSource(nativeMusicSource(engine._th03_classic_music_source(),options.musicSource??'original'));
  bgm.setMasterVolume(engine._th03_classic_master_volume());bgm.setMusicVolume(engine._th03_classic_music_volume());
  engine._th03_classic_enable_live_selection();
  bootToSelection(engine,bgm);
  selectionView=prepareRoomSelection(engine,roomRules.seed,displayLanguage.locale);
  const input=globalThis.__eaglerPC98Input;
  const selectionInput=createRoomSelectionInput();
  input.menuPointer=menuPointer;
  const sessionURL=new URL(options.netplayUrl),session=sessionURL.searchParams.get('room')+'/'+sessionURL.searchParams.get('run');
  const recorder=roomRecorder=createRoomRecorder({onSaved:({bytes,match})=>{if(match)parent.__eaglerCaptureReplayV1?.({game:'th03',session,start:match.start,bytes,epoch:Number(new URL(location.href).searchParams.get('runtimeEpoch'))});},focus:options.netplayDisableFocus!==true,...roomRules,memory:__eaglerPC98Files.memory,onError:error=>console.warn('TH03 replay:',error)});
  let replaySerial=0,reportedSerial=0,matchStart=-1,matchCharacters,pendingReplayMatch,awaitingSelection=false,recordingMatch=false;
  let spectatorMatch,publication=Promise.resolve(),spectatorGeneration=0,spectatorBetween=false,spectatorFailed=false;
  let publishedSelection,lastSelection;
  function publishSelection(state){
   const socket=globalThis.__th03PeerTransport?.relay;
   if(!spectatorFailed&&validPc98Selection(state)&&state!==publishedSelection&&socket?.readyState===1&&socket.bufferedAmount<=262144){
    socket.send(pc98SelectionPacket(state));publishedSelection=state;
   }
  }
  function failSpectators(error){
   spectatorFailed=true;publisher?.stop();publisher=undefined;
   if(spectatorMatch)spectatorMatch.rows.length=0;spectatorMatch=undefined;
   const socket=globalThis.__th03PeerTransport?.relay;
   try{if(socket?.readyState===1)socket.send(new Uint8Array([0xe8,0x53,0x54,0x4f,0x50,1]));}catch{}
   console.warn('观战发布：',error);
  }
  function finishSpectatorMatch(){
   const own=spectatorMatch;if(!own)return;own.end=true;spectatorMatch=undefined;spectatorBetween=true;
   publication=publication.then(async()=>{if(own.publisher){const ended=await own.publisher.seal(2000);own.publisher.stop();if(!ended)throw Error('观战尾帧发布超时');}}).catch(failSpectators);
  }
  function beginSpectatorMatch(){
   const size=engine._th03_classic_match_header();if(!size||size>12000)throw Error('观战开局数据无效');
   const at=engine._th03_classic_match_header_data(),bytes=engine.HEAPU8.subarray(at,at+size);
   let binary='';for(const byte of bytes)binary+=String.fromCharCode(byte);
   const id=crypto.randomUUID().replaceAll('-','').slice(0,16),generation=spectatorGeneration++;
   const own=spectatorMatch={rows:[],end:false};
   const tape={get length(){return own.rows.length;},get end(){return own.end;},slice:(a,b)=>own.rows.slice(a,b),row:i=>own.rows[i]};
   const header={game:'03',players:2,version:1,spectatorInputOnly:true,nativeMatch:true,match:id,initial:btoa(binary),shortKnockback:false,chargeOpener:true,tickMs:1000*9328/526315,focus:options.netplayDisableFocus!==true,showHitboxes:roomHitboxes,...roomRules};
   publication=publication.then(()=>{
    if(stopped||signal.aborted||spectatorFailed)return;
    const socket=globalThis.__th03PeerTransport?.relay;if(socket?.readyState!==1)throw Error('观战上传连接未就绪');
    socket.send(JSON.stringify({type:'spectator-session',session:id,seed:options.netplaySeed??0,generation,match:true}));
    publisher=own.publisher=createPc98SpectatorPublisher(header,tape,()=>globalThis.__th03PeerTransport?.relay,failSpectators);
   }).catch(failSpectators);
  }
  const rollback=options.netplayAdonisMode===0,factory=rollback?createRollbackMatch:createNativeMatch;
  const onShot=rollback?prepareShot(engine):undefined;
  const confirmedAudio=rollback?queueConfirmedAudio(commands=>{bgm.commands(commands);play(synthesizeConfirmedAudio(native,commands));},{onError:report}):undefined;
  match=inbox.attach(()=>factory({seat,channel,engine,onShot,confirmedAudio,schedule:scheduleRecovery,sample:()=>{const scene=engine._th03_classic_scene(),playing=scene===9&&match?.pause.state.owner===null;if(playing!==lastPlaying){input.discardMotion();lastPlaying=playing;}let bits=selectionInput(input.sample({play:playing}),scene,drawnEngine===engine&&drawnSelection);if(menuChoice){bits=2048|menuChoice;menuChoice=0;}const motion=options.touchEnabled&&playing?input.motion():{};localPoint=playing&&roomHitboxes;return packTouch(bits,{...motion});},options:{selection:selectionView.state,rapid:options.th03RapidFire!==false,focus:options.netplayDisableFocus!==true},
   onConfirmedInput(frame,inputs,meta){
    if(meta.scene===3){
     awaitingSelection=false;
     if(seat===0){
      // The live segment owns WIN through dismissal; the saved replay ends at the result.
      finishSpectatorMatch();
      if(validPc98Selection(meta.selection)){lastSelection=meta.selection;publishSelection(lastSelection);}
     }
     spectatorBetween=false;
    }else if(seat===0&&meta.scene===11&&lastSelection!==undefined)publishSelection(lastSelection|PC98_SELECTION_INTRO);
    else{publishedSelection=undefined;lastSelection=undefined;}
    if(matchStart<0&&!awaitingSelection&&meta?.scene===9){matchStart=frame;matchCharacters=meta.characters;}
    const row={inputs,native:meta.native,appliedInputs:meta.appliedInputs,surrender:meta.surrender,charge:meta.charge,scene:meta.scene===9?1:0,round:meta.scene===9?meta.round:-1};
    if(!recordingMatch&&!awaitingSelection&&meta.scene===9&&meta.native&&meta.replaySamples>0){recorder.begin();recordingMatch=true;}
    if(recordingMatch)recorder.append(row);
    const serial=engine._th03_classic_replay_serial(),completed=matchStart>=0&&meta?.serial>reportedSerial&&(meta.winner===0||meta.winner===1);
    if(completed){const result={version:1,game:'th03',start:matchStart,frames:frame+1-matchStart,winner:meta.winner,characters:matchCharacters};
      pendingReplayMatch=result;reportedSerial=meta.serial;matchStart=-1;awaitingSelection=true;recordingMatch=false;
      globalThis.__eaglerPC98Emit({event:'runtime-info',match:result});
    }else if(seat===0&&matchStart>=0&&(frame-matchStart)%3385===0)globalThis.__eaglerPC98Emit({event:'runtime-info',match:{version:1,game:'th03',start:matchStart,frames:frame+1-matchStart}});
    if(serial>replaySerial){replaySerial=serial;recorder.save(engine,pendingReplayMatch);pendingReplayMatch=undefined;}
    if(seat!==0)return;
    if(!spectatorFailed&&!spectatorBetween&&!spectatorMatch&&meta?.scene===9&&meta.native&&meta.replaySamples>0){
     try{beginSpectatorMatch();}catch(error){console.warn('观战发布：',error);spectatorBetween=true;}
    }
    if(spectatorMatch&&meta?.scene!==3){
     const rows=spectatorMatch.rows;
     if(rows.length<216000){rows.push(row);spectatorMatch.publisher?.kick();}
     else failSpectators(Error('观战历史已达上限'));
    }
   },
   onFrame(_frame,pcm,commands){bgm?.commands(commands);play(pcm);},onError:report}));
  starting=false;if(stopped)throw Error('连接已关闭');
  document.querySelector('#cover').hidden=true;
  canvas().addEventListener('pointerdown',clickMenu);canvas().addEventListener('pointerdown',unlock);canvas().focus();
  addEventListener('keydown',unlock,{once:true});
  const clock=(rollback?nativePresentationClock:nativeFrameClock)(()=>{if(stopped)return;try{return match.tick();}catch(error){report(error);}});
  advance=now=>{
   // Observe the pad even when rollback cannot enqueue another frame.
   input.roomBattle(engine._th03_classic_scene()===9 && match.pause.state.owner===null && !!engine._th03_classic_surrender_allowed());
   clock(now);
  };
  timer=setInterval(()=>{if(document.hidden)advance?.(performance.now());},TH03_TICK_MS);
  animation=requestAnimationFrame(draw);
 },
 unlock,
 pacing(){return match?.pacing;},
 health(){globalThis.th03NativeFrame=match?.frame??viewer?.frame??0;const selection=spectatorSelection?.state??engine?._th03_classic_selection_state?.(),scene=(spectatorSelection?.active?spectatorSelection.scene:engine?._th03_classic_scene())??0,pause=match?.pause?.state,paused=pause?.owner!=null;globalThis.th03SyncState={phase:scene===9?1:0,selecting:scene===3,paused,pauseSeat:pause?.owner??null,pauseSelection:pause?.choice??0};const players=engine?[{seat:0,x:engine._th03_classic_point_x(),y:engine._th03_classic_point_y()},{seat:1,x:engine._th03_classic_point_x2(),y:engine._th03_classic_point_y2()}].filter(p=>p.x>=0&&p.y>=0):[];return {roomRules,characters:engine?[0,1].map(i=>engine._th03_selection_index(i)):[],reducedFlash:!!((engine?._th03_classic_options()??0)&8),frames,presentedFrame:drawnFrame??0,predictionLimit:match?.predictionLimit??0,gameFrame:match?.frame??viewer?.frame??0,frame:match?.frame??viewer?.frame??0,confirmed:match?.confirmed??match?.frame??0,confirmedInput:match?.confirmedInput??[],rollbacks:match?.rollbacks??0,running:!!match?.running,scene,selection,paused,pause,players,showHitboxes:roomHitboxes,visibleHitPoints:roomHitboxes?players.map(player=>player.seat):[],localHitPoint:localPoint,audio:{state:audio?.state??'suspended',music:bgm?.track??null,musicPlaying:bgm?.playing??false}};},
 files:message=>globalThis.__eaglerPC98FileCommands(message),
 async playback(message){if(__eaglerPC98Options().replayViewer){
  if(['pause','play','seek','rate'].includes(message.action)){if(!replayPlayer)throw Error('请先选择录像');return {playback:await replayPlayer.control(message.action,message.value)};}
  const path=message.path?.replace(/^\/savesth03(?:mp)?\//,'');const bytes=__eaglerPC98Files.memory.get(path);if(!bytes)throw Error('录像文件不存在');const replay=await decodeReplay(bytes);if(replay.mode==='solo')throw Error('录像不属于多人模式');
  if(message.action==='inspect')return {description:{name:path.split('/').pop(),character:-1,difficulty:-1,stages:[{id:0,score:null,frames:replay.rows.length}]}};
  if(message.action!=='open'||message.stage!==undefined&&message.stage!==0)throw Error('录像命令无效');
  replayPlayer?.stop();clearInterval(timer);cancelAnimationFrame(animation);let driver;
  const exact=replay.inputFormat==='confirmed-match/1',recording=exact?Uint8Array.from(replay.native):null;
  const driverOptions={focus:replay.focus,sharedIntermission:replay.sharedIntermission===true};
  replayPlayer=createNativeReplayPlayer({replay,path,async boot(){
   engine?._th03_classic_destroy();engine=await prepareEngine();const opts=__eaglerPC98Options();
   bgm?.stop();bgm=roomMusic(opts.musicSource,musicMode,false);setRoomRules(engine,replay.difficulty,replay.seed);
   engine._th03_classic_room_hit_recovery(+(replay.shortKnockback===true));engine._th03_classic_external_music(1);
   if(exact)openMatchHeader(engine,recording);
   else if(engine._th03_classic_create_versus()!==1)throw Error('原生游戏启动失败');
   if(typeof opts.th03ReducedFlash==='boolean')engine._th03_classic_reduced_flash(+opts.th03ReducedFlash);
   if(!replay.chargeOpener)engine._th03_classic_legacy_charge();
   if(exact){bgm.commands(engine.HEAPU8.slice(engine._th03_classic_audio_commands(),engine._th03_classic_audio_commands()+engine._th03_classic_audio_command_count()*4));driver=createConfirmedReplica(engine,driverOptions);}
   else{bootToSelection(engine,bgm);driver=createConfirmedDriver(engine,driverOptions);}
   bgm.unlock(audio);
  },step(row,_frame,audible){
   let stepped,focused;
   if(exact){const input=unpackReplayFrame(row);engine._th03_classic_silent_audio(audible?0:1);stepped=driver.step(input);focused=!!(replay.focus&&driver.pause.state.owner===null&&input.native&&(input.appliedInputs[0]&64));}
   else{stepped=driver.step(row.slice(0,2),row.length===4?row.slice(2):undefined);focused=driver.focus[0];}
   localSeat=0;localPoint=showHitPoint({playing:engine._th03_classic_point_x()>=0,focus:focused,focusPoint:__eaglerPC98Options().focusHitboxEnabled,always:__eaglerPC98Options().alwaysHitbox});
   if(stepped){bgm?.commands(engine.HEAPU8.slice(engine._th03_classic_audio_commands(),engine._th03_classic_audio_commands()+engine._th03_classic_audio_command_count()*4));if(audible)play();}
   bgm?.setOutputEnabled(audible);
  },onState:state=>globalThis.__eaglerPC98Emit({event:'runtime-info',playback:state}),onFrame(){},onError:report});
  match={get pause(){return driver?.pause;},stop(){},get frame(){return replayPlayer?.state().frame??0;}};canvas().addEventListener('pointerdown',unlock);addEventListener('keydown',unlock,{once:true});animation=requestAnimationFrame(draw);return {playback:await replayPlayer.start()};
 }if(!viewer||message.run!==run)throw Error('观战对局已改变');if(message.action==='pause'){viewer.pause(true);bgm.setOutputEnabled(false);}else if(message.action==='play')viewer.pause(false);else if(message.action==='live'){viewer.live();bgm.setOutputEnabled(false);}else if(message.action==='seek'){viewer.seek(message.frame);bgm.setOutputEnabled(false);}else throw Error('观战命令无效');spectatorReport();return {};},
 stop,
};
