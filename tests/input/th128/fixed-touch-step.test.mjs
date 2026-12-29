import test from 'node:test';
import assert from 'node:assert/strict';
import { bootPlay } from '../../runtime/th128/play.mjs';

for (const action of ['pause', 'restart']) {
  test('fixed step stops before ticking the world when touch opens ' + action, async () => {
    const { state, menu, advanceSerial } = await bootPlay({ expose: ['advanceSerial'] });
    let ticks = 0;
    state.module._th128_world_tick = () => {
      ++ticks;
      throw Error('Tick after ownership change');
    };
    state.webInput.sampleTouch = () => {
      if (action === 'pause') {
        state.paused = true;
        menu.pauseOpen = true;
      } else {
        state.active = false;
        state.handoff = true;
      }
    };
    await advanceSerial();
    assert.equal(ticks, 0);
  });
}
