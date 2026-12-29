import assert from 'node:assert/strict';
import {playSpell, checkOrdinaryFrame} from '../../../gameplay/th128/spell-world.mjs';

await playSpell(async ({configure, tick, events, error}) => {
  configure({x: 12800});
  let state;
  for (let frame = 0; frame <= 180; frame++) {
    state = await tick(2);
    assert.equal(error(), '');
    checkOrdinaryFrame(state);
  }
  assert.equal(state.frame, 181);
  assert.equal(state.perfectFreeze.phase, 180);
  assert.equal(state.perfectFreeze.systemMode3c, 0);
  assert.equal(state.perfectFreeze.charge, 0);
  assert(state.perfectFreeze.active);
  assert.deepEqual(events.filter(event => [46, 51, 47, 69, 71].includes(event.id)), [
    {phase: 0, id: 46, pan: 100, operation: 0},
    {phase: 0, id: 51, pan: 100, operation: 0},
    {phase: 120, id: 47, pan: 100, operation: 0},
    {phase: 120, id: 69, pan: 0, operation: 0},
    {phase: 120, id: 51, pan: 0, operation: 1},
    {phase: 180, id: 71, pan: 0, operation: 0},
  ]);
});
