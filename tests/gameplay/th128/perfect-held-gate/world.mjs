import assert from 'node:assert/strict';
import {playSpell, checkOrdinaryFrame} from '../spell-world.mjs';

await playSpell(async ({configure, tick}) => {
  for (const [held, pressed] of [[0, 0], [0, 2], [2, 0], [2, 2]]) {
    configure();
    let state;
    for (let frame = 0; frame < 4; frame++) {
      state = await tick(held, frame === 0 ? pressed : 0);
      if (state.spell.active) break;
    }
    assert(state.spell.active);
    assert.equal(state.spell.id, 70);
    const continued = held && !pressed ? 3 : 0;
    for (let i = 0; i <= continued; i++) {
      if (i) state = await tick(2);
      checkOrdinaryFrame(state);
      assert.equal(state.perfectFreeze.systemMode3c, held ? 1 : 0);
      assert.equal(state.perfectFreeze.active, Boolean(held));
      assert.equal(state.perfectFreeze.charge, held ? 0 : 10000);
      assert.equal(state.spell.flags & 0x40, held ? 0x40 : 0);
    }
  }
});
