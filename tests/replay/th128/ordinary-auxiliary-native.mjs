import fs from 'node:fs/promises';
import path from 'node:path';

import assert from 'node:assert/strict';

import { nativeReplayToFile, OwnedReplayPlayback } from '../../../ports/th128/site/runtime/sound.mjs';
import { readTouchReplay } from '../../../ports/th128/site/runtime/touch-replay.mjs';
import { decodeReplay } from '../../../ports/th128/site/runtime/replay.mjs';
import { profileFixture } from '../../storage/th128/native-score/score-fixture.mjs';
import { Worlds, setup, world, m, one, ok, out, projection } from './world.mjs';
let ticks = 0;
const profile = profileFixture();
const session = {
  practice: false,
  difficulty: 0,
  params: { stage: 0, motivation: 100000, perfect_freeze: 0, ice_power: 0, ice_area: 0 },
};
await setup(session);
one('_th128_world_records_restore', profile);
ok(m._th128_world_replay_begin(34772, 10));
const generation = world().flow.worldGeneration,
  auxiliary = [],
  projections = [];
let previous = 0,
  frame = 0;

while (auxiliary.length < 3) {
  assert(ticks < 20000, 'original ordinary MSG auxiliary upper20000ticks');
  const context = JSON.parse(m.UTF8ToString(m._th128_world_replay_playback_state()));
  assert.equal(context.auxiliaryKnown, true);
  const observed = world();
  const threats = observed.bullets.filter((b) => b.y > 330);
  const boss = observed.entities.filter((e) => e.active && e.life > 1000).sort((a, b) => b.life - a.life)[0];
  let best = null;
  for (const y of [392, 416, 432])
    for (let x = -176; x <= 176; x += 16) {
      let clearance = 10000;
      for (const b of threats) {
        for (const t of [0, 1, 2, 3, 4])
          clearance = Math.min(clearance, (x - b.x - b.velocityX * t) ** 2 + (y - b.y - b.velocityY * t) ** 2);
      }
      const score = (clearance < 500 ? clearance - 10000 : 1000) - Math.abs(x - (boss?.x ?? 0)) * 2 + y / 100;
      if (!best || score > best.score) best = { x, y, score };
    }
  const held = 512 | (frame % 4 === 2 ? 1 : 0) | (context.auxiliaryLive && frame % 4 === 0 ? 32 : 0);
  ok(m._th128_world_replay_clock(10 + (frame + 1) / 60, 60));
  ok(m._th128_world_input(held, held & ~previous, previous & ~held));
  if (frame >= 4)
    ok(m._th128_world_touch_motion(2, Math.round(best.x * 128), Math.round(best.y * 128), generation));
  if (context.auxiliaryLive) auxiliary.push([frame, held, held & ~previous, previous & ~held]);
  previous = held;
  ++ticks;
  const code = m._th128_world_tick();
  if (code !== 1) {
    await fs.writeFile(
      path.join(out, 'first-observed-world.json'),
      JSON.stringify({ Factories: 1, Worlds, ticks, frame, auxiliary, code, state: world() }, null, 2) + '\n',
      { flag: 'wx' },
    );
  }
  ok(code);
  ok(m._th128_world_records_present(10 + (frame + 1) / 60));
  projections.push(projection());
  ++frame;
}
const size = m._th128_test_ordinary_replay_size(),
  p = m._th128_test_ordinary_replay_data(),
  raw = m.HEAPU8.slice(p, p + size),
  file = nativeReplayToFile(raw),
  decoded = decodeReplay(file),
  plan = readTouchReplay(decoded)?.[0];
await fs.writeFile(path.join(out, 'ordinary-aux-native.bin'), raw, { flag: 'wx' });
await fs.writeFile(path.join(out, 'ordinary-aux.rpy'), file, { flag: 'wx' });
await fs.writeFile(
  path.join(out, 'observed-native-history.json'),
  JSON.stringify(
    {
      Factories: 1,
      Worlds,
      ticks,
      auxiliary,
      mainFrames: decoded.stages[0].numFrames,
      worldFrames: plan?.worldFrames,
      events: plan?.events,
      WorldBoundary: world().frame,
    },
    null,
    2,
  ) + '\n',
  { flag: 'wx' },
);
assert.deepEqual(
  plan?.auxiliary,
  auxiliary,
  'original ordinary MSG/route-choice skipped input history must survive native RPY USER',
);
const playback = new OwnedReplayPlayback(file, 9);
await setup(session, 0, playback);
playback.bindNativeStage(m);
for (let i = 0; i < projections.length; i++) {
  assert(ticks < 40000);
  ++ticks;
  ok(m._th128_world_tick());
  assert.deepEqual(projection(), projections[i], 'ordinary auxiliary actual native15projection frame ' + i);
}
assert.equal(playback.snapshot().complete, true);
playback.cancel();
m._th128_world_reset();
console.log(
  JSON.stringify({
    passed: true,
    Factories: 1,
    Worlds,
    ticks,
    recordedWorldFrames: frame,
    auxiliaryFrames: auxiliary.length,
    mainFrames: decoded.stages[0].numFrames,
  }),
);
