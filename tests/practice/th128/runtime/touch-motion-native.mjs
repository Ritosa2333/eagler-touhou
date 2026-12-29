import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createThprac128Session, readThprac128Native } from '../../../../ports/th128/site/runtime/thprac128.mjs';
import { createThprac128Tools } from '../../../../ports/th128/site/runtime/thprac128-tools.mjs';
import { createThprac128Recorder } from '../../../../ports/th128/site/runtime/thprac128-recording.mjs';
import { Thprac128ReplayPlayback } from '../../../../ports/th128/site/runtime/thprac128-replay.mjs';
import { OwnedReplayStore } from '../../../../ports/th128/site/runtime/sound.mjs';
import { decodeReplay } from '../../../../ports/th128/site/runtime/replay.mjs';
import { createReplayIDB } from '../../../runtime/th128/launcher-session/replay-idb.mjs';
import { Worlds, setup, world, m, ok, out, projection } from '../../../replay/th128/world.mjs';
let ticks = 0;
const session = createThprac128Session(
    {
      stage: 2,
      section: 26,
      score: 1234567890,
      motivation: 54321,
      perfect_freeze: 30000,
      ice_power: 6789,
      ice_area: 800,
    },
    1,
  ),
  identity = await setup(session);
assert.equal(
  typeof m._th128_world_touch_motion,
  'function',
  'actual native direct/limited/unlimited/analog World movement consumer missing',
);
const generation = readThprac128Native(m, session).generation,
  tools = createThprac128Tools(m, session);
tools.setMask(1);
const recorder = createThprac128Recorder(m, session, identity, { seconds: 10, tools: (n) => tools.history(n) });
const rows = [
  ...Array.from({ length: 4 }, () => ({ motion: [0, 0, 0], held: 0, want: [0, 51200] })),
  { motion: [1, 1280, 51200], held: 0, want: [576, 51200] },
  { motion: [1, 1280, 51200], held: 0, want: [1152, 51200] },
  { motion: [2, 1280, 51200], held: 0, want: [1280, 51200] },
  { motion: [1, 2560, 51200], held: 8, want: [1536, 51200] },
  { motion: [3, 32767, 32767], held: 0, want: [1943, 51607] },
  { motion: [3, -32767, 0], held: 0, want: [1367, 51607] },
  { motion: [0, 0, 0], held: 0, want: [1367, 51607] },
];
let previous = 0;
const projections = [];
function tick() {
  assert(ticks < 100);
  ++ticks;
  ok(m._th128_world_tick());
}
for (let i = 0; i < rows.length; ++i) {
  const r = rows[i];
  assert.equal(m._th128_world_touch_motion(5, 0, 0, generation), 0, 'invalidmode rejected');
  assert.equal(m._th128_world_touch_motion(1, 1280, 51200, generation + 1), 0, 'stale generation rejected');
  recorder.clock(10 + (i + 1) / 60, 60);
  ok(m._th128_world_input(r.held, r.held & ~previous, previous & ~r.held));
  previous = r.held;
  ok(m._th128_world_touch_motion(...r.motion, generation));
  tick();
  const p = projection();
  assert.deepEqual(p.slice(5, 7), r.want, 'actualPlayerHitHost fixedtick raw motion ' + i);
  if (i >= 4) {
    const expectedScript = [3, 3, 3, 3, 3, 1, 2][i - 4];
    assert.equal(world().playerAnimation, expectedScript, 'actual original player directionalANM ' + i);
  }
  projections.push(p);
}
const file = recorder.capture(1281268800n, new TextEncoder().encode('TOUCH   ')),
  decoded = decodeReplay(file);
assert(
  decoded.userBlocks.some((b) => b.kind === 0x31484354),
  'originalRPY modernUSER touch extension retained',
);
const db = createReplayIDB(),
  store = new OwnedReplayStore(db);
await store.saveThprac(10, file, { expectedDigest: null });
store.close();
const reopened = new OwnedReplayStore(db),
  stored = await reopened.export(10);
assert.deepEqual(stored, file);
reopened.close();
const owner = new Thprac128ReplayPlayback(stored, 10);
await setup(owner.session, 0, owner);
owner.bindNativeStage(m);
const replayGeneration = readThprac128Native(m, owner.session).generation;
assert.equal(
  m._th128_world_touch_motion(2, 23552, 4096, replayGeneration),
  0,
  'actual playLock rejects live touch',
);
for (let i = 0; i < rows.length; ++i) {
  tick();
  assert.deepEqual(projection(), projections[i], 'nativeReplay all15projections frame ' + i);
}
assert(owner.snapshot().complete);
owner.cancel();
m._th128_world_reset();
assert.equal(m._th128_world_touch_motion(1, 0, 51200, replayGeneration), 0, 'reset retires touch owner');
await fs.writeFile(path.join(out, 'touch.rpy'), file, { flag: 'wx' });
await fs.writeFile(
  path.join(out, 'touch-evidence.json'),
  JSON.stringify(
    {
      passed: true,
      Factories: 1,
      Worlds,
      ticks,
      rows,
      projections,
      bytes: file.length,
      ordinaryRecordAbsent: !world().normalRecord.started,
      store: 'strictsyntheticIDB/fullRPYreopen',
    },
    null,
    2,
  ) + '\n',
  { flag: 'wx' },
);
console.log(
  JSON.stringify({ passed: true, Factories: 1, Worlds, ticks, projectionWords: 15, directAndAnalog: true }),
);
