import {setRoomRules} from './native-room-rules.mjs';
import {createNativeMusic,nativeMusicSource} from './native-music-player.mjs';
import {createManagedTransport} from './managed-transport.mjs';
import {createNativeMatch} from './native-match.mjs';
import {timelineOptions} from './native-rollback.mjs';
import {Pc98RollbackCore,loadRollbackCore,instantiateRollback} from './pc98-rollback-client.mjs';
import {createRollbackMatch} from './native-match-rollback.mjs';
import {queueConfirmedAudio,synthesizeConfirmedAudio} from './native-confirmed-audio.mjs';
import {prepareRoomChannel} from './native-room-start.mjs';
import {packTouch,MAX_INPUT} from './touch-input.js';
import {drawHitPoint,showHitPoint} from './native-hit-point.mjs';
import {decodeReplay} from './native-replay.mjs';
import {createRoomRecorder} from './native-room-recorder.mjs';
import {createNativeReplayPlayer} from './native-replay-player.mjs';
import {createConfirmedDriver,createConfirmedReplica} from './native-confirmed-driver.mjs';
import {validChargeSample} from './native-charge-sample.mjs';
import {createPc98SpectatorPublisher} from './pc98-spectator-publisher.mjs';
import {createPc98SpectatorChannel} from './pc98-spectator-channel.mjs';
import {createLocalSpectator} from './pc98-local-spectator.mjs';
import {roomDisplayLanguage,storyLanguages} from './story-languages.mjs';
import {nativeRoomFrameClock,nativePresentationClock,TH03_TICK_MS} from './native-frame-clock.mjs';

