import {openCoopReplaySave} from '../runtime/coop-replay-save.mjs';
import {createCoopLocalReplays} from '../runtime/coop-local-replays.mjs';
import {coopReplayFileName,listCoopReplayFiles,readCoopReplayFiles} from '../../th128/site/runtime/coop-replay-shelf.mjs';
import {createCoopTitleMusic} from '../runtime/coop-title-music.mjs';
import {createCoopResult} from '../runtime/coop-result.mjs';
import {openManagedPauseArt} from '../runtime/coop-pause-art.mjs';
import {mountLauncherSession} from '../../th128/site/runtime/launcher-session.mjs';
import {readManagedProgram,readManagedProgramBytes} from '../runtime/managed-program.mjs';
import {openManagedTh128StageResources} from '../runtime/managed-stage-resources.mjs';
import {mountManagedTh128Room} from '../runtime/managed-room.mjs';
import {openAuthorPeerLink} from '../runtime/author-peer.mjs';
import {createManagedView} from '../runtime/managed-view.mjs';
import {launchManagedRun} from '../runtime/managed-run.mjs';
import {makeTh128ReplayFile} from '../runtime/replay-file.mjs';
import {createManagedTh128Replay} from '../runtime/managed-replay-menu.mjs';
import {historyRules} from '../runtime/confirmed-history.mjs';

