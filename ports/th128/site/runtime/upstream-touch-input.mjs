import touchModule from './touch-core.mjs';
import {touchOptions} from './touch-options.mjs';

const kinds={menu:0,game:1,dialogue:2,replay:3};
const events={down:0,move:1,up:2,cancel:3};
const modes={touch:1,'touch-unlimited':2,'joystick-free':3,joystick:4};
const noFile=()=>8; // WASI EBADF: this reactor has no files or console.
const imports={wasi_snapshot_preview1:{fd_close:noFile,fd_seek:noFile,fd_write:noFile}};
export class TouchInput {
  constructor(){
    this.core=new WebAssembly.Instance(touchModule,imports).exports;
    this.core._initialize();
    this.words=new Int32Array(this.core.memory.buffer);
    this.options=touchOptions();
    this.context=null;
  }
  configure(options){
    const next=touchOptions(options,this.options);
    if(next.touchEnabled!==this.options.touchEnabled)this.cancel();
    this.options=next;
    this.core.touch_config(modes[next.touchMovementMode],next.touchSensitivity,next.touchFocusMode==='two-finger',next.doubleTapBombEnabled);
  }
  cancel(){this.core.touch_cancel();}
  sync(state){
    const kind=kinds[state.kind];
    const continuous=(kind===1||kind===2)&&(this.kind===1||this.kind===2)&&
      (state.instance===this.instance||state.gestureScope!=null&&state.gestureScope===this.scope);
    const change=this.context===state.key?0:!continuous?2:Number(state.instance!==this.instance);
    this.core.touch_sync(kind,change,state.ready,state.x,state.y);
    this.context=state.key;this.instance=state.instance;this.kind=kind;this.scope=state.gestureScope;
  }
  controls(snapshot,state){
    if(snapshot.touchSensitivity!==undefined&&snapshot.touchSensitivity!==this.options.touchSensitivity)
      this.configure({touchSensitivity:snapshot.touchSensitivity});
    this.sync(state);
    this.core.touch_controls(snapshot.fireEnabled,snapshot.focusEnabled,snapshot.bombSerial,snapshot.escapeSerial,snapshot.joystickX,snapshot.joystickY);
  }
  focused(){return !!this.core.touch_focus();}
  takeEscape(){return !!this.core.touch_take_escape();}
  get primary(){return !!this.core.touch_dragging();}
  pointer({type,id,x,y},state,now=performance.now()){
    if(!this.options.touchEnabled)return;
    this.sync(state);
    this.core.touch_pointer(events[type],id,x,y,now,state.keyFocused);
  }
  previewDirectMotion(state,phase,{arrows=false,keyFocused=false}={}){
    if(!this.primary||!this.options.touchEnabled||state.paused||!state.ready||state.key!==this.context)return null;
    this.sync(state);
    const i=this.core.touch_sample(0,arrows,true,keyFocused)>>>2;
    if(!this.words[i+2])return null;
    const blend=Math.max(0,Math.min(phase,1))/128;
    return {x:this.words[i+3]*blend,y:this.words[i+4]*blend,generation:state.generation};
  }
  sample(state,{arrows=false,keyFocused=false,now=performance.now()}={}){
    this.sync(state);
    const i=this.core.touch_sample(now,arrows,false,keyFocused)>>>2;
    if(!this.options.touchEnabled)return {held:0,pressed:0,motion:null};
    const mode=this.words[i+2];
    return {held:this.words[i],pressed:this.words[i+1],motion:mode?{mode,x:this.words[i+3],y:this.words[i+4]}:null};
  }
}

export function gameTouchPoint(canvas,clientX,clientY){
  const rect=canvas.getBoundingClientRect(),scale=Math.min(rect.width/640,rect.height/480);
  if(!(scale>0))return null;
  return {x:(clientX-rect.left-(rect.width-640*scale)/2)/scale,y:(clientY-rect.top-(rect.height-480*scale)/2)/scale};
}

