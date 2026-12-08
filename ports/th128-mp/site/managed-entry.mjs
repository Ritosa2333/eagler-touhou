import {openCoopReplaySave} from '../runtime/coop-replay-save.mjs';
import {coopReplayFileName,createCoopLocalReplays,readCoopReplayFiles} from '../runtime/coop-local-replays.mjs';
import {createCoopTitleMusic} from '../runtime/coop-title-music.mjs';
import {bindCoopResult} from '../runtime/coop-result.mjs';
import {openManagedPauseArt} from '../runtime/coop-pause-art.mjs';
import {mountLauncherSession} from '../../th128/site/runtime/launcher-session.mjs';
import {readManagedProgram,readManagedProgramBytes} from '../runtime/managed-program.mjs';
import {openManagedTh128StageResources} from '../runtime/managed-stage-resources.mjs';
import {mountManagedTh128Room} from '../runtime/managed-room.mjs';
import {openAuthorPeerLink} from '../runtime/author-peer.mjs';
import {createManagedView} from '../runtime/managed-view.mjs';
import {launchManagedRun} from '../runtime/managed-run.mjs';
import {makeTh128ReplayFile,readTh128ReplayFile} from '../runtime/replay-file.mjs';
import {createManagedReplayMenu} from '../runtime/managed-replay-menu.mjs';
import {historyRules} from '../runtime/confirmed-history.mjs';

