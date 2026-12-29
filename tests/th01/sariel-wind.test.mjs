import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const wasm = await readFile(new URL('../../ports/th01/web/game.wasm', import.meta.url));
const SARIEL_PHASE = 2577780;
const WIND_TICK = 4168672;
const INDEXED_FRAME = 3892192;
const AIR = 12;
const WIDTH = 640;
const HEIGHT = 400;

test('all four Sariel background transitions mask their wind to air pixels', async () => {
  const { instance } = await WebAssembly.instantiate(wasm);
  const core = instance.exports;
  const state = new DataView(core.memory.buffer);
  const pixels = new Uint8Array(core.memory.buffer, INDEXED_FRAME, WIDTH * HEIGHT);
  core.th_init(1, 1, 0x12345678, 0);
  core.th_stage_command(14, 0, 20, 0, 0, 0);
  core.th_debug_invincible(1);

  const transitionPhases = [2, 4, 6, 8];
  const gustTicks = [59, 79, 99];
  const visibleGusts = [];
  for (let frame = 0; frame < 10000; frame++) {
    core.th_step(frame === 0 ? 4 : 0, 0, 0);
    const phase = state.getInt32(SARIEL_PHASE, true);
    const wind = state.getInt32(WIND_TICK, true);
    if (phase === 1 && visibleGusts.length === transitionPhases.length * gustTicks.length) break;
    if (!transitionPhases.includes(phase) || wind < 50) continue;

    core.th_render();
    const painted = pixels.slice();
    // Render the same simulation frame, before the wind becomes visible.
    state.setInt32(WIND_TICK, 49, true);
    core.th_render();
    state.setInt32(WIND_TICK, wind, true);

    let paintedAir = 0, paintedNonAir = 0;
    for (let p = 0; p < pixels.length; p++) {
      if (painted[p] === pixels[p]) continue;
      if (pixels[p] === AIR) paintedAir++;
      else paintedNonAir++;
    }
    assert.equal(paintedNonAir, 0, `phase ${phase}, tick ${wind} painted over scenery`);
    if (gustTicks.includes(wind)) {
      assert.ok(paintedAir > 0, `phase ${phase}, gust at tick ${wind} must remain visible`);
      visibleGusts.push(`${phase}:${wind}`);
    }
  }
  assert.deepEqual(visibleGusts, transitionPhases.flatMap(phase => gustTicks.map(wind => `${phase}:${wind}`)));
});