const touchCodes = new Map([
  [1, 'KeyZ'], [2, 'KeyX'], [8, 'ShiftLeft'], [16, 'ArrowUp'],
  [32, 'ArrowDown'], [64, 'ArrowLeft'], [128, 'ArrowRight'], [256, 'Escape'], [512, 'KeyC'],
]);

// The runtime samples either front end's gestures on the same fixed game tick.
export function bindTouchGameplay({canvas, window, input, getGameContext, onTouchMotion, onPracticePointer, isEnabled}) {
  const controller = new TouchInput();
  const source = Symbol('fixed-touch-input');
  const controls = {fireEnabled: true, focusEnabled: false, bombSerial: 0, escapeSerial: 0, joystickX: 0, joystickY: 0};
  let lastKey = null;
  let lastMotion = null;
  const keys = codes => input.setKeySource(source, codes);
  const arrowsHeld = () => ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].some(input.physicalKeyDown);
  const focusHeld = () => input.physicalKeyDown('ShiftLeft') || input.physicalKeyDown('ShiftRight');

  function clearMotion(state) {
    if (!lastMotion) return;
    state ??= getGameContext();
    if (state && (state.kind === 'game' || state.kind === 'dialogue') && !state.paused && lastMotion.generation === state.generation) {
      onTouchMotion?.({mode: 0, x: 0, y: 0, generation: state.generation});
    }
    lastMotion = null;
  }

  function gamePoint(clientX, clientY) {
    return gameTouchPoint(canvas,clientX,clientY);
  }
  function pointer(contact, state = getGameContext()) {
    if (state && isEnabled()) controller.pointer(contact, state);
  }

  return {
    controls,
    configure: settings => controller.configure(settings),
    focused: () => controller.focused(),
    gamePoint,
    pointer,
    directTouch({id, type, x, y}) {
      // The shared Player sends coordinates normalized to the whole iframe.
      const point = gamePoint(x * window.innerWidth, y * window.innerHeight);
      if (point && !onPracticePointer?.(type, id, point.x, point.y)) pointer({id, type, ...point});
    },
    cancelTouch() {
      controller.cancel();
      controls.focusEnabled = false;
      controls.joystickX = controls.joystickY = 0;
      keys([]);
      clearMotion();
    },
    syncTouchContext(onChange) {
      const state = getGameContext();
      if (!state || controller.context === state.key) return;
      controller.sync(state);
      keys([]);
      onChange?.();
      clearMotion(state);
      lastKey = state.key;
    },
    previewDirectMotion(phase) {
      if (!isEnabled() || !controller.primary) return null;
      const state = getGameContext();
      return state ? controller.previewDirectMotion(state, phase, {
        arrows: state.arrowsHeld || arrowsHeld(),
        keyFocused: state.keyFocused || controls.focusEnabled || focusHeld(),
      }) : null;
    },
    sampleTouch() {
      const state = getGameContext();
      if (!state) return false;
      if (lastKey !== state.key) {controller.sync(state); lastKey = state.key; lastMotion = null;}
      if (!isEnabled() || state.kind === 'replay') {
        keys([]);
        if (state.kind !== 'replay') clearMotion(state);
        return false;
      }
      controller.controls(controls, state);
      const sample = controller.sample(state, {arrows: state.arrowsHeld || arrowsHeld(), keyFocused: state.keyFocused || focusHeld()});
      const held = state.kind === 'game' && controls.fireEnabled ? (sample.held & ~1) | 512 : sample.held;
      keys([...touchCodes].filter(([bit]) => held & bit).map(([, code]) => code));
      if ((state.kind === 'game' || state.kind === 'dialogue') && state.ready && !state.paused) {
        const motion = {...(sample.motion ?? {mode: 0, x: 0, y: 0}), generation: state.generation};
        onTouchMotion?.(motion);
        lastMotion = motion;
      }
      return true;
    },
  };
}
