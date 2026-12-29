import fs from 'node:fs/promises';
import path from 'node:path';

import assert from 'node:assert/strict';

import {
  nativeReplayToFile,
  OwnedReplayPlayback,
  OwnedReplayStore,
} from '../../../ports/th128/site/runtime/sound.mjs';
import { decodeReplay } from '../../../ports/th128/site/runtime/replay.mjs';
import { createReplayIDB } from '../../runtime/th128/launcher-session/replay-idb.mjs';
import { profileFixture } from '../../storage/th128/native-score/score-fixture.mjs';
import { Worlds, setup, world, m, one, ok, sha, out, projection } from './world.mjs';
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
const rows = [
  ...Array.from({ length: 4 }, () => ({ motion: [0, 0, 0], held: 0, want: [0, 51200] })),
  { motion: [1, 1280, 51200], held: 0, want: [576, 51200] },
  { motion: [3, 32767, 0], held: 0, want: [1152, 51200] },
  { motion: [2, -23552, 4096], held: 128, want: [1728, 51200] },
  { motion: [2, 1728, 51200], held: 0, want: [1728, 51200] },
  { motion: [2, 1856, 51200], held: 0, want: [1856, 51200] },
  { motion: [2, 8192, 51200], held: 0, want: [8192, 51200] },
  { motion: [0, 0, 0], held: 0, want: [8192, 51200] },
  { motion: [3, -32767, 0], held: 8, want: [7936, 51200] },
  { motion: [2, -23552, 4096], held: 128, want: [8512, 51200] },
  { motion: [0, 0, 0], held: 0, want: [8512, 51200] },
];
let previous = 0;
const generation = world().flow.worldGeneration,
  projections = [];

function tick() {
  assert(ticks < 200, 'actualnative tick budget');
  ++ticks;
  ok(m._th128_world_tick());
}
for (let i = 0; i < rows.length; i++) {
  const r = rows[i];
  ok(m._th128_world_replay_clock(10 + (i + 1) / 60, 60));
  ok(m._th128_world_input(r.held, r.held & ~previous, previous & ~r.held));
  previous = r.held;
  ok(m._th128_world_touch_motion(...r.motion, generation));
  tick();
  const p = projection();
  assert.deepEqual(p.slice(5, 7), r.want, 'actual ordinary PlayerHitHost movement ' + i);
  projections.push(p);
  if (i === 6 || i === 7) {
    assert.equal(
      world().normalRecord.assisted,
      false,
      'keyboard priority/stationary command is not actual touch movement',
    );
    assert.equal(world().normalRecord.scoreEligible, true);
  }
  if (i === 8) {
    assert.equal(world().normalRecord.assisted, true, 'fixed upstream marks ANY consumed unlimited displacement');
    assert.equal(world().normalRecord.scoreEligible, false);
  }
  ok(m._th128_world_records_present(10 + (i + 1) / 60));
}
const receipt = world();
assert.equal(receipt.debug.runTainted, false);
assert.equal(receipt.thprac?.configured ?? false, false);
assert.equal(
  receipt.normalRecord.assisted,
  true,
  'actual successful unlimited displacement must retire normal score/unlock eligibility',
);
assert.equal(receipt.normalRecord.scoreEligible, false);
// Readonly test adapter captures the actual original NativeRunReplay; it cannot modify gameplay state.
const size = m._th128_test_ordinary_replay_size(),
  ptr = m._th128_test_ordinary_replay_data();
assert(size > 148);
const raw = m.HEAPU8.slice(ptr, ptr + size),
  file = nativeReplayToFile(raw),
  decoded = decodeReplay(file);
assert.equal(decoded.metadata.slowdown, 100, 'upstream actual assisted movement slowdown policy');
assert.equal(
  decoded.userBlocks.some((b) => b.kind === 0x31484354),
  true,
);
const profileBytes = m._th128_world_records_prepare(1281268800, 0, 11);
assert.equal(profileBytes, 52232, m.UTF8ToString(m._th128_world_error()));
assert.deepEqual(
  m.HEAPU8.slice(m._th128_world_records_data(), m._th128_world_records_data() + profileBytes),
  profile,
  'assisted run cannot commit any normal score/spell/unlock counters',
);
const db = createReplayIDB(),
  store = new OwnedReplayStore(db);
await store.save(9, raw, { expectedDigest: null });
store.close();
const reopened = new OwnedReplayStore(db),
  stored = await reopened.export(9);
assert.deepEqual(stored, file);
reopened.close();
const playback = new OwnedReplayPlayback(stored, 9);
await setup(session, 0, playback);
playback.bindNativeStage(m);
const replayGeneration = world().flow.worldGeneration;
assert.equal(
  m._th128_world_touch_motion(2, 0, 51200, replayGeneration),
  0,
  'actual native playLock rejects live input',
);
for (let i = 0; i < rows.length; i++) {
  tick();
  assert.deepEqual(projection(), projections[i], 'ordinary touch native Replay 15projections frame ' + i);
}
assert.equal(playback.snapshot().complete, true);
playback.cancel();
// A fresh limited/free run retains genuine normal eligibility and records real counters.
await setup(session);
one('_th128_world_records_restore', profile);
ok(m._th128_world_replay_begin(34772, 20));
const fresh = world().flow.worldGeneration;
for (let i = 0; i < 65; i++) {
  ok(m._th128_world_replay_clock(20 + (i + 1) / 60, 60));
  ok(m._th128_world_touch_motion(i < 4 ? 0 : 1, i < 4 ? 0 : 1280, i < 4 ? 0 : 51200, fresh));
  tick();
  ok(m._th128_world_records_present(20 + (i + 1) / 60));
}
assert.equal(world().normalRecord.assisted, false);
assert.equal(world().normalRecord.scoreEligible, true);
assert.equal(m._th128_world_records_prepare(1281268800, 0, 22), 52232, m.UTF8ToString(m._th128_world_error()));
assert.notDeepEqual(m.HEAPU8.slice(m._th128_world_records_data(), m._th128_world_records_data() + 52232), profile);
m._th128_world_reset();
assert.equal(m._th128_world_touch_motion(1, 0, 51200, fresh), 0);
await fs.writeFile(path.join(out, 'ordinary-touch.rpy'), file, { flag: 'wx' });
const result = {
  passed: true,
  Factories: 1,
  Worlds,
  ticks,
  projectionWords: 15,
  ordinaryRunAssisted: true,
  normalQualificationPreserved: true,
  profileUnchangedOnAssisted: true,
  RPYBytes: file.length,
  RPYSHA256: sha(file),
  strictSyntheticIDB: true,
  wholeProduction: false,
};
await fs.writeFile(path.join(out, 'ordinary-touch-evidence.json'), JSON.stringify(result, null, 2) + '\n', {
  flag: 'wx',
});
console.log(JSON.stringify(result));
