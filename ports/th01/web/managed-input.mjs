import {createBrowserKeyboard} from './directory-keyboard.mjs';
const buttons = {ArrowUp:1,ArrowDown:2,ArrowLeft:4,ArrowRight:8,KeyX:16,KeyZ:32,ShiftLeft:64,ShiftRight:64,Escape:128,Enter:256};
const netButtons={ArrowLeft:1,ArrowRight:2,KeyZ:4,KeyX:8,KeyC:4096,ArrowUp:16,ArrowDown:32,Enter:64,Escape:128};
const localButtons={ArrowLeft:1,ArrowRight:2,KeyZ:4,KeyX:8,KeyC:16};
export function managedInput({game, epoch, active, options}) {
  const held = new Set(), secondary = new Set(); let touch = {}, pulse = 0, menuPulse = 0, localPulse = 0, netKeyPulse = 0, localKeyPulse = 0, keyPulse = 0, bomb = 0, escape = 0, point = null, motion = {x:0,y:0,active:false};
  const keyboard = createBrowserKeyboard({send:(code, down) => {if(down){input.onGesture?.();held.add(code);netKeyPulse|=netButtons[code]??0;localKeyPulse|=localButtons[code]??0;keyPulse|=buttons[code]??0;}else held.delete(code);},
    hostContext:{target:globalThis,protocol:'eagler-touhou/1',game,epoch,origin:location.origin,ready:active}});
  const input = {
    key(message) { keyboard.event(message, message.down, 'hosted'); },
    clear() { secondary.clear(); keyboard.clear(); touch = {}; pulse = menuPulse = localPulse = netKeyPulse = localKeyPulse = keyPulse = 0; point = null; motion = {x:0,y:0,active:false}; },
    clearKeyboard() { keyboard.clear(); held.clear(); netKeyPulse = localKeyPulse = keyPulse = 0; },
    cancelTouch(id) {
      if (id === undefined) { secondary.clear(); touch = {}; pulse = menuPulse = localPulse = 0; }
      else if (secondary.delete(id) || point?.id !== id) return;
      point = null; motion = {x:0,y:0,active:false};
    },
    touch(message) {
      if (typeof message.fireEnabled !== 'boolean' || typeof message.focusEnabled !== 'boolean' || !['bombSerial','escapeSerial'].every(k => Number.isSafeInteger(message[k]) && message[k] >= 0) || !['joystickX','joystickY'].every(k => Number.isFinite(message[k]) && Math.abs(message[k]) <= 32767)) throw Error('触控输入无效');
      if (message.bombSerial !== bomb || message.escapeSerial !== escape || message.focusEnabled && !touch.focusEnabled || message.fireEnabled && !touch.fireEnabled || message.joystickX || message.joystickY) input.onGesture?.();
      if (message.focusEnabled && !touch.focusEnabled) {netKeyPulse |= 8; localKeyPulse |= 8; keyPulse |= 16;}
      if (message.bombSerial !== bomb) {pulse |= 16; localPulse |= 16;}
      if (message.escapeSerial !== escape) pulse |= 128;
      bomb = message.bombSerial; escape = message.escapeSerial; touch = message;
    },
    pointer(message) {
      if (!['down','move','up'].includes(message.type) || !Number.isSafeInteger(message.id) || !Number.isFinite(message.x) || !Number.isFinite(message.y)) throw Error('触控坐标无效');
      if (message.type === 'down') input.onGesture?.();
      if (message.type === 'down' && point) { secondary.add(message.id); point.menuMoved=true; return; }
      if (message.type === 'up' && secondary.delete(message.id)) { menuPulse |= 128; return; }
      if (message.type === 'down') { point = {...message, startX:message.x, startY:message.y, menuMoved:false}; motion = motion.releaseSamples ? {...motion,active:true,begin:true,releaseSamples:0} : {x:0,y:0,active:true,begin:true}; }
      else if (point?.id === message.id && message.type === 'move') {
        const scale = 16 * (options().touchSensitivity ?? 150) / 100;
        motion.x += (message.x - point.x) * 640 * scale; motion.y += (message.y - point.y) * 400 * scale;
        if(message.x!==point.x||message.y!==point.y)motion.moved=true;
        const dx=message.x-point.startX, dy=message.y-point.startY;
        if (!point.menuMoved && Math.max(Math.abs(dx),Math.abs(dy)) >= 0.05) {menuPulse |= Math.abs(dx)>Math.abs(dy) ? (dx<0?1:2) : (dy<0?16:32);point.menuMoved=true;}
        point = {...point, x:message.x, y:message.y};
      } else if (point?.id === message.id) { if (!point.menuMoved) menuPulse |= 64; point = null; motion = motion.moved ? {...motion,releaseSamples:4} : {x:0,y:0,active:false}; }
    },
    nativeSample({menu = false} = {}) {
      if (!active()) return 0;
      let bits=netKeyPulse;netKeyPulse=0;
      for(const code of held)bits|=netButtons[code]??0;
      const directions=touch.joystickX<0?1:touch.joystickX>0?2:0;
      if(directions&1)bits|=1;if(directions&2)bits|=2;
      if(touch.joystickY<0)bits|=16;if(touch.joystickY>0)bits|=32;
      if(menu){bits|=menuPulse;menuPulse=0;motion.x=motion.y=0;}
      else if(options().netplayMode){
        if(motion.active){const x=Math.max(-8192,Math.min(8191,Math.round(motion.x)));bits=(bits&~3)+2**30+(motion.begin?2**31:0)+(x&16383)*65536;}
        if(motion.releaseSamples===1)motion={x:0,y:0,active:false};else{if(motion.releaseSamples)motion.releaseSamples--;motion.x=motion.y=0;motion.begin=false;}
        menuPulse=0;
      }
      if(touch.focusEnabled)bits|=8;
      if(touch.fireEnabled&&!menu)bits|=4;if(pulse&16)bits|=4096;if(pulse&128)bits|=128; pulse = 0;
      const pad=globalThis.__eaglerGamepadInputBridge?.sample(options().netplayPlayer??0);
      if(pad>=0)for(const [mask,out] of [[1,4],[2,8],[4,4096],[16,16],[32,32],[64,1],[128,2],[512,64]])if(pad&mask)bits|=out;
      return bits>>>0;
    },
    localSample() {
      if (!active()) return 0;
      let bits=localKeyPulse;localKeyPulse=0;for(const code of held)bits|=localButtons[code]??0;
      if(touch.joystickX<0||motion.x<0)bits|=1;if(touch.joystickX>0||motion.x>0)bits|=2;
      motion.x=motion.y=0;menuPulse=0;
      if(touch.focusEnabled)bits|=8;
      if(touch.fireEnabled)bits|=4;if(localPulse&16)bits|=16; localPulse = 0;
      const pad=globalThis.__eaglerGamepadInputBridge?.sample(options().netplayPlayer??0);
      if(pad>=0)for(const [mask,out] of [[1,4],[2,8],[4,16],[64,1],[128,2]])if(pad&mask)bits|=out;
      return bits;
    },
    sample() {
      if (!active()) return 0;
      let bits = pulse | keyPulse; pulse = keyPulse = 0;
      for (const code of held) bits |= buttons[code] ?? 0;
      if (touch.fireEnabled) bits |= 32;
      if (touch.focusEnabled) bits |= 16;
      if (touch.joystickX < 0) bits |= 4; if (touch.joystickX > 0) bits |= 8;
      if (touch.joystickY < 0) bits |= 1; if (touch.joystickY > 0) bits |= 2;
      const pad = globalThis.__eaglerGamepadInputBridge?.sample(options().netplayPlayer ?? 0);
      if (pad >= 0) for (const [mask, out] of [[1,32],[2,16],[4,64],[8,128],[16,1],[32,2],[64,4],[128,8],[512,256]]) if (pad & mask) bits |= out;
      return bits;
    },
    motion() { const value = {...motion, unlimited:options().touchMovementMode === 'touch-unlimited'}; motion.x = motion.y = 0; motion.begin = false; return value; },
  };
  for (const type of ['keydown','keyup']) addEventListener(type, event => { if (event.__eaglerPC98Synthetic) return; if (keyboard.mapNative(event, type === 'keydown')) { event.preventDefault(); event.stopImmediatePropagation(); } }, true);
  // The host touch surface is outside the iframe; focus changes release keys only.
  addEventListener('blur', () => input.clearKeyboard());
  return input;
}
