import {playFull} from './native/full.mjs';
import {packTouch} from './touch-input.js';
import {nativeSettings} from './native-settings.mjs';

const virtualKeys = ['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyX','KeyZ','ShiftLeft','Escape','Enter'];
const sampledActions = 16|32; // X (Bomb) and Z (shot / dialogue confirm).
export function createNativeSolo({canvas,input,exit,fail,audioLevels}) {
  let player, virtual = 0, saved;
  let pendingActions = 0, actionFrame = 0;
  const physical = new Set();
  const sync = () => {
    if (!saved && player) saved=player.sync().finally(()=>{saved=undefined;});
    return saved;
  };
  return {
    async start(config) {
      player = await playFull(canvas,undefined,{
        hosted:true,settings:nativeSettings(config),audioLevels,touchMotion:()=>packTouch(0,input.motion()),
        dialogueFastForward:input.dialogueFastForward,
        onFocusLost() {virtual=pendingActions=0;physical.clear();},
        beforeFrame(host) {
          if(!host.focused())return;
          let next=input.sample({keyboard:false});
          const pressed=next&~virtual&sampledActions;
          if(pressed||pendingActions){
            const scene=host.inputScene(),{gameFrame}=host.health();
            if(gameFrame!==actionFrame||scene!==1&&scene!==5)pendingActions=0;
            // A repaint can arrive before the next PC-98 tick. Keep a tap
            // pressed until the game has had a chance to sample it.
            if(scene===1||scene===5){
              actionFrame=gameFrame;
              pendingActions|=pressed;
              next|=pendingActions;
            }
          }
          for (const [index,code] of virtualKeys.entries()) {
            const bit=1<<index;
            if ((next^virtual)&bit && !physical.has(code)) {
              if (next&bit) host.unlock();
              host.key(code,Boolean(next&bit));
            }
          }
          virtual=next;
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
      if (down) {physical.add(code);player.unlock();}
      else physical.delete(code);
      const index=virtualKeys.indexOf(code),virtualHeld=index>=0&&(virtual&(1<<index));
      if (!virtualHeld && !(code==='KeyV'&&event?.ctrlKey)) player.key(code,down,event);
    },
    health:()=>player?.health()??{frames:0,gameFrame:0,audio:{state:'suspended'}},
    sync,
    stop() {player?.stop();player=undefined;physical.clear();virtual=pendingActions=0;},
  };
}
