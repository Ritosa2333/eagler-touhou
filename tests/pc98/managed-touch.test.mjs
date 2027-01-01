import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import test from 'node:test';

globalThis.location = {origin:'http://localhost'};
globalThis.addEventListener = () => {};
globalThis.innerWidth = 640;
globalThis.innerHeight = 400;
globalThis.document = {
  addEventListener() {},
  querySelector(selector) {
    assert.equal(selector, '#game canvas');
    return {getBoundingClientRect:() => ({left:0, top:0, width:640, height:400})};
  },
};

// The PC-98 build stages the same shared keyboard module beside each port.
const hooks = registerHooks({resolve(name, context, next) {
  if (name === './directory-keyboard.mjs' && context.parentURL?.endsWith('/web/managed-input.mjs'))
    return next(new URL('../../common/browser/directory-keyboard.mjs', import.meta.url).href, context);
  return next(name, context);
}});
const modules = new Map();
try {
  for (const game of ['th01','th02','th03','th04']) {
    const {managedInput} = await import(`../../ports/${game}/web/managed-input.mjs`);
    modules.set(game, managedInput);
  }
} finally {
  hooks.deregister();
}

function input(game, controls = {}) {
  return modules.get(game)({game, epoch:1, active:() => true, scene:() => 1,
    options:() => ({netplayMode:'lan', touchEnabled:true, touchSensitivity:150, touchMovementMode:'touch-unlimited', ...controls})});
}

test('TH01 quick swipe and following tap survive until the multiplayer input sample', () => {
  const i = input('th01'), p = (type, id, x) => i.pointer({type,id,x,y:.5});
  p('down',1,.5); p('move',1,.4); p('up',1,.4); p('down',2,.4); p('up',2,.4);
  const value = i.nativeSample();
  assert.equal(Math.floor(value/2**30)%2, 1);
  assert.equal(Math.floor(value/2**31)%2, 1);
  assert(Math.floor(value/65536)%16384 >= 8192);
  assert.equal(Math.floor(i.nativeSample()/65536)%16384, 0);
});

test('TH01 multiplayer native menus receive touch swipes and taps', () => {
  const i = input('th01');
  i.pointer({type:'down',id:1,x:.5,y:.5});
  i.pointer({type:'move',id:1,x:.5,y:.4});
  i.pointer({type:'up',id:1,x:.5,y:.4});
  assert(i.nativeSample({menu:true}) & 16);
  i.pointer({type:'down',id:2,x:.5,y:.5});
  i.pointer({type:'up',id:2,x:.5,y:.5});
  assert(i.nativeSample({menu:true}) & 64);
});

test('TH01 preserves the primary drag in native and local input when a second contact is cancelled', () => {
  const i = input('th01'), p = (type, id, x = .5) => i.pointer({type,id,x,y:.5});
  p('down', -1); p('down', -2); p('move', -1, .51);
  i.cancelTouch(-2);
  assert.equal(i.nativeSample() >>> 16 & 16383, 154);
  i.cancelTouch(-2);
  p('move', -1, .53);
  assert.equal(i.localSample(), 2);
  i.cancelTouch(-1);
  assert.equal(i.nativeSample() >>> 30, 0);
  p('down', -3); i.cancelTouch(-3);
  assert.equal(i.nativeSample({menu:true}), 0);
});

for (const game of ['th02', 'th04']) test(game + ' consecutive touch gestures', () => {
  const adapter = input(game);
  const pointer = (type, id, x) => adapter.pointer({type, id, x, y:.5});
  pointer('down', 1, .5); pointer('move', 1, .4); pointer('up', 1, .4);
  pointer('down', 2, .4); pointer('up', 2, .4);
  const first = adapter.motion();
  assert(first.active && first.begin && first.x < 0, 'a tap must not erase the preceding unsampled swipe');
  assert.equal(adapter.motion().x, 0, 'movement must be consumed once');
  adapter.motion(); adapter.motion();
  assert.equal(adapter.motion().active, false, 'released touch must expire');

  pointer('down', 3, .5); pointer('move', 3, .45); pointer('up', 3, .45);
  pointer('down', 4, .45); pointer('move', 4, .40); pointer('up', 4, .40);
  const combined = adapter.motion();
  assert(combined.active && combined.x === first.x, 'consecutive swipes must accumulate');
});

for (const game of ['th03', 'th04']) test(game + ' cancels one contact without releasing the other finger', () => {
  const adapter = input(game, {touchFocusMode:'two-finger'});
  const pointer = (type, id, x = .5) => adapter.pointer({type, id, x, y:.5});
  pointer('down', -1);
  pointer('down', -2);
  assert.equal(adapter.sample(), 64);
  pointer('move', -1, .51);
  adapter.cancelTouch(-2);
  assert.equal(adapter.sample(), 0);
  const first = adapter.motion();
  assert(first.active && first.x > 0);
  adapter.cancelTouch(-2);
  pointer('move', -1, .53);
  assert(adapter.motion().x > first.x);
  adapter.cancelTouch(-1);
  pointer('move', -1, .58);
  assert.equal(adapter.motion().active, false);
  adapter.touch({fireEnabled:true, focusEnabled:false, bombSerial:0, escapeSerial:0, joystickX:0, joystickY:0});
  pointer('down', -3);
  adapter.cancelTouch(-3);
  assert.equal(adapter.sample({play:false}), 0);
  assert.equal(adapter.sample(), game === 'th03' ? 512 : 32);
  adapter.cancelTouch();
  assert.equal(adapter.sample(), 0);
  pointer('down', -4);
  pointer('up', -4);
  assert.equal(adapter.sample({play:false}), game === 'th03' ? 512 : 256);
});