const canvas=document.querySelector('#game'),status=document.querySelector('#status'),titleControls=document.querySelector('#title-controls');
const owner=new AbortController(),{signal}=owner;
const byId=id=>document.getElementById(id);
let resources=null,view=null,bridge=null,replay=null;
let roomLaunch=0,activeRun=null,postrunReview=false,roomTitle=false,titleMusic=null,titleMusicEnabled=false,shelf=null;
let audioLevels={music:1,effects:1};
function setAudioLevels(music,effects){
  if(signal.aborted||![music,effects].every(value=>Number.isFinite(value)&&value>=0&&value<=1))return;
  audioLevels={music,effects};
  titleMusic?.setAudioLevels(audioLevels);activeRun?.setAudioLevels(audioLevels);
}
const results=createCoopResult({signal,
  makeFile:bytes=>makeTh128ReplayFile(bytes,resources.build),
  publish:replayResult=>bridge?.runtimeInfo({replayResult}),
  onError:error=>show(String(error.message??error)),
});
async function closeReview(owner){
  replay.close();
  const shown=await view.presentTitle(owner,{once:true});
  owner.throwIfAborted();
  if(!shown)throw Error('Replay view did not close');
  postrunReview=false;results.suspend(false);
}
async function sharedReplayCommand(data,owner){
  if(data.action==='close'&&postrunReview){await closeReview(owner);return {};}
  if(['result-save','result-download','result-review'].includes(data.action)){
    const file=results.file();
    if(!file)throw Error('This match has no recording');
    if(data.action==='result-download')return {file};
    if(data.action==='result-save'){await shelf.save(file);owner.throwIfAborted();results.saved(file);return {};}
    const launch=roomLaunch;
    results.suspend(true);postrunReview=true;
    try{
      await activeRun?.close();
      owner.throwIfAborted();
      if(launch!==roomLaunch||!postrunReview)throw new DOMException('Match changed','AbortError');
      replay.start(true);
      return await replay.command({action:'open',path:'replay/'+file.name,file});
    }catch(error){
      if(launch===roomLaunch&&postrunReview&&!owner.aborted)await closeReview(owner);
      throw error;
    }
  }
  if(data.action==='relocate')coopReplayFileName(data.target);
  return replay.command({...data,file:undefined});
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
  if(command==='list')return {files:await listCoopReplayFiles(indexedDB)};
  if(command!=='read')throw Error('Unknown replay file command');
  const [row]=await readCoopReplayFiles(indexedDB,path);
  owner.throwIfAborted();
  if(!row)throw Error('Replay file was not found');
  return {path,bytes:Array.from(row.bytes)};
}
byId('title-replay').addEventListener('click',()=>{
  if(roomTitle&&canvas.dataset.scene==='title')bridge.runtimeInfo({replayWorkspaceRequested:true});
},{signal});
function returnToRoom(){void bridge.requestRoomReturn().catch(report);}
function nativeResult(action){if(action==='end'||action==='restart')returnToRoom();}
function show(message){status.textContent=message;status.hidden=!message;}
function report(error){if(!signal.aborted){show(String(error.message??error));bridge?.reportError(error);}}
async function dispose(){
  if(signal.aborted)return;
  owner.abort();
  if(window.Module?.eaglerSetAudioLevels===setAudioLevels)delete window.Module.eaglerSetAudioLevels;
  try{view?.close();}finally{resources?.close();}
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
  (window.Module??={}).eaglerSetAudioLevels=setAudioLevels;
  replay=createManagedTh128Replay({build:resources.build,signal,
    async readFile({path,bytes,file}){
      const name=coopReplayFileName(path);
      if(file)return file;
      if(bytes!==undefined){
        if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>8*1024*1024)throw Error('Invalid multiplayer replay bytes');
        return new File([bytes],name);
      }
      const [row]=await readCoopReplayFiles(indexedDB,path);
      if(!row)throw Error('Replay file was not found');
      return new File([row.bytes],name);
    },
    openWorld:async(wire,replaySignal)=>{
      const scene=await view.openWorld(historyRules(wire),replaySignal,{confirmedOnly:true});return {scene,engine:scene};
    },
    render({scene},seat,frame){
      if(!scene.display(seat,frame,0))return false;
      canvas.dataset.scene='replay';return true;
    },
    onState:playback=>bridge.runtimeInfo({playback}),
    onError:error=>show(String(error.message??error)),
  });
  bridge=mountManagedTh128Room({identity:resources.identity,window,document,location,verifyMounts:resources.verifyMounts,
    async launchViewer({signal:replaySignal}){
      titleControls.hidden=true;
      const shown=await view.presentTitle(replaySignal,{once:true});
      if(shown){replay.start();show('');}
      return shown;
    },
    playback:sharedReplayCommand,hasLocalPlayback:()=>postrunReview||!!results.file(),files:sharedReplayFiles,
    async presentTitle({config,signal:roomSignal}){
      titleMusicEnabled=config?.music==='ogg';
      roomTitle=false;activeRun=null;postrunReview=false;results.clear();replay.close();const drawn=await view.presentTitle(roomSignal);
      if(drawn){roomTitle=true;titleControls.hidden=false;titleMusic.show(titleMusicEnabled);show('');}return drawn;
    },
    async launchRoom({room,present,signal,config}){
      const launch=++roomLaunch;
      roomTitle=false;titleMusic.hide();view.stopTitle();replay.close();titleControls.hidden=true;show('正在连接房间…');
      activeRun=null;postrunReview=false;results.clear();activeRun=await launchManagedRun({room,canvas,view,onLocalResult:value=>{if(!signal.aborted)void results.show(value);},
        onNativeResult:nativeResult,
        onReplaySaveActive(active){if(launch===roomLaunch&&!signal.aborted)results.suspend(active);},
        openReplaySave:(bytes,options)=>openCoopReplaySave({bytes,...options,resources,factory:coopFactory,shelf,
          onError(error){show('录像保存失败：'+String(error.message??error));}}),
        openPauseArt:owner=>openManagedPauseArt({resources,factory,signal:owner}),build:resources.build,signal,soundResources:resources,audioEventTargets:gestureTargets,audioLevels:()=>audioLevels,musicEnabled:config.music==='ogg',
        limitPresentationTo60:config.options?.limitPresentationTo60!==false,
        touchFocusMode:config.options?.touchFocusMode,initialTouchSensitivity:config.options?.touchSensitivity,
        present(actual,path){const acknowledged=present(actual,path);if(acknowledged){show('');canvas.focus({preventScroll:true});}return acknowledged;},
        onError:report,onStatus:value=>{if(value.replaySaveError)show('录像保存菜单无法打开：'+value.replaySaveError);else bridge.runtimeInfo(value);},
        async openPeer(selection,onMessage,ownerSignal){
          const module=await peerFactory({wasmBinary:peerWasm,eaglerOptions:selection.transport});ownerSignal.throwIfAborted();
          return openAuthorPeerLink({module,room:selection,onMessage,signal:ownerSignal});
        }});activeRun.setAudioLevels(audioLevels);return activeRun;
    },disposeResources:dispose,
  });
  if(!bridge?.markReady())throw new Error('多人游戏需要由启动器加载');
  show('等待启动器准备房间…');
  bridge.runtimeInfo({version:'th128-managed-mp/1',packageRevision:resources.revision,runtimeGeneration:resources.identity.generation});
}catch(error){
  if(!signal.aborted){bridge??=mountLauncherSession();report(error);await dispose();}
}
