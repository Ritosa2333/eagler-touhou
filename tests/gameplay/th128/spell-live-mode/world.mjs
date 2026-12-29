import assert from 'node:assert/strict';
import {playSpell, checkOrdinaryFrame} from '../spell-world.mjs';

await playSpell(async ({configure, tick}) => {
  for (const useX of [false, true]) {
    configure();
    let state;
    for (let frame = 0; frame < 4; frame++) {
      const edge = useX && frame === 0 ? 2 : 0;
      state = await tick(edge, edge, useX && frame === 1 ? 2 : 0);
      if (state.spell.active) break;
    }
    assert(state.spell.active, 'spell did not start');
    assert.equal(state.spell.id, 70);
    checkOrdinaryFrame(state);
    assert.equal(state.perfectFreeze.systemMode3c, Number(useX));
    assert.equal(state.spell.flags & 0x40, useX ? 0x40 : 0);
    if (!useX) continue;
    assert(state.perfectFreeze.active);
    assert.equal(state.perfectFreeze.stock, 0);
    for (let i = 0; state.perfectFreeze.phase < 180; i++) {
      assert(i < 180, 'perfect freeze phase stalled');
      state = await tick();
      assert(state.spell.active);
      checkOrdinaryFrame(state);
      const active = state.perfectFreeze.phase < 180;
      assert.equal(state.perfectFreeze.systemMode3c, Number(active));
      assert.equal(state.spell.flags & 0x40, active ? 0x40 : 0, 'mode must update before the spell tick');
    }
    assert.equal(state.perfectFreeze.phase, 180);
    assert(state.perfectFreeze.active, 'host outlives mode transition');
  }
});
