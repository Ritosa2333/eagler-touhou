import {playFull} from './native/full.mjs';
import {packTouch} from './touch-input.js';
import {nativeSettings} from './native-settings.mjs';

const virtualKeys = ['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyX','KeyZ','ShiftLeft','Escape','Enter'];
export function createNativeSolo({canvas,input,exit,fail,audioLevels}) {
  let player, saved, physical = 0;
  const sync = () => {
    if (!saved && player) saved=player.sync().finally(()=>{saved=undefined;});
    return saved;
  };
  return {
    async start(config) {
      player = await playFull(canvas,undefined,{
        hosted:true,settings:nativeSettings(config),audioLevels,touchMotion:()=>packTouch(0,input.motion()),
        dialogueFastForward:input.dialogueFastForward,
        onFocusLost() {physical=0;},
        beforeFrame(host) {
          if(!host.focused())return;
          host.sampleVirtual(input.sample({keyboard:false}),physical);
        },
        onExit() { void exit(sync()).catch(fail); },
      });
      canvas.focus();
    },
    inputScene:(x,y)=>player?.inputScene(x,y)??0,
    panelPointer:message=>player?.panelPointer(message),
    unlock:()=>player?.unlock(),
    setAudioLevels:(music,effects)=>player?.setAudioLevels(music,effects),
    key(code,down,event) {
      if (!player) return;
      if (down) player.unlock();
      const index=virtualKeys.indexOf(code),bit=index<0?0:1<<index;
      if (down) physical|=bit;
      else physical&=~bit;
      if (!(player.virtualHeld()&bit) && !(code==='KeyV'&&event?.ctrlKey)) player.key(code,down,event);
    },
    health:()=>player?.health()??{frames:0,gameFrame:0,audio:{state:'suspended'}},
    sync,
    stop() {player?.stop();player=undefined;physical=0;},
  };
}
