import test from 'node:test';
import assert from 'node:assert/strict';
import { bootPlay } from '../../runtime/th128/play.mjs';
test('whole current page refuses a direct touch command when the paired native core lacks its actual consumer', async () => {
  const e = await bootPlay();
  e.state.module._th128_world_state = () =>
    JSON.stringify({
      playerState: 1,
      playerX: 0,
      playerY: 400,
      flow: { worldGeneration: 7 },
      message: { active: false },
    });
  e.input.directTouch({ type: 'down', id: 1, x: 0.5, y: 0.5 });
  e.input.directTouch({ type: 'move', id: 1, x: 0.6, y: 0.5 });
  assert.throws(() => e.input.sampleTouch(), /触控|touch|native/i);
  e.input.dispose();
});
