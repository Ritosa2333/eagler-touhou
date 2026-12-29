import fs from 'node:fs/promises';
import path from 'node:path';

import assert from 'node:assert/strict';

import { OwnedReplayPlayback } from '../../../ports/th128/site/runtime/sound.mjs';
import { Worlds, setup, m, sha, out, replayFile, projection } from './world.mjs';
const ticks = 0;

const file = new Uint8Array(await fs.readFile(replayFile));
assert.equal(sha(file), '357b6ddf2949d1ee5b634ec8766c95db6ad1e547a5e496cde286b3fe336c0ab8');
const playback = new OwnedReplayPlayback(file, 13),
  initial = playback.stageInitial(),
  session = {
    practice: false,
    difficulty: 0,
    params: {
      stage: 0,
      motivation: initial.motivation,
      perfect_freeze: initial.perfect,
      ice_power: 10000,
      ice_area: initial.frozenArea,
    },
  };
try {
  await setup(session, 0, playback);
  playback.bindNativeStage(m);
  const before = playback.snapshot(),
    [, actualSeed, actualCalls] = projection();
  assert.equal(actualCalls, 0, 'originalfirststage fresh RNG call boundary');
  const begin = m._th128_world_replay_begin(actualSeed, 10),
    beginError = m.UTF8ToString(m._th128_world_error()),
    clock = m._th128_world_replay_clock(11, 60),
    after = playback.snapshot();
  await fs.writeFile(
    path.join(out, 'actual-reentry-observed.json'),
    JSON.stringify(
      { Factories: 1, Worlds, ticks, before, after, actualSeed, actualCalls, begin, beginError, clock },
      null,
      2,
    ) + '\n',
    { flag: 'wx' },
  );
  assert.deepEqual(after, before, 'a rejected recorder must leave the bound replay unchanged');
  assert.equal(begin, 0, 'actual bound nativeplayLock must reject recorder reentry at genuine zero-call seed');
  assert.equal(clock, 0, 'failed recorder begin must not install a clock consumer');
  console.log(JSON.stringify({ passed: true, Factories: 1, Worlds, ticks }));
} finally {
  playback.cancel();
  m._th128_world_reset();
}
