import test from 'node:test';
import assert from 'node:assert/strict';
import {bootPlay} from '../../runtime/th128/play.mjs';

async function runtime(capability) {
  const api=await bootPlay({capability,expose:['supportsPerfectFreezeX','gameplayInputMask','gameplayXHeld',
    'gameplayXPress','gameplayXRelease','worldMovementInput']});
  return {api,state:api.state,calls:api.receipts};
}

test('capability false keeps X out of old-core input and diagnostics stay 761',async()=>{
  const run=await runtime(false);
  assert.equal(run.api.supportsPerfectFreezeX(),false);
  assert.equal(run.api.gameplayInputMask(),761);
  run.state.pressed.add('KeyX');
  assert.equal(run.api.gameplayXHeld(),false);
  assert.equal(run.api.gameplayXPress(),false);
  assert.deepEqual(run.calls,[]);
  run.api.worldMovementInput(2,0);
  assert.deepEqual(run.calls,[[0,0,0]]);
  assert.ok(run.calls.every(call=>call.every(value=>(value&2)===0)),'unsupported X bit reached native input');
});

test('capability true sends one press edge, holds bit2, and releases on keyup',async()=>{
  const run=await runtime(true);
  assert.equal(run.api.gameplayInputMask(),763);
  run.state.pressed.add('KeyX');
  assert.equal(run.api.gameplayXPress(),true);
  assert.deepEqual(run.calls,[[2,2,0]]);
  run.api.worldMovementInput(0,0);
  assert.deepEqual(run.calls,[[2,2,0],[2,0,0]],'held X must not emit a second press edge');
  run.state.pressed.delete('KeyX');
  assert.equal(run.api.gameplayXRelease(),true);
  assert.deepEqual(run.calls,[[2,2,0],[2,0,0],[0,0,2]]);
});

test('menu X context makes no native input call even with the capability',async()=>{
  const run=await runtime(true);
  run.state.worldMode=false;
  run.state.active=false;
  run.state.pressed.add('KeyX');
  assert.equal(run.api.gameplayXPress(),false);
  assert.equal(run.api.gameplayXRelease(),false);
  run.api.worldMovementInput(2,0);
  assert.deepEqual(run.calls,[]);
});
