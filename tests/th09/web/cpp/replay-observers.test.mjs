import assert from 'node:assert/strict';
import test from 'node:test';
import {core} from './helpers.mjs';

test('TH09 records CPU decisions and snapshots hazards before the player clears them', async () => {
  const c = await core();
  const cpu = c.cpu_player_fixture();
  const player = c.player_frame_fixture();
  const position = c.allocate(12);
  const words = (base, count) => Array.from(new Uint32Array(c.memory.buffer, base, count));
  const history = () => words(c.hazard_trace_ptr(), 6);
  try {
    const hazards = c.player_frame_part(player, 8);
    const decisions = () => words(c.cpu_decisions_ptr(), 2);
    new Float32Array(c.memory.buffer, position, 3).set([8, 4, 2]);
    const tick = frame => {
      c.player_hazards_add(hazards, 0, position, 0, 0, 2, 0, 0);
      c.cpu_player_step(cpu, 1);
      c.player_frame_step(player, 0, 0, 0, 0, 0, 1, frame);
      assert.deepEqual(decisions(), [0, frame]);
      assert.equal(c.player_hazards_count(hazards), 0);
    };

    tick(0);
    assert.equal(history()[2], 0);
    c.hazard_trace_enable(1);
    tick(1);
    const [enabled, capacity, count, next, side, entries] = history();
    assert.equal(capacity, 16);
    assert.deepEqual([enabled, count, next, side, entries], [1, 1, 1, 0, 1]);
    const firstPosition = c.hazard_trace_ptr() + 6 * 4;
    assert.deepEqual(Array.from(new Float32Array(c.memory.buffer, firstPosition, 3)), [8, 4, 2]);
    c.hazard_trace_enable(0);
    tick(2);
    assert.deepEqual(history().slice(2, 4), [0, 0]);
  } finally {
    c.release(position);
    c.player_frame_delete(player);
    c.cpu_player_delete(cpu);
  }
});
