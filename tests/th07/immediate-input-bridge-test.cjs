const assert = require('node:assert/strict');
const {runtimeShell, lan} = require('../input/runtime-shell.cjs');

async function main() {
  const {context, Module, configure, dispatch, send} = runtimeShell('th07');
  const calls = [];
  Object.assign(Module, {
    _TouhouAuxTouchDown: (...args) => calls.push(['down', ...args]),
    _TouhouAuxTouchMotion: (...args) => calls.push(['move', ...args]),
    _TouhouAuxTouchUp: (...args) => calls.push(['up', ...args]),
    _TouhouAuxTouchCancelAll: () => calls.push(['cancel']),
  });
  const bridge = context.__eaglerDirectInputBridge;
  const message = {protocol: bridge.protocol, game: 'th07', epoch: bridge.epoch,
    command: 'direct-touch', type: 'move', id: 1, x: .3, y: .7};
  await configure(lan);
  assert.equal(bridge.submit(message), false);
  await send('launch');
  assert.equal(bridge.submit({...message,game:'th06'}),false);
  assert.equal(bridge.submit({...message,epoch:bridge.epoch-1}),false);
  assert.equal(bridge.submit({...message,request:'reply-required'}),false);
  assert.equal(bridge.submit({...message,command:'write'}),false);
  assert.equal(calls.length,0);
  assert.equal(bridge.submit(message),true);
  assert.deepEqual(calls.pop(),['move',1,.25,.75]);
  Module.eaglerOptions.netplayInputDelayFrames=6;
  assert.equal(bridge.submit(message),false,'delayed input preserves queued transport');
  Module.eaglerOptions.netplayInputDelayFrames=0;
  Module.eaglerOptions.netplayMode=null;
  assert.equal(bridge.submit(message),false,'ordinary gameplay is unchanged');
  Module.eaglerOptions.netplayMode='lan';
  dispatch(message);
  assert.deepEqual(calls.pop(),['move',1,.25,.75],'postMessage path uses exactly the same consumer');
  assert.throws(()=>bridge.submit({...message,x:NaN}),/invalid direct/);
  assert.equal(calls.length,0);
  const controls={...message,command:'touch-controls',fireEnabled:true,focusEnabled:false,
    bombSerial:2,escapeSerial:3,joystickX:0,joystickY:0,touchSensitivity:100};
  assert.equal(bridge.submit(controls),true);
  assert.equal(Module.eaglerControls.bombSerial,2);
  assert.equal(bridge.submit({...message,command:'touch-cancel'}),true);
  assert.deepEqual(calls.pop(),['cancel']);
  console.log('PASS immediate input validation, lifecycle, exact coordinate conversion and shared queued consumer');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
