import {createLocalReplay} from '../../../common/browser/local-replay.mjs';
import {historyRules} from './confirmed-history.mjs';
import {readTh128ReplayFile} from './replay-file.mjs';
import {openTh128ReplayPlayback} from './replay-playback.mjs';

// The shared player owns the commands, clock and UI state. The adapter only
// opens the confirmed tape and presents the requested seat of the native World.
export function createManagedTh128Replay({build,signal,readFile,openWorld,render,onState,onError,clock}){
  let host=null,controller=null,world=null,stageId=1;

  function close(){
    const active=host;
    host=null;controller?.abort();controller=null;
    active?.close();world?.close();world=null;
    if(active)onState(null);
  }
  function start(inGameReview=false){
    close();signal.throwIfAborted();
    const lifetime=new AbortController();
    controller=lifetime;
    const owner=AbortSignal.any([signal,lifetime.signal]);
    host=createLocalReplay({
      ...clock,
      async resolveReplay(message){
        const file=await readFile(message);
        owner.throwIfAborted();
        const {tape}=await readTh128ReplayFile(file,build);
        owner.throwIfAborted();
        const {rules}=tape.header,stage=historyRules(rules).stageId;
        const description={name:file.name,character:0,difficulty:rules.difficulty??1,
          stages:[{id:stage,frames:tape.status().nextFrame,score:null}]};
        let opened=null;
        return {description,async open(){
          owner.throwIfAborted();
          if(opened && world===opened){
            if(!await opened.restart())throw Error('Replay could not restart');
            owner.throwIfAborted();return;
          }
          const candidate=await openTh128ReplayPlayback({tape,openWorld,render,signal:owner});
          owner.throwIfAborted();
          world?.close();world=opened=candidate;stageId=stage;
        }};
      },
      state(){
        const {frame,total,seat,seatCount=2}=world.status();
        return {frame,total,ended:frame>=total,startStage:stageId,stage:world.stage()??stageId,stageStarts:world.chapters(),
          perspective:seat,perspectives:seatCount};
      },
      step:show=>world.stepFrame(show),
      rewind:frame=>world.rewindToChapter(frame),
      present:()=>world.present(),
      stopLoop:()=>{},
      relocate:()=>{},
      perspective:seat=>world.selectSeat(seat),
      pauseAfterSeek:true,
      deferPresentation:()=>true,
      onState:state=>onState(state?{...state,inGameReview}:null),
      onError,
    });
  }
  signal.addEventListener('abort',close,{once:true});
  return Object.freeze({start,close,command(data){
    if(!host)throw Error('Replay workspace is not ready');
    return host.command(data);
  }});
}
