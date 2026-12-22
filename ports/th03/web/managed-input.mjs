import {createBrowserKeyboard} from './directory-keyboard.mjs';
import {createRoomDirections} from './native-versus-input.mjs';
const buttons = {ArrowUp:1,ArrowDown:2,ArrowLeft:4,ArrowRight:8,KeyX:16,KeyZ:512,ShiftLeft:32,ShiftRight:32,Space:64,KeyC:64,Escape:128,Enter:256,NumpadEnter:256};
export function managedInput({game, epoch, active, options}) {
  const held = new Set(), secondary = new Set(), localKeys = new Set(); let touch = {}, pulse = 0, menuPulse = 0, menuUntil = 0, keyPulse = 0, bomb = 0, escape = 0, point = null, motion = {x:0,y:0,active:false};
  const local2={KeyW:1,KeyS:2,KeyA:4,KeyD:8,KeyL:16,KeyK:32,ControlLeft:64,ControlRight:64,KeyJ:512};
  const directions = createRoomDirections();
  let battle = false, pad = -1, padBomb = false;
  function joystick() {
    return (touch.joystickX < 0 ? 4 : touch.joystickX > 0 ? 8 : 0) |
      (touch.joystickY < 0 ? 1 : touch.joystickY > 0 ? 2 : 0);
  }
  function trackDirections() {
    if (!battle) return;
    let bits = (pad < 0 ? 0 : (pad >> 4) & 15) | (options().touchEnabled ? joystick() : 0);
    for (const code of held) bits |= buttons[code] ?? 0;
    directions.change(bits & 15);
  }
  function pollPad() {
    const previous = pad;
    pad = globalThis.__eaglerGamepadInputBridge?.sample(0) ?? -1;
    // A complete press can fit between two accepted frames during rollback.
    if (battle && pad >= 0 && (pad & 2) && (previous < 0 || !(previous & 2))) padBomb = true;
    trackDirections();
  }
  let notificationPending=false;
  function changed(){if(notificationPending)return;notificationPending=true;queueMicrotask(()=>{notificationPending=false;input.onChange?.();});}
  const keyboard = createBrowserKeyboard({send:(code, down) => {if(down){held.add(code);keyPulse|=buttons[code]??0;}else held.delete(code);trackDirections();changed();},
    hostContext:{target:globalThis,protocol:'eagler-touhou/1',game,epoch,origin:location.origin,ready:active}});
  const input = {
    roomBattle(enabled) {
      if (battle !== enabled) {
        battle = enabled;
        padBomb = false;
        directions.clear();
        keyPulse &= ~15;
      }
      if (battle) pollPad();
    },
    key(message) { if(message.down)localKeys.add(message.code);else localKeys.delete(message.code);keyboard.event(message, message.down, 'hosted');changed(); },
    clear() { padBomb = false; secondary.clear(); localKeys.clear();keyboard.clear(); directions.clear(); touch = {}; pulse = keyPulse = menuPulse = menuUntil = 0; point = null; motion = {x:0,y:0,active:false}; changed(); },
    clearKeyboard() { padBomb = false; localKeys.clear(); keyboard.clear(); held.clear(); directions.clear(); keyPulse = 0; changed(); },
    cancelTouch() { directions.clear(); secondary.clear(); touch = {}; pulse = menuPulse = menuUntil = 0; point = null; motion = {x:0,y:0,active:false}; changed(); },
    localSecond() {let bits=0;for(const code of localKeys)bits|=local2[code]??0;return bits;},
    touch(message) {
      if (typeof message.fireEnabled !== 'boolean' || typeof message.focusEnabled !== 'boolean' || !['bombSerial','escapeSerial'].every(k => Number.isSafeInteger(message[k]) && message[k] >= 0) || !['joystickX','joystickY'].every(k => Number.isFinite(message[k]) && Math.abs(message[k]) <= 32767)) throw Error('触控输入无效');
      if (options().touchEnabled === true && message.bombSerial !== bomb) pulse |= 16;
      if (options().touchEnabled === true && message.escapeSerial !== escape) pulse |= 128;
      bomb = message.bombSerial; escape = message.escapeSerial; touch = message; trackDirections(); changed();
    },
    pointer(message) {
      if (!['down','move','up'].includes(message.type) || !Number.isSafeInteger(message.id) || !Number.isFinite(message.x) || !Number.isFinite(message.y)) throw Error('触控坐标无效');
      if (options().touchEnabled !== true) { input.cancelTouch(); return; }
      try {
      if (input.menuPointer?.(message)) return;
      if (message.type === 'down' && point) { secondary.add(message.id); point.menuMoved=true; return; }
      if (message.type === 'up' && secondary.delete(message.id)) { menuPulse = 128; menuUntil = performance.now()+120; return; }
      if (message.type === 'down') { point = {...message, startX:message.x, startY:message.y, menuMoved:false}; motion = {x:0,y:0,active:true,begin:true}; }
      else if (point?.id === message.id && message.type === 'move') {
        const scale = 16 * (options().touchSensitivity ?? 150) / 100;
        motion.x += (message.x - point.x) * 640 * scale; motion.y += (message.y - point.y) * 400 * scale;
        const dx=message.x-point.startX, dy=message.y-point.startY;
        if (!point.menuMoved && Math.max(Math.abs(dx),Math.abs(dy)) >= 0.05) {menuPulse = Math.abs(dx)>Math.abs(dy) ? (dx<0?4:8) : (dy<0?1:2);menuUntil=performance.now()+120;point.menuMoved=true;}
        point = {...point, x:message.x, y:message.y};
      } else if (point?.id === message.id) { if (!point.menuMoved) {menuPulse=512;menuUntil=performance.now()+120;} point = null; motion = {x:0,y:0,active:false}; }
      } finally { changed(); }
    },
    sample({play = true} = {}) {
      if (!active()) return 0;
      if (play || performance.now() >= menuUntil) menuPulse = 0;
      const touchActive = options().touchEnabled === true;
      if (!touchActive) menuPulse = 0;
      let bits = keyPulse | (touchActive ? pulse | menuPulse : 0); pulse = keyPulse = 0;
      for (const code of held) bits |= buttons[code] ?? 0;
      if (touchActive && play && touch.fireEnabled) bits |= 512;
      if (touchActive && (touch.focusEnabled || play && options().touchFocusMode === 'two-finger' && secondary.size)) bits |= 64;
      if (touchActive) bits |= joystick();
      // The Launcher binds one local device. The room seat only routes its input to the peer.
      if (!battle) pollPad();
      if (padBomb && play) bits |= 16;
      padBomb = false;
      if (pad >= 0) for (const [mask, out] of [[1,512],[2,16],[4,32],[8,128],[16,1],[32,2],[64,4],[128,8],[512,256],[1024,64]]) if (pad & mask) bits |= out;
      return battle && play ? (bits & ~15) | directions.sample() : bits;
    },
    motion() { if(options().touchEnabled !== true){point=null;secondary.clear();motion={x:0,y:0,active:false};return {...motion};} const x=Math.max(-8192,Math.min(8191,Math.trunc(motion.x))),y=Math.max(-8192,Math.min(8191,Math.trunc(motion.y)));const value = {...motion,x,y,unlimited:options().touchMovementMode === 'touch-unlimited'}; motion.x -= x; motion.y -= y; motion.begin = false; return value; },
    discardMotion() { motion = {x:0,y:0,active:!!point,begin:!!point}; },
  };
  for (const type of ['keydown','keyup']) addEventListener(type, event => {
    if (event.__eaglerPC98Synthetic) return;
    if(type==='keydown')localKeys.add(event.code);else localKeys.delete(event.code);
    const down=type==='keydown',handled=keyboard.mapped()?keyboard.mapNative(event,down):keyboard.event(event,down);
    changed();if (handled) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
  // The host touch surface is outside the iframe; focus changes release keys only.
  addEventListener('blur', () => input.clearKeyboard());
  addEventListener('pagehide', () => input.clear());
  document.addEventListener('visibilitychange', () => { if(document.hidden)input.clear(); });
  return input;
}
