import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const binary = await readFile(new URL('../../ports/th01/web/game.wasm', import.meta.url));
const orbBase = 4171008, orbStride = 96;
async function launch(players, count) {
  const core = (await WebAssembly.instantiate(binary, {})).instance.exports;
  core.th_init(players, count, 0x12345678, 0);
  core.th_set_netplay_rules(players > 1 ? 1 : 0);
  core.th_step(4, 0, 0);
  return core;
}
function positions(core, count) {
  return Array.from({length: count}, (_, i) => [core.th_get(20, i), core.th_get(21, i)]);
}

function finishEntrance(core) {
  for (let frame = 0; frame < 600 && core.th_get(117, 0); frame++) core.th_step(0, 0, 0);
  assert.equal(core.th_get(117, 0), 0, 'stage entrance completed');
}

function practice(core, stage) {
  core.th_stage_command(14, 0, stage, 0, 0, 0);
  core.th_start_stage_entrance();
  finishEntrance(core);
}

function traceLaunch(core, count, frames) {
  return Array.from({length: frames}, (_, frame) => {
    core.th_step(frame === 0 ? 4 : 0, 0, 0);
    return positions(core, count);
  });
}

function hiddenOrbs(core, count) {
  const memory = new DataView(core.memory.buffer);
  return Array.from({length: count}, (_, i) => memory.getInt32(orbBase + i * orbStride + 16, true) !== 0);
}

test('single-orb initial motion follows the original leftward and upward launch', async () => {
  const core = await launch(1, 1);
  const first = positions(core, 1)[0];
  core.th_step(0, 0, 0);
  const second = positions(core, 1)[0];
  assert.deepEqual([second[0] - first[0], second[1] - first[1]], [-4, -8]);
});

test('a relaunched single orb starts its ReC98 trajectory from frame zero', async () => {
  const core = (await WebAssembly.instantiate(binary, {})).instance.exports;
  core.th_init(1, 1, 0x12345678, 0);
  // ReC98 main_01.cpp resets force to -8 and its age to 0 at stage entry.
  // Each tick increments the age before applying -8 + trunc(age / 5).
  let y = 280;
  const expected = Array.from({length: 15}, (_, frame) => {
    const age = frame + 1;
    y += -8 + Math.trunc(age / 5);
    return [[600 - 4 * age, y]];
  });
  practice(core, 2);
  assert.deepEqual(traceLaunch(core, 1, expected.length), expected, 'fresh stage');
  for (let frame = 0; frame < 16; frame++) core.th_step(0, 0, 0);

  practice(core, 2);
  for (let frame = 0; frame < 60; frame++) core.th_step(0, 0, 0);
  assert.deepEqual(positions(core, 1), [[600, 280]], 'waiting for input does not move the orb');
  assert.deepEqual(traceLaunch(core, 1, expected.length), expected, 'repeat launch on the same core');
});

test('all nine orbs reappear after a normal portal transit or a stage reset', async () => {
  const core = (await WebAssembly.instantiate(binary, {})).instance.exports;
  core.th_init(2, 9, 0x12345678, 0);
  core.th_set_netplay_rules(1);
  const stacked = Array.from({length: 9}, () => [600, 280]);

  function enterPortal() {
    practice(core, 8); // Makai 8 has a portal on the launch path.
    assert(hiddenOrbs(core, 9).every(hidden => !hidden));
    core.th_step(4, 0, 0);
    assert(hiddenOrbs(core, 9).every(Boolean), 'all nine entered the portal');
  }

  enterPortal();
  for (let frame = 0; frame < 50; frame++) core.th_step(0, 0, 0);
  assert(hiddenOrbs(core, 9).every(hidden => !hidden), 'the portal releases all nine');

  for (const advance of [false, true]) {
    enterPortal();
    if (advance) {
      core.th_stage_command(15, 0, 0, 0, 0, 0);
      core.th_step(0, 0, 0);
      assert.equal(core.th_get(0, 0), 2, 'stage clear results');
      core.th_continue();
      assert.equal(core.th_get(27, 0), 9, 'stage clear advances to Makai 9');
      finishEntrance(core);
    } else {
      practice(core, 2);
    }
    assert(hiddenOrbs(core, 9).every(hidden => !hidden), 'no portal flags carry to the new stage');
    assert.deepEqual(positions(core, 9), stacked);
    const [first] = traceLaunch(core, 9, 1);
    assert(first.every(([x, y]) => x < 600 && y < 280), 'all nine are active and launch up-left');
  }
});

