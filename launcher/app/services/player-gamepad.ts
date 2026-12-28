import {gamepadMappingSchema, type GamepadMappingModel} from '../../src/launcher/gamepad-mapping.mts';
import type {RuntimeService} from './runtime';
import type {LocalInputs} from '../../src/launcher/local-input.mts';
const gamepadUiSelector='input,select,textarea,[contenteditable]:not([contenteditable="false"]),dialog,[role=dialog],[role=menu]';
/** Bind one synchronous policy port to the current Runtime identity. */
export function createPlayerGamepad({runtime,model,window,document,playerOpen,localInputs,th075Model,th19Model}: {
  runtime:Pick<RuntimeService,'getInputContext'|'getSnapshot'|'subscribe'>;model:GamepadMappingModel;
  window:EventTarget;document:EventTarget&{visibilityState:string;hasFocus():boolean;activeElement?:Pick<Element,'closest'>|null};playerOpen():boolean;
  localInputs?:LocalInputs; th075Model?:GamepadMappingModel; th19Model?:GamepadMappingModel;
}) {
  let unbind:(()=>void)|null=null;let identity='';
  let boundTarget:unknown=null,boundBridge:unknown=null;
  const clear=()=>{model.suspend();th075Model?.suspend();th19Model?.suspend();};
  function sync(){
    const context=runtime.getInputContext(),key=context.game+':'+context.epoch;
    const target=context.target;
    const activeModel=(context.game==='th075'?th075Model:context.game==='th19'?th19Model:model)??model;
    let currentBridge:unknown;try{currentBridge=target?.__eaglerGamepadInputBridge;}catch{}
    if(identity===key&&unbind&&target===boundTarget&&currentBridge===boundBridge)return;
    unbind?.();unbind=null;identity=key;boundTarget=target;boundBridge=currentBridge;clear();if(!target)return;
    try {const bridge=target.__eaglerGamepadInputBridge as {schema?:string;epoch?:number;protocol?:string;game?:string;origin?:string}|undefined;
      if(bridge?.schema!==gamepadMappingSchema||bridge.protocol!==context.protocol||bridge.game!==context.game||bridge.epoch!==context.epoch||bridge.origin!==context.targetOrigin)return;
      const local=localInputs?.[context.game];
      const localMode=()=>local&&(context.game==='th09'||local.getSnapshot().enabled)&&
        (target.__eaglerKeyboardInputBridge as {profile?():string}|undefined)?.profile?.()==='th09-local';
      const standardPad=context.game==='th12'||(context.game==='th13'&&runtime.getSnapshot().runtimeVariant==='multiplayer');
      const port={schema:gamepadMappingSchema,protocol:context.protocol,game:context.game,epoch:context.epoch,origin:context.targetOrigin,
        enabled:()=>localMode()?local?.getSnapshot().enabled===true:standardPad||activeModel.getSnapshot().enabled,
        sample(seat:number){const next=runtime.getInputContext(),allowed=next.target===target&&next.epoch===context.epoch&&next.game===context.game&&next.launched&&!next.spectator&&playerOpen()&&document.visibilityState!=='hidden'&&document.hasFocus()&&!document.activeElement?.closest(gamepadUiSelector);
          if(standardPad&&!activeModel.getSnapshot().enabled)return seat===0?activeModel.sampleDevice(seat,null,allowed,{nativeFallback:context.game==='th13'}):0;
          if(localMode()){const state=local?.getSnapshot();if(!state?.enabled)return -1;const player=state.players[seat];return player?.device==='gamepad'?activeModel.sampleDevice(seat,player.gamepad,allowed):0;}return activeModel.sample(seat,allowed,context.game==='th128');},
        clear:()=>activeModel.suspend()};
      target.__eaglerGamepadMapping=port;unbind=()=>{try{if(target.__eaglerGamepadMapping===port)delete target.__eaglerGamepadMapping;}catch{}};
    }catch { /* Cross-origin and legacy Runtime input remains native. */ }
  }
  const visibility=()=>{if(document.visibilityState==='hidden')clear();};
  window.addEventListener('blur',clear);window.addEventListener('pagehide',clear);window.addEventListener('gamepadconnected',clear);window.addEventListener('gamepaddisconnected',clear);document.addEventListener('visibilitychange',visibility);
  const unsubscribe=runtime.subscribe(sync),unsubscribeLocal=Object.values(localInputs??{}).map(input=>input?.subscribe(clear));sync();
  return {dispose(){unsubscribe();for(const stop of unsubscribeLocal)stop?.();unbind?.();clear();window.removeEventListener('blur',clear);window.removeEventListener('pagehide',clear);window.removeEventListener('gamepadconnected',clear);window.removeEventListener('gamepaddisconnected',clear);document.removeEventListener('visibilitychange',visibility);}};
}
