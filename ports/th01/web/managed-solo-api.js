let managedFrames=0,managedPrevious=0,managedEnded=false,managedResultSince=null,managedBlocked=0;
function managedResultReady(){return managedResultSince!==null&&performance.now()-managedResultSince>=450;}
function nativeSample(menu){return globalThis.__eaglerPC98Input.nativeSample?.({menu})??globalThis.__eaglerPC98Input.sample();}
function buttons(){return [globalThis.__eaglerPC98Input.localSample()&~managedBlocked,0,0];}
function managedMenuInput(){
 if(!started||configuring||managedEnded)return;
 const menu=core.th_get(50,0),phase=core.th_get(0,0);
 if(phase===2&&!menu){managedResultSince??=performance.now();}else managedResultSince=null;
 const bits=nativeSample(!!menu),edge=bits&~managedPrevious;managedPrevious=bits;
 if(opening||scene)managedBlocked=globalThis.__eaglerPC98Input.localSample();
 else managedBlocked&=(bits&15)|(bits&4096?16:0);
 if(opening){if(edge)openingInput();return;}
 if(scene||pauseRelease||performance.now()<menuDelay)return;
 if(core.th_get(50,0)){const key=edge&16?0:edge&32?1:edge&1?2:edge&2?3:edge&64?(core.th_get(50,0)===12?6:4):edge&4?4:edge&(8|128)?5:-1;if(key>=0)menuInput(key);}
 else if(edge&128)setPaused(!paused);else if(edge&(4|64)&&phase>=2&&(phase!==2||managedResultReady())){core.th_continue();updatePhase();}
}
async function managedExit(){if(managedEnded)return;managedEnded=true;nativeRecorder?.finish('退出');managedAPI.stop();globalThis.__eaglerPC98Emit({event:'exit',code:0});}
export const managedAPI={
 async start({options,music}){if(options.replayPath)throw Error('TH01 原生命令录像播放器尚未接入');musicWanted=music!=='none';$('players').value='1';$('startStage').value='normal';globalThis.__eaglerPC98Input.clear();loadScores();managedEnded=false;await begin();managedPrevious=nativeSample(true);present();},
 health(){return {frames:managedFrames,menu:core?.th_get(50,0),phase:core?.th_get(0,0),opening:opening?.phase(performance.now())??null,transition:scene?.kind??null,audio:{state:musicContext?.state??'suspended'}};},
 async files(message){
  // Outside a run the launcher can import or remove scores. Reading those
  // files must not replace them with the previous in-memory table.
  if(started&&!managedEnded&&core&&['sync','list','read'].includes(message.command)&&!stageSelection(sessionConfig?.startStage).practice){
   const data=new Uint8Array(core.memory.buffer,core.th_score_data(),core.th_score_size()).slice();
   await globalThis.__eaglerPC98Files.write('scores.dat',data);
  }
  return globalThis.__eaglerPC98FileCommands(message);
 },
 playback(){throw Error('TH01 原生命令录像播放器尚未接入');},
 stop(){managedEnded=true;configuring=true;release();stopEffects();stopMusicSource();nativeRecorder?.close();void musicContext?.suspend();},
};