test('all configured orb counts produce identical launch trajectories on both peers', async () => {
  for (const count of [1, 2, 3, 4, 6, 8, 9]) {
    const a = await launch(2, count), b = await launch(2, count);
    for (let frame = 0; frame < 120; frame++) {
      assert.deepEqual(positions(a, count), positions(b, count), `${count} orbs, frame ${frame}`);
      assert.equal(a.th_net_checksum(), b.th_net_checksum(), `${count} orbs, frame ${frame}`);
      a.th_step(0, 0, 0); b.th_step(0, 0, 0);
    }
  }
});

test('launch replays identically after restoring a rollback snapshot', async () => {
  for (const count of [1, 2, 3, 4, 6, 8, 9]) {
    const core = (await WebAssembly.instantiate(binary, {})).instance.exports;
    core.th_init(2, count, 0x12345678, 0);
    core.th_set_netplay_rules(1);
    const heap = new Uint8Array(core.memory.buffer);
    const snapshot = heap.slice();
    const run = () => {
      const trace = [];
      for (let frame = 0; frame < 30; frame++) {
        core.th_step(frame === 0 ? 4 : 0, 0, 0);
        trace.push([positions(core, count), core.th_net_checksum()]);
      }
      return trace;
    };
    const expected = run();
    heap.set(snapshot);
    assert.deepEqual(run(), expected, `${count} orbs`);
  }
});

test('multiple orbs start together with distinct velocities and separate after launch', async () => {
  for (const count of [2, 3, 4, 6, 8, 9]) {
    const core = (await WebAssembly.instantiate(binary, {})).instance.exports;
    core.th_init(2, count, 0x12345678, 0);
    assert.deepEqual(positions(core, count), Array.from({length: count}, () => [600, 280]));
    const memory = new DataView(core.memory.buffer);
    const velocity = Array.from({length: count}, (_, i) => {
      const orb = orbBase + i * orbStride;
      return [memory.getInt32(orb + 56, true) / 256, memory.getFloat64(orb + 24, true)];
    });
    assert.deepEqual(velocity, Array.from({length: count}, (_, i) => {
      const bias = 2 * i - (count - 1);
      return [-4 + bias / 8, -8 + bias / 16];
    }), `${count} orbs keep their offsets around the ReC98 launch vector`);
    core.th_step(4, 0, 0);
    for (let frame = 0; frame < 30; frame++) core.th_step(0, 0, 0);
    assert.equal(new Set(positions(core, count).map(v => v.join(','))).size, count, `${count} orbs separate`);
  }
});

test('floor contact resets the combo for one orb and preserves it for multiple orbs', async () => {
  // Addresses belong to the audited native core; forcing contact tests the real bounce path.
  for (const count of [1, 2, 3, 4, 6, 8, 9]) {
    const core = await launch(2, count);
    const memory = new DataView(core.memory.buffer), orb = 4171008, combo = 2538596;
    memory.setInt32(combo, 17, true);
    memory.setInt32(orb + 8, 367, true);
    memory.setInt32(orb + 52, 367 * 256, true);
    memory.setFloat64(orb + 24, 10, true);
    memory.setInt32(orb + 32, 0, true);
    memory.setInt32(orb + 60, 10 * 256, true);
    core.th_step(0, 0, 0);
    assert.equal(memory.getInt32(combo, true), count === 1 ? 0 : 17, `${count} orbs`);
    core.th_stage_command(14, 0, 2, 0, 0, 0);
    assert.equal(memory.getInt32(combo, true), 0, `${count} orbs reset at stage change`);
  }
});
