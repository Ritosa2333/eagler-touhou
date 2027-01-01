import {NativeLockstep} from './native-lockstep.mjs';
import {createMatchInput} from './native-match-input.mjs';

// Both peers drive the complete native lifecycle using the same accepted ticks.
export function createNativeMatch({seat, core, channel, engine, sample, observeInput, options = {}, onFrame = () => {}, onConfirmedInput = () => {}, onError = () => {}, now = () => performance.now()}) {
  const input = createMatchInput(engine, options);
  let running = true, frames = 0, lastProgress = now();
  function progress() {
    frames++;
    lastProgress = now();
    observeInput?.(false,lastProgress);
  }
  function stop() {
    running = false;
    sync.close();
    observeInput?.(false,now());
  }
  function fail(error) {
    stop();
    onError(error);
  }
  const metadata=()=>({replaySamples:engine._th03_semantic_replay_samples?.()??0,scene:engine._th03_classic_scene?.()??0,round:engine._th03_semantic_round?.()??-1,serial:engine._th03_classic_match_serial?.()??0,characters:[engine._th03_selection_index?.(0)??-1,engine._th03_selection_index?.(1)??-1],winner:engine._th03_classic_match_winner?.()??-1});
  const digest = () => {
    return engine._th03_classic_scene?.()===9?(engine._th03_semantic_state_hash?.()??0)>>>0:0;
  };
  const sync = new NativeLockstep({seat, core, send:message=>channel.send(message), digest:engine._th03_classic_pixels?digest:undefined, onError:fail, step(inputs,frame) {
    const recordedInputs=[...inputs];
    const {menu,native,appliedInputs,surrender}=input.prepare(inputs,frame);
    if(menu.paused)return ()=>{progress();onConfirmedInput(frame,recordedInputs,{...metadata(),native:null,restartRequested:menu.restartRequested&&menu.seat===seat});onFrame(frame,new Int32Array(0));};
    const result = engine._th03_classic_step_pair(...native);
    if (result !== 0) { fail(Error('游戏结束或同步失败：'+result)); return; }
    return ()=>{progress(); onConfirmedInput(frame,recordedInputs,{...metadata(),native,appliedInputs,surrender});onFrame(frame,undefined,engine.HEAPU8?.slice(engine._th03_classic_audio_commands?.(),(engine._th03_classic_audio_commands?.()??0)+(engine._th03_classic_audio_command_count?.()??0)*4));};
  }});
  channel.onmessage = event=>sync.receive(event.data);
  channel.onclose = () => { if (running) fail(Error('另一位玩家已断开')); };
  return {tick() {
    if (!running) return;
    if (!observeInput && now()-lastProgress > (frames===0 ? 45000 : 10000)) {
      fail(Error('另一位玩家连接超时'));
      return;
    }
    if (sync.local === null) sync.submit(sample() + (options.rapid === false ? 1024 : 0));
    if (sync.local !== null) observeInput?.(true,now());
  }, stop,
    get pause(){return input.pause;},get frame(){return frames;}, get running(){return running;}};
}