const canvas=document.querySelector('#game'),status=document.querySelector('#status'),titleControls=document.querySelector('#title-controls');
const owner=new AbortController(),{signal}=owner;
const byId=id=>document.getElementById(id);
let resources=null,view=null,bridge=null,replay=null,downloadUrl=null,downloadTimer=null,replayFrame=null;
let sharedPlayback=null,lastSharedReport=-Infinity;
function scheduleReplay(){
  const phase=replay?.status().playback?.phase;
  if(signal.aborted||document.hidden||!['playing','seeking'].includes(phase)){
    if(replayFrame!==null)cancelAnimationFrame(replayFrame);replayFrame=null;return;
  }
  if(replayFrame===null)replayFrame=requestAnimationFrame(now=>{replayFrame=null;replay.advance(now,!document.hidden);scheduleReplay();});
}
function refreshReplay(state){
  publishSharedReplay(state);scheduleReplay();
}
function clearSharedReplay(){
  if(!sharedPlayback)return;
  sharedPlayback=null;bridge.runtimeInfo({playback:null});
}
function publishSharedReplay(state,force=false){
  const current=state.playback;
  if(!sharedPlayback||!current)return;
  const now=performance.now(),key=[current.phase,current.seat,current.target,current.total].join(':');
  if(!force&&sharedPlayback.key===key&&now-lastSharedReport<200)return;
  sharedPlayback.key=key;lastSharedReport=now;
  const {path,description}=sharedPlayback;
  bridge.runtimeInfo({playback:{kind:'replay',path,description,difficulty:description.difficulty,stage:description.stages[0].id,
    frame:current.frame,total:current.total,paused:current.phase!=='playing',ended:current.phase==='ended',
    target:current.target??null,seeking:['seeking','opening'].includes(current.phase),rate:1,rateControl:false,
    perspective:current.seat,perspectives:current.seatCount??2,fileRelocation:1,inGameReview:postrunReview}});
}
async function sharedReplayCommand(data,owner){
  const {action,path}=data;
  if(action==='close'&&postrunReview){
    if(!await replay.returnToTitle())throw Error(replay.status().error??'Replay view did not close');
    clearSharedReplay();return {};
  }
  if(action==='inspect'||action==='open'){
    const name=coopReplayFileName(path);
    if(data.bytes!==undefined&&(!(data.bytes instanceof Uint8Array)||data.bytes.length>8*1024*1024))throw Error('Invalid multiplayer replay bytes');
    const row=data.bytes?{bytes:data.bytes}:(await readCoopReplayFiles(indexedDB,path))[0];
    if(!row)throw Error('Replay file was not found');
    const file=new File([row.bytes],name);
    const {tape}=await readTh128ReplayFile(file,resources.build);
    owner.throwIfAborted();
    const {rules}=tape.header,stage=rules.route==='EX'?16:1;
    const description={name,character:0,difficulty:rules.difficulty??1,
      stages:[{id:stage,frames:tape.status().nextFrame,score:null}]};
    if(action==='inspect')return {description};
    if(data.stage!==undefined&&data.stage!==stage)throw Error('Recorded stage is unavailable');
    const previous=sharedPlayback;sharedPlayback=null;
    if(!await replay.open(file)){sharedPlayback=previous;throw Error(replay.status().error??'Replay did not open');}
    sharedPlayback={path,description};lastSharedReport=-Infinity;
    await replay.act('play');publishSharedReplay(replay.status(),true);
  }else{
    if(!sharedPlayback)throw Error('No active replay');
    if(action==='relocate'){
      coopReplayFileName(data.target);
      if(path!==sharedPlayback.path)throw Error('Active replay path changed');
      sharedPlayback.path=data.target;
    }else{
      if(!['play','pause','seek','perspective'].includes(action))throw Error('Unsupported replay control');
      const {phase}=replay.status().playback;
      if(action==='play'&&phase==='ended')await replay.act('restart');
      const accepted=await replay.act(action==='perspective'?'seat':action,data.value);
      if(!accepted&&!(action==='pause'&&phase==='paused'))throw Error(replay.status().error??'Replay control was not applied');
    }
    publishSharedReplay(replay.status(),true);
  }
  return {};
}
async function sharedReplayFiles({command,data,signal:owner}){
  const {path,bytes}=data;
  owner.throwIfAborted();
  if(command==='remove'){await shelf.remove(path);return {removed:true};}
  if(command==='write'){
    const name=coopReplayFileName(path);
    if(!Array.isArray(bytes)||!bytes.length||bytes.length>8*1024*1024||!bytes.every(n=>Number.isInteger(n)&&n>=0&&n<=255))
      throw Error('Invalid multiplayer replay bytes');
    await shelf.save(new File([Uint8Array.from(bytes)],name),null,path);return {};
  }
  if(command==='sync')return {changed:false};
  const rows=await readCoopReplayFiles(indexedDB,command==='read'?path:undefined);
  owner.throwIfAborted();
  if(command==='list')return {files:rows.map(({bytes,...row})=>row)};
  if(command!=='read'||!rows[0])throw Error('Replay file was not found');
  return {path,bytes:Array.from(rows[0].bytes)};
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)replay?.advance(performance.now(),false);scheduleReplay();},{signal});
function releaseDownload(){
  if(downloadTimer!==null)clearTimeout(downloadTimer);downloadTimer=null;
  if(downloadUrl!==null)URL.revokeObjectURL(downloadUrl);downloadUrl=null;
}
signal.addEventListener('abort',releaseDownload,{once:true});
let roomLaunch=0;
let activeRun=null,postrunReview=false,roomTitle=false,titleMusic=null,titleMusicEnabled=false,shelf=null;
function exportReplay(file){
  if(signal.aborted||downloadUrl!==null)return;
  downloadUrl=URL.createObjectURL(file);
  const link=document.createElement('a');link.href=downloadUrl;link.download=file.name;
  try{link.click();downloadTimer=setTimeout(releaseDownload,1500);}catch(error){releaseDownload();report(error);}
}
const results=bindCoopResult({panel:byId('coop-result'),caption:byId('coop-result-label'),save:byId('save-replay'),download:byId('coop-download-replay'),review:byId('coop-review'),open:byId('coop-open-replay'),back:byId('coop-back-room')},{signal,
  makeFile:bytes=>makeTh128ReplayFile(bytes,resources.build),exportFile:exportReplay,returnRoom:returnToRoom,
  async save(file){
    const launch=roomLaunch,run=activeRun;
    try{await shelf.save(file);}
    catch(error){if(launch===roomLaunch&&run===activeRun&&!signal.aborted)show('录像保存失败：'+String(error.message??error));}
  },
  async enterReplay(file){
    try{
      if(!file){if(await bridge.requestRoomReturn())bridge.runtimeInfo({replayWorkspaceRequested:true});return;}
      await activeRun?.close();
      postrunReview=true;replay.enter();
      await sharedReplayCommand({action:'open',path:'replay/'+file.name,bytes:new Uint8Array(await file.arrayBuffer())},signal);
    }catch(error){
      if(postrunReview)await replay.returnToTitle();
      else results.restore();
      if(!signal.aborted)show(String(error.message??error));
    }
  }});
byId('title-replay').addEventListener('click',()=>{
  if(roomTitle&&canvas.dataset.scene==='title')bridge.runtimeInfo({replayWorkspaceRequested:true});
},{signal});
function returnToRoom(){void bridge.requestRoomReturn().catch(report);}
function nativeResult(action){if(action==='end'||action==='restart')returnToRoom();}
function show(message){status.textContent=message;status.hidden=!message;}
function report(error){if(!signal.aborted){show(String(error.message??error));bridge?.reportError(error);}}
async function dispose(){
  if(signal.aborted)return;
  owner.abort();scheduleReplay();try{view?.close();}finally{resources?.close();}
}
window.addEventListener('pagehide',()=>{void dispose();},{once:true});

