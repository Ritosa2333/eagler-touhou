let managedFrames=0,managedEnded=false,soloControls;
function managedResultReady(){return !!soloControls?.ready(performance.now());}
function nativeSample(menu){return globalThis.__eaglerPC98Input.nativeSample?.({menu})??globalThis.__eaglerPC98Input.sample();}
function buttons(){return [soloControls.buttons(globalThis.__eaglerPC98Input.localSample())>>>0,0,0];}
function managedMenuInput(){
 if(!started||configuring||managedEnded)return;
 const menu=core.th_get(50,0),phase=core.th_get(0,0);
 const bits=nativeSample(!!menu),now=performance.now();
 const local=opening||scene?globalThis.__eaglerPC98Input.localSample():0;
 const action=soloControls.sample(menu,phase,bits,local,!!opening,!!scene,!!pauseRelease||now<menuDelay,now);
 if(action===-2)openingInput();
 else if(action===-3)setPaused(!paused);
 else if(action===-4){core.th_continue();updatePhase();}
 else if(action>=0)menuInput(action);
}
async function managedExit(){if(managedEnded)return;managedEnded=true;nativeRecorder?.finish('退出');managedAPI.stop();globalThis.__eaglerPC98Emit({event:'exit',code:0});}
export const managedAPI={
 async start({options,music}){if(options.replayPath)throw Error('TH01 原生命令录像播放器尚未接入');const response=await fetch(new URL('solo-controls.wasm',import.meta.url));
  if(!response.ok)throw Error('TH01 input controller unavailable');
  soloControls=(await WebAssembly.instantiate(await response.arrayBuffer())).instance.exports;
  musicWanted=music!=='none';$('players').value='1';$('startStage').value='normal';globalThis.__eaglerPC98Input.clear();loadScores();managedEnded=false;await begin();soloControls.begin(nativeSample(true));present();},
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