let roomRules,engine, transport, match, timer, animation, publisher, viewer, reportTimer, replayPlayer, bgm, run, revision=0, frames=0, audio, audioTime=0, stopped=true, localSeat=0, localPoint=false, roomHitboxes=false, lastPlaying=false, menuChoice=0, displayLanguage=storyLanguages[0],musicMode='ogg';
let spectatorGestures,spectatorPause,spectatorPaint,roomRecorder;
let roomLoad,advance,recoveryTasks;
const canvas = () => document.querySelector('#canvas');
let frameImage,frameBuffer,framePointer,drawnEngine,drawnFrame,drawnRollbacks,drawnCanvas,drawnPhase;
function scheduleRecovery(callback){
 if(!recoveryTasks)recoveryTasks=new MessageChannel();
 recoveryTasks.port1.onmessage=callback;
 recoveryTasks.port2.postMessage(null);
}
function report(error){if(!stopped){stop();globalThis.__eaglerPC98Emit({event:'error',message:String(error?.message||error)});}}
function readMusicTrack(id){return engine.FS.readFile('/content/YUME1.DAT/'+id.toUpperCase()+'.M');}
function unlock(){if(!audio) audio=new AudioContext({sampleRate:48000});bgm?.unlock(audio);if(audio.state==='suspended')void audio.resume().catch(()=>{});}
function draw(){
 if(stopped)return;
 advance?.(performance.now());
 if(stopped)return;
 present(false);
 animation=requestAnimationFrame(draw);
}
function restoreSurface(event){
 if(stopped||event.currentTarget!==canvas())return;
 // Force the same paused frame to be drawn again. During recovery leave
 // this invalidation pending until the first corrected surface is ready.
 drawnCanvas=undefined;
 if(!engine&&viewer){waitForMatch();return;}
 present(true);
}
function present(restoring){
 if(match?.recovering)return;
 const frame=match?.frame??viewer?.frame??0,rollbacks=match?.rollbacks??0,target=canvas();
 const pause=match?.pause??spectatorPause;
 const paused=pause?.state.owner!=null;
 const phase=engine&&!paused?engine._th03_classic_present_phase():256;
 // Refresh the surface on a correction even when replay returns to the same tick.
 if(engine&&(engine!==drawnEngine||frame!==drawnFrame||rollbacks!==drawnRollbacks||target!==drawnCanvas||phase!==drawnPhase)){
  const pointer=engine._th03_classic_present(phase);
  if(pointer){
   const context=target.getContext('2d',{alpha:false}),buffer=engine.HEAPU8.buffer;
   if(frameBuffer!==buffer||framePointer!==pointer){frameBuffer=buffer;framePointer=pointer;frameImage=new ImageData(new Uint8ClampedArray(buffer,pointer,640*400*4),640,400);}
   context.putImageData(frameImage,0,0);
   if(roomHitboxes){drawHitPoint(context,engine._th03_classic_point_x(),engine._th03_classic_point_y());drawHitPoint(context,engine._th03_classic_point_x2(),engine._th03_classic_point_y2());}
   else if(replayPlayer&&localPoint)drawHitPoint(context,engine._th03_classic_point_x(),engine._th03_classic_point_y());
   pause?.draw(context,displayLanguage.locale);
   drawnEngine=engine;drawnFrame=frame;drawnRollbacks=rollbacks;drawnCanvas=target;drawnPhase=phase;frames++;
  }
 }
 if(!restoring&&spectatorPaint&&drawnEngine===engine&&drawnFrame===frame)spectatorPaint();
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
 const node=audio.createBufferSource();node.buffer=buf;node.connect(audio.destination);node.start(audioTime);audioTime+=n/48000;
}
function prepareShot(engine){
 const count=engine._th03_classic_prepare_shot();
 if(!count)throw Error('原生开火音效准备失败');
 const start=engine._th03_classic_shot_audio()>>>2,pcm=engine.HEAP32.slice(start,start+count*2);
 let buffer;
 return ()=>{
  if(audio?.state!=='running')return false;
  buffer??=toAudioBuffer(pcm);
  const node=audio.createBufferSource();node.buffer=buffer;node.connect(audio.destination);node.start();
  return true;
 };
}
function stop(){stopped=true;canvas()?.removeEventListener('contextrestored',restoreSurface);roomLoad?.abort();roomLoad=undefined;spectatorGestures?.abort();spectatorGestures=undefined;bgm?.stop();bgm=undefined;replayPlayer?.stop();replayPlayer=undefined;roomRecorder?.stop();roomRecorder=undefined;clearInterval(reportTimer);publisher?.stop();publisher=undefined;viewer?.stop();viewer=undefined;clearInterval(timer);cancelAnimationFrame(animation);advance=undefined;match?.stop();match=undefined;recoveryTasks?.port1.close();recoveryTasks?.port2.close();recoveryTasks=undefined;transport?.close();transport=undefined;engine?._th03_classic_destroy();engine=drawnEngine=drawnCanvas=frameImage=frameBuffer=undefined;canvas()?.removeEventListener('pointerdown',clickMenu);canvas()?.removeEventListener('pointerdown',unlock);removeEventListener('keydown',unlock);delete globalThis.__eaglerPC98Input.menuPointer;void audio?.close();audio=undefined;audioTime=0;}
function menuPointer(message){const state=match?.pause.state;if(!state||state.owner===null)return false;if(state.owner===localSeat&&message.type==='down'){const r=canvas().getBoundingClientRect(),scale=Math.min(r.width/640,r.height/400),x=(message.x*r.width-(r.width-640*scale)/2)/scale,y=(message.y*r.height-(r.height-400*scale)/2)/scale,left=16+localSeat*320,row=Math.floor((y-100)/46);if(x>=left&&x<left+288&&row>=0&&row<3&&(y-100)%46<40&&(row===0||state.allowed))menuChoice=row+1;}return true;}
function clickMenu(event){unlock();if(event.pointerType==='touch')return;const r=canvas().getBoundingClientRect(),scale=Math.min(r.width/640,r.height/400),left=r.left+(r.width-640*scale)/2,top=r.top+(r.height-400*scale)/2;menuPointer({type:'down',x:(event.clientX-left)/(640*scale),y:(event.clientY-top)/(400*scale)});}
const contentReads=new WeakMap();
function readContent(content){
 if(!contentReads.has(content))contentReads.set(content,(async()=>{
  const entries=[...content.files.keys()].filter(name=>name.startsWith('native-th03/')),files=[];
  if(!entries.length)throw Error('缺少原生梦时空资源，请重新构建游戏包');
  for(let start=0;start<entries.length;start+=16){
   files.push(...await Promise.all(entries.slice(start,start+16).map(async path=>{
    const response=await content.fetch(path);if(!response.ok)throw Error('缺少游戏资源：'+path);
    return [path.slice('native-th03/'.length),new Uint8Array(await response.arrayBuffer())];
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
 ctx.fillStyle='#ddd';ctx.font='20px sans-serif';ctx.textAlign='center';ctx.fillText(displayLanguage.locale==='en'?'Waiting for the match':'等待对战开始',320,200);
}
function openMatchHeader(target,initial){
 const bytes=Uint8Array.from(atob(initial),c=>c.charCodeAt(0)),pointer=target._malloc(bytes.length);
 if(!pointer)throw Error('观战初始化内存不足');
 try{target.HEAPU8.set(bytes,pointer);if(target._th03_classic_open_match_header(pointer,bytes.length)!==1)throw Error('观战开局初始化失败');}
 finally{target._free(pointer);}
}
function spectatorReport(){if(!viewer)return;if(viewer.ended&&viewer.following)waitForMatch();const position=viewer.frame,received=viewer.received;
 globalThis.__eaglerPC98Emit({event:'runtime-info',spectatorPlayback:{version:1,run,revision:++revision,min:viewer.min,position,received,edge:received,target:viewer.target,paused:viewer.paused,seeking:viewer.seeking,following:viewer.following,ended:viewer.ended,nodes:viewer.nodes}});
}
async function startSpectator(options,music){bgm=createNativeMusic({onError:error=>__eaglerPC98Emit({event:'music-error',message:error.message}),source:options.musicSource,muted:music==='none',outputEnabled:false,readTrack:readMusicTrack});
 const url=new URL(options.netplayUrl);run='pc98_03_'+url.searchParams.get('run');revision=0;
 const mixed=url.searchParams.get('pc98Native')==='1';
 const expected=mixed?(await import('./pc98-web-room.mjs')).roomHeader(instantiateRollback(await loadRollbackCore()),3,options):null;
 const verify=mixed?(await import('./pc98-web-observer.mjs')).verifyHeader:null;
 viewer=createLocalSpectator({game:'03',options,indexMatches:!mixed,liveDelayMs:1200,smoothPresentation:true,orderedLive:!mixed,joinLive:mixed,
  stable:JSON.stringify,
  validateHeader(h){if(mixed)return verify(h,expected,TH03_TICK_MS);if(!h||h.game!=='03'||h.players!==2||h.spectatorInputOnly!==true||h.nativeMatch!==true||typeof h.initial!=='string'||h.initial.length>16000||h.version!==1||h.tickMs!==1000*9328/526315||typeof h.focus!=='boolean'||h.showHitboxes!==undefined&&typeof h.showHitboxes!=='boolean'||h.difficulty!==undefined&&(!Number.isInteger(h.difficulty)||h.difficulty<0||h.difficulty>3)||h.seed!==undefined&&(!Number.isInteger(h.seed)||h.seed<0||h.seed>0xffffffff))throw Error('观战开局数据无效');},
  validateRow(row){
   if(mixed){
    if(!Array.isArray(row)||row.length!==2||row.some(v=>!Number.isSafeInteger(v)||v<0||v>MAX_INPUT))throw Error('观战确认输入无效');
    return;
   }
   if(!row||!Array.isArray(row.inputs)||row.inputs.length!==2||row.inputs.some(v=>!Number.isSafeInteger(v)||v<0||v>MAX_INPUT)||row.charge!==undefined&&(!Array.isArray(row.charge)||row.charge.length!==2||row.charge.some(sample=>!validChargeSample(sample)))||![0,1].includes(row.scene)||!Number.isInteger(row.round)||row.round< -1||row.round>255||row.scene!==1&&row.round!==-1)throw Error('观战输入无效');},
  channelFactory:()=>{const channel=createPc98SpectatorChannel(options,report,WebSocket,!mixed);globalThis.__th03PeerTransport={peers:new Map(),get relay(){return channel.relay;}};return channel;},
  async createReplica(header,{onFrame,signal}){roomHitboxes=(mixed?header.hitboxes:header.showHitboxes)===true;roomRules={difficulty:header.difficulty??1,seed:header.seed??0};
   const native=await (preload??prepareEngine(signal));preload=null;signal.throwIfAborted();
   engine=native;setRoomRules(engine,header.difficulty,header.seed);engine._th03_classic_external_music(1);if(mixed){
    if(!engine._th03_classic_prepare_pair||engine._th03_classic_create_versus()!==1)throw Error('原生游戏启动失败');
    bootToSelection(engine,bgm);
   }else openMatchHeader(engine,header.initial);
   if(typeof options.th03ReducedFlash==='boolean')engine._th03_classic_reduced_flash(+options.th03ReducedFlash);
   bgm.commands(native.HEAPU8.slice(native._th03_classic_audio_commands(),native._th03_classic_audio_commands()+native._th03_classic_audio_command_count()*4));
   const driver=(mixed?createConfirmedDriver:createConfirmedReplica)(engine,{focus:header.focus,restartVote:mixed||header.restartVote===true});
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
    onFrame();
    if(viewer.catching||document.hidden||drawnEngine===native&&drawnFrame===driver.frame)return;
    // The live viewer advances on a timer, but the canvas paints on rAF.
    // Keep the next confirmed tick from replacing this one before it is drawn.
    return new Promise(resolve=>{spectatorPaint=()=>{spectatorPaint=undefined;resolve();};});
   },stop(){native._th03_classic_destroy();if(engine===native){spectatorPaint?.();spectatorPause=undefined;engine=undefined;}}};
  },onHeader(header){if(mixed)return;run='pc98_03_'+header.match;revision=0;},onEvent(event){if(event.type==='waiting')waitForMatch();},onError:report});
 waitForMatch();
 const loadSignal=roomLoad.signal;
 let preload=prepareEngine(loadSignal);
 void preload.catch(error=>{if(!loadSignal.aborted)report(error);});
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
 display({reducedFlash}){__eaglerPC98Options().th03ReducedFlash=reducedFlash;engine?._th03_classic_reduced_flash(+reducedFlash);return {};},
 async start({options,music,language:requestedLanguage}){musicMode=music;
  canvas().addEventListener('contextrestored',restoreSurface);
  displayLanguage=roomDisplayLanguage(requestedLanguage,options.th03PauseLocale);
  if(options.replayViewer){roomHitboxes=false;stopped=false;frames=1;document.querySelector('#cover').hidden=true;return;}
  if(options.netplayPlayerCount!==2||!options.netplaySpectator&&![0,1].includes(options.netplayPlayer))throw Error('梦时空需要双人房间');
  stopped=false;frames=0;roomLoad=new AbortController();const {signal}=roomLoad;
  roomRules={difficulty:options.netplayDifficulty??1,seed:options.netplaySeed??0};roomHitboxes=options.netplayShowHitboxes===true;if(options.netplaySpectator){await startSpectator(options,music);return;}
  const roles=['host','guest'],seat=options.netplayPlayer;localSeat=seat;localPoint=false;lastPlaying=false;menuChoice=0;
  let starting=true;
  const mixed=new URL(options.netplayUrl).searchParams.get('pc98Native')==='1';
  let channel,inbox;
  if(!mixed){
   transport=createManagedTransport(options,roles,error=>starting?inbox.fail(error):report(error));
   channel=transport.channelFor(roles[1-seat]);inbox=prepareRoomChannel(channel);
   transport.connect();
  }
  const [native,module]=await Promise.all([prepareEngine(signal),loadRollbackCore(),inbox?.opened]);signal.throwIfAborted();engine=native;
  bgm=createNativeMusic({onError:error=>__eaglerPC98Emit({event:'music-error',message:error.message}),source:options.musicSource,muted:music==='none',readTrack:readMusicTrack});engine._th03_classic_external_music(1);
  setRoomRules(engine,options.netplayDifficulty,options.netplaySeed);const result=engine._th03_classic_create_versus();if(result!==1)throw Error('原生游戏启动失败：'+result);if(typeof options.th03ReducedFlash==='boolean')engine._th03_classic_reduced_flash(+options.th03ReducedFlash);
  bgm.setSource(nativeMusicSource(engine._th03_classic_music_source(),options.musicSource??'original'));
  bgm.setMasterVolume(engine._th03_classic_master_volume());bgm.setMusicVolume(engine._th03_classic_music_volume());
  bootToSelection(engine,bgm);
  const input=globalThis.__eaglerPC98Input;
  input.menuPointer=menuPointer;
  const sessionURL=new URL(options.netplayUrl),session=sessionURL.searchParams.get('room')+'/'+sessionURL.searchParams.get('run');
  const restartVote=mixed;
  const recorder=roomRecorder=createRoomRecorder({restartVote,onSaved:({bytes,match})=>{if(match)parent.__eaglerCaptureReplayV1?.({game:'th03',session,replayScope:sessionURL.searchParams.get('replayScope')??undefined,start:match.start,bytes,epoch:Number(new URL(location.href).searchParams.get('runtimeEpoch'))});},focus:mixed?options.netplayDisableFocus===false:options.netplayDisableFocus!==true,...roomRules,memory:__eaglerPC98Files.memory,onError:error=>console.warn('TH03 replay:',error)});
  let replaySerial=0,reportedSerial=0,matchStart=-1,matchCharacters,pendingReplayMatch,awaitingSelection=false;
  let spectatorMatch,publication=Promise.resolve(),spectatorGeneration=0,spectatorBetween=false,spectatorFailed=false;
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
   const header={game:'03',players:2,version:1,spectatorInputOnly:true,nativeMatch:true,match:id,initial:btoa(binary),...(restartVote?{restartVote:true}:{}),tickMs:1000*9328/526315,focus:options.netplayDisableFocus!==true,showHitboxes:roomHitboxes,...roomRules};
   publication=publication.then(()=>{
    if(stopped||signal.aborted||spectatorFailed)return;
    const socket=globalThis.__th03PeerTransport?.relay;if(socket?.readyState!==1)throw Error('观战上传连接未就绪');
    socket.send(JSON.stringify({type:'spectator-session',session:id,seed:options.netplaySeed??0,generation,match:true}));
    publisher=own.publisher=createPc98SpectatorPublisher(header,tape,()=>globalThis.__th03PeerTransport?.relay,failSpectators,undefined,'match');
   }).catch(failSpectators);
  }
  const rollback=options.netplayAdonisMode===0,factory=mixed?(await import('./native-peer-match.mjs')).createPeerMatch:rollback?createRollbackMatch:createNativeMatch;
  const onShot=rollback&&!mixed?prepareShot(engine):undefined;
  const confirmedAudio=rollback&&!mixed?queueConfirmedAudio(commands=>{bgm.commands(commands);play(synthesizeConfirmedAudio(native,commands));},{onError:report}):undefined;
  const observeInput=mixed?undefined:(await import('./pc98-web-room.mjs')).takeRoomWait(options);
  const makeMatch=()=>factory({seat,module,observeInput,launch:options,core:mixed?undefined:new Pc98RollbackCore(module,timelineOptions(seat)),channel,engine,onShot,confirmedAudio,schedule:scheduleRecovery,sample:()=>{const playing=engine._th03_classic_scene()===9&&match?.pause.state.owner===null;if(playing!==lastPlaying){input.discardMotion();lastPlaying=playing;}let bits=input.sample({play:playing});if(mixed&&options.th03RapidFire===false)bits|=1024;if(menuChoice){bits=2048|menuChoice;menuChoice=0;}const motion=options.touchEnabled&&playing?input.motion():{};localPoint=playing&&roomHitboxes;return packTouch(bits,{...motion});},options:{restartVote,rapid:options.th03RapidFire!==false,focus:options.netplayDisableFocus!==true},
   onConfirmedInput(frame,inputs,meta){
    if(meta?.restartRequested)globalThis.__eaglerPC98Emit({event:'runtime-info',netplayRestartRequested:true});
    recorder.append(inputs,meta?.charge);
    if(meta?.scene===3){awaitingSelection=false;if(seat===0)finishSpectatorMatch();spectatorBetween=false;}
    if(matchStart<0&&!awaitingSelection&&meta?.scene===9){matchStart=frame;matchCharacters=meta.characters;}
    const serial=engine._th03_classic_replay_serial(),completed=matchStart>=0&&meta?.serial>reportedSerial&&(meta.winner===0||meta.winner===1);
    if(completed){const result={version:1,game:'th03',start:matchStart,frames:frame+1-matchStart,winner:meta.winner,characters:matchCharacters};
      pendingReplayMatch=result;reportedSerial=meta.serial;matchStart=-1;awaitingSelection=true;
      globalThis.__eaglerPC98Emit({event:'runtime-info',match:result});
    }else if(seat===0&&matchStart>=0&&(frame-matchStart)%3385===0)globalThis.__eaglerPC98Emit({event:'runtime-info',match:{version:1,game:'th03',start:matchStart,frames:frame+1-matchStart}});
    if(serial>replaySerial){replaySerial=serial;recorder.save(engine,pendingReplayMatch);pendingReplayMatch=undefined;}
    if(seat!==0||mixed)return;
    if(!spectatorFailed&&!spectatorBetween&&!spectatorMatch&&meta?.scene===9&&meta.native&&meta.replaySamples>0){
     try{beginSpectatorMatch();}catch(error){console.warn('观战发布：',error);spectatorBetween=true;}
    }
    if(spectatorMatch&&meta?.scene!==3){
     const rows=spectatorMatch.rows;
     if(rows.length<216000){rows.push({inputs,native:meta.native,appliedInputs:meta.appliedInputs,surrender:meta.surrender,...(meta.charge?{charge:meta.charge}:{}),scene:meta.scene===9?1:0,round:meta.scene===9?meta.round:-1});spectatorMatch.publisher?.kick();}
     else failSpectators(Error('观战历史已达上限'));
    }
    if(completed)finishSpectatorMatch();
   },
   onFrame(_frame,pcm,commands){bgm?.commands(commands);play(pcm);},onError:report});
  match=mixed?makeMatch():inbox.attach(makeMatch);
  starting=false;if(stopped)throw Error('连接已关闭');
  document.querySelector('#cover').hidden=true;
  canvas().addEventListener('pointerdown',clickMenu);canvas().addEventListener('pointerdown',unlock);canvas().focus();
  addEventListener('keydown',unlock,{once:true});
  advance=(rollback?nativePresentationClock:nativeRoomFrameClock)(()=>{if(stopped)return;try{return match.tick();}catch(error){report(error);}});
  timer=setInterval(()=>{if(document.hidden)advance?.(performance.now());},TH03_TICK_MS);
  animation=requestAnimationFrame(draw);
 },
 unlock,
 pacing(){return match?.pacing;},
 health(){globalThis.th03NativeFrame=match?.frame??viewer?.frame??0;const scene=engine?._th03_classic_scene()??0,pause=match?.pause?.state,paused=pause?.owner!=null;globalThis.th03SyncState={phase:scene===9?1:0,selecting:scene===3,paused,pauseSeat:pause?.owner??null,pauseSelection:pause?.choice??0};const players=engine?[{seat:0,x:engine._th03_classic_point_x(),y:engine._th03_classic_point_y()},{seat:1,x:engine._th03_classic_point_x2(),y:engine._th03_classic_point_y2()}].filter(p=>p.x>=0&&p.y>=0):[];return {roomRules,reducedFlash:!!((engine?._th03_classic_options()??0)&8),frames,presentedFrame:drawnFrame??0,predictionLimit:match?.predictionLimit??0,gameFrame:match?.frame??viewer?.frame??0,frame:match?.frame??viewer?.frame??0,confirmed:match?.confirmed??match?.frame??0,confirmedInput:match?.confirmedInput??[],rollbacks:match?.rollbacks??0,running:!!match?.running,scene,paused,pause,players,showHitboxes:roomHitboxes,visibleHitPoints:roomHitboxes?players.map(player=>player.seat):[],localHitPoint:localPoint,audio:{state:audio?.state??'suspended',music:bgm?.track??null,musicPlaying:bgm?.playing??false}};},
 files:message=>globalThis.__eaglerPC98FileCommands(message),
 async playback(message){if(__eaglerPC98Options().replayViewer){
  if(['pause','play','seek','rate'].includes(message.action)){if(!replayPlayer)throw Error('请先选择录像');return {playback:await replayPlayer.control(message.action,message.value)};}
  const path=message.path?.replace(/^\/savesth03(?:mp)?\//,'');const bytes=__eaglerPC98Files.memory.get(path);if(!bytes)throw Error('录像文件不存在');const replay=await decodeReplay(bytes);if(replay.mode==='solo')throw Error('录像不属于多人模式');
  if(message.action==='inspect')return {description:{name:path.split('/').pop(),character:-1,difficulty:-1,stages:[{id:0,score:null,frames:replay.rows.length}]}};
  if(message.action!=='open'||message.stage!==undefined&&message.stage!==0)throw Error('录像命令无效');
  replayPlayer?.stop();clearInterval(timer);cancelAnimationFrame(animation);let driver;
  replayPlayer=createNativeReplayPlayer({replay,path,async boot(){engine?._th03_classic_destroy();engine=await prepareEngine();const opts=__eaglerPC98Options();bgm?.stop();bgm=createNativeMusic({onError:error=>__eaglerPC98Emit({event:'music-error',message:error.message}),source:opts.musicSource,muted:musicMode==='none',readTrack:readMusicTrack});setRoomRules(engine,replay.difficulty,replay.seed);engine._th03_classic_external_music(1);if(engine._th03_classic_create_versus()!==1)throw Error('原生游戏启动失败');if(typeof opts.th03ReducedFlash==='boolean')engine._th03_classic_reduced_flash(+opts.th03ReducedFlash);bootToSelection(engine,bgm);bgm.unlock(audio);driver=createConfirmedDriver(engine,{focus:replay.focus,restartVote:replay.restartVote===true});},step(row,_frame,audible){driver.step(row.slice(0,2),row.length===4?row.slice(2):undefined);localSeat=0;localPoint=showHitPoint({playing:engine._th03_classic_point_x()>=0,focus:driver.focus[0],focusPoint:__eaglerPC98Options().focusHitboxEnabled,always:__eaglerPC98Options().alwaysHitbox});if(audible){bgm?.commands(engine.HEAPU8.slice(engine._th03_classic_audio_commands(),engine._th03_classic_audio_commands()+engine._th03_classic_audio_command_count()*4));play();}},onState:state=>globalThis.__eaglerPC98Emit({event:'runtime-info',playback:state}),onFrame(){},onError:report});
  match={get pause(){return driver?.pause;},stop(){},get frame(){return replayPlayer?.state().frame??0;}};canvas().addEventListener('pointerdown',unlock);addEventListener('keydown',unlock,{once:true});animation=requestAnimationFrame(draw);return {playback:await replayPlayer.start()};
 }if(!viewer||message.run!==run)throw Error('观战对局已改变');if(message.action==='pause'){viewer.pause(true);bgm.setOutputEnabled(false);}else if(message.action==='play')viewer.pause(false);else if(message.action==='live'){viewer.live();bgm.setOutputEnabled(false);}else if(message.action==='seek'){viewer.seek(message.frame);bgm.setOutputEnabled(false);}else throw Error('观战命令无效');spectatorReport();return {};},
 stop,
};