try{
  const page=location.href,program=await readManagedProgram(page,{signal});
  const executable=new Map(Object.values(program).filter(pin=>pin?.url).map(pin=>[pin.url,pin]));
  resources=await openManagedTh128StageResources({program,signal,
    async loadProgram(path,childSignal){return readManagedProgramBytes(executable.get(path),page,{signal:childSignal});}});
  shelf=createCoopLocalReplays({build:resources.build,signal});
  const {default:factory}=await import(resources.url('core'));
  // These files are in the same independently identified Runtime generation
  // as the entry. Do not accept the package's data files as program code.
  await readManagedProgramBytes(program.peer,page,{signal});
  const peerWasm=await readManagedProgramBytes(program.peerWasm,page,{signal});
  const {default:peerFactory}=await import(program.peer.url);
  const coopFactory=program.gameplay==='same-stage-coop'?(await import(resources.url('coopCore'))).default:null;
  view=await createManagedView({canvas,textCanvas:byId('stage-text'),resources,factory,coopFactory,signal,onError:report});
  const gestureTargets=[window];try{if(window.parent!==window&&window.parent.location.origin===location.origin)gestureTargets.push(window.parent);}catch{}
  titleMusic=createCoopTitleMusic({resources,signal,eventTargets:gestureTargets,onState:value=>{canvas.dataset.roomMusic=value;},onError:error=>console.warn('Room title audio:',error.message)});
  replay=createManagedReplayMenu({build:resources.build,signal,
    openWorld:async(wire,replaySignal)=>{
      const scene=await view.openWorld(historyRules(wire),replaySignal,{confirmedOnly:true});return {scene,engine:scene};
    },
    render({scene},seat,frame){scene.display(seat,frame,0);canvas.dataset.scene='replay';},
    restoreTitle:async replaySignal=>{const shown=await view.presentTitle(replaySignal,{once:postrunReview});if(shown&&postrunReview){postrunReview=false;results.restore();}else if(shown&&roomTitle)titleMusic.show(titleMusicEnabled);return shown;},onChange:refreshReplay});
  bridge=mountManagedTh128Room({identity:resources.identity,window,document,location,verifyMounts:resources.verifyMounts,
    async launchViewer({signal:replaySignal}){
      titleControls.hidden=true;
      const shown=await view.presentTitle(replaySignal,{once:true});
      if(shown){replay.enter();show('');}
      return shown;
    },
    playback:sharedReplayCommand,hasLocalPlayback:()=>postrunReview,files:sharedReplayFiles,
    async presentTitle({config,signal:roomSignal}){
      titleMusicEnabled=config?.music==='ogg';
      roomTitle=false;activeRun=null;postrunReview=false;clearSharedReplay();results.suspend(false);results.hide();replay.suspend();const drawn=await view.presentTitle(roomSignal);
      if(drawn){roomTitle=true;titleControls.hidden=false;titleMusic.show(titleMusicEnabled);show('');}return drawn;
    },
    async launchRoom({room,present,signal,config}){
      const launch=++roomLaunch;
      roomTitle=false;titleMusic.hide();view.stopTitle();replay.suspend();titleControls.hidden=true;show('正在连接房间…');
      activeRun=null;postrunReview=false;results.suspend(false);results.hide();activeRun=await launchManagedRun({room,canvas,view,onLocalResult:value=>{if(!signal.aborted)void results.show(value.result==='team-over'?null:value);},
        onNativeResult:nativeResult,
        onReplaySaveActive(active){if(launch===roomLaunch&&!signal.aborted)results.suspend(active);},
        openReplaySave:(bytes,options)=>openCoopReplaySave({bytes,...options,resources,factory:coopFactory,shelf,
          onError(error){show('录像保存失败：'+String(error.message??error));}}),
        openPauseArt:owner=>openManagedPauseArt({resources,factory,signal:owner}),build:resources.build,signal,soundResources:resources,audioEventTargets:gestureTargets,musicEnabled:config.music==='ogg',
        limitPresentationTo60:config.options?.limitPresentationTo60!==false,
        touchFocusMode:config.options?.touchFocusMode,initialTouchSensitivity:config.options?.touchSensitivity,
        present(actual,path){const acknowledged=present(actual,path);if(acknowledged){show('');canvas.focus({preventScroll:true});}return acknowledged;},
        onError:report,onStatus:value=>{if(value.replaySaveError)show('录像保存菜单无法打开：'+value.replaySaveError);else bridge.runtimeInfo(value);},
        async openPeer(selection,onMessage,ownerSignal){
          const module=await peerFactory({wasmBinary:peerWasm,eaglerOptions:selection.transport});ownerSignal.throwIfAborted();
          return openAuthorPeerLink({module,room:selection,onMessage,signal:ownerSignal});
        }});return activeRun;
    },disposeResources:dispose,
  });
  if(!bridge?.markReady())throw new Error('多人游戏需要由启动器加载');
  show('等待启动器准备房间…');
  bridge.runtimeInfo({version:'th128-managed-mp/1',packageRevision:resources.revision,runtimeGeneration:resources.identity.generation});
}catch(error){
  if(!signal.aborted){bridge??=mountLauncherSession();report(error);await dispose();}
}
