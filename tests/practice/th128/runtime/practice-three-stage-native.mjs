import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createThprac128Session } from '../../../../ports/th128/site/runtime/thprac128.mjs';
import { createThprac128Tools } from '../../../../ports/th128/site/runtime/thprac128-tools.mjs';
import { createThprac128Recorder } from '../../../../ports/th128/site/runtime/thprac128-recording.mjs';
import {
  readThprac128Replay,
  Thprac128ReplayPlayback,
} from '../../../../ports/th128/site/runtime/thprac128-replay.mjs';
import { OwnedReplayStore } from '../../../../ports/th128/site/runtime/sound.mjs';
import { decodeReplay } from '../../../../ports/th128/site/runtime/replay.mjs';
import { createReplayIDB } from '../../../runtime/th128/launcher-session/replay-idb.mjs';
import { Worlds, setup, world, m, mem, ok, out, projectionBytes } from '../../../replay/th128/world.mjs';
const check = assert;
let ticks = 0;
function tick() {
  check(ticks < 80006, 'actualtickbudgetbefore80006');
  ++ticks;
  ok(m._th128_world_tick());
}
function _raw() {
  const name = new TextEncoder().encode('TEST    '),
    n = mem([name], (p) => m._th128_world_thprac_replay_snapshot(1281268800, 0, p[0], 8));
  check(n >= 292, 'actualnativehistorysnapshot');
  return m.HEAPU8.slice(m._th128_world_thprac_replay_data(), m._th128_world_thprac_replay_data() + n);
}

const origin = createThprac128Session(
    {
      stage: 0,
      section: 7,
      score: 1234567890,
      motivation: 54321,
      perfect_freeze: 30000,
      ice_power: 6789,
      ice_area: 800,
    },
    1,
  ),
  plans = [],
  projections = [],
  perStageTicks = [];
let session = origin,
  token = 0,
  progress = 0,
  continuation = null,
  lastFile = null;
for (let index = 0; index < 3; ++index) {
  const identity = await setup(session, token, null, progress),
    tools = createThprac128Tools(m, session);
  tools.setMask(1);
  tools.setSpeed({ fps: [120, 150, 180][index], slow: 15, fast: 1, free: false });
  const recorder = createThprac128Recorder(m, session, identity, {
    seconds: 10 + ticks / 60,
    continuation,
    tools: (n) => tools.history(n),
  });
  let previous = 0,
    local = 0;
  for (; local < (index === 2 ? 3 : 30000); ++local) {
    const s = world();
    if (index < 2 && s.stageTransition.requested) break;
    let held = index === 2 ? 0 : s.message.active ? (local % 2 ? 1 : 0) : 512;
    const c = s.message.routeChoice;
    if (c.phase === 'select') held = c.message74 !== 2 ? 32 : 1;
    else if (index < 2) {
      const e = s.entities.find((x) => x.active && !x.root && x.life > 0 && x.flags & 0x1000000);
      if (e?.x > s.playerX + 4.5) held |= 128;
      else if (e?.x < s.playerX - 4.5) held |= 64;
    }
    recorder.clock(10 + (ticks + 1) / 60, 60);
    ok(m._th128_world_input(held, held & ~previous, previous & ~held));
    previous = held;
    tick();
  }
  perStageTicks.push(local);
  projections.push(projectionBytes());
  lastFile = recorder.capture(1281268800n, new TextEncoder().encode('THREE   '));
  plans.push({
    stage: session.params.stage + 1,
    section: session.params.section,
    localTicks: local,
    recordedFrames: decodeReplay(lastFile).stages[index].numFrames,
  });
  await fs.writeFile(
    path.join(out, 'stage-' + index + '-boundary.json'),
    JSON.stringify(
      {
        index,
        plans,
        Factories: 1,
        Worlds,
        ticks,
        transition: world().stageTransition,
        projection: [...new Uint32Array(projections[index].buffer)],
        record: JSON.parse(m.UTF8ToString(m._th128_world_thprac_replay_state())),
      },
      null,
      2,
    ) + '\n',
    { flag: 'wx' },
  );
  if (index < 2) {
    check(world().stageTransition.requested, 'actualstage' + index + 'naturalhandoffbounded');
    continuation = recorder.continuation();
    const tr = world().stageTransition;
    token = m._th128_world_capture_stage_carry();
    check(token > 0, 'actualprivatecarrytoken');
    session = createThprac128Session(
      { ...origin.params, stage: tr.nextId - 1, section: 0, phase: 0, dlg: false },
      1,
    );
    progress = tr.nextProgress;
  } else assert.throws(() => recorder.continuation(), /three|beyond/i);
  recorder.close();
}
assert.deepEqual(
  plans.map((p) => p.stage),
  [1, 4, 5],
);
const metadata = readThprac128Replay(lastFile);
assert.equal(metadata.stages.length, 3);
assert.equal(metadata.stages[0].auxiliary.length, 84);
assert.equal(metadata.stages[0].tools.speed[0][1].fps, 120);
assert.equal(metadata.stages[1].tools.speed[0][1].fps, 150);
assert.equal(metadata.stages[2].tools.speed[0][1].fps, 180);
await fs.writeFile(path.join(out, 'actual-three-stage.rpy'), lastFile, { flag: 'wx' });
const idb = createReplayIDB(),
  store = new OwnedReplayStore(idb);
await store.saveThprac(11, lastFile, { expectedDigest: null });
store.close();
const reopened = new OwnedReplayStore(idb),
  stored = await reopened.export(11);
assert.equal((await reopened.observe())[11].stageCount, 3);
assert.deepEqual(stored, lastFile);
reopened.close();
const owner = new Thprac128ReplayPlayback(stored, 11);
let carry = 0,
  nextProgress = 0;
for (let index = 0; index < 3; ++index) {
  const selection = owner.firstSelection();
  await setup(selection.thprac, carry, owner, nextProgress);
  owner.bindNativeStage(m);
  assert.equal(m._th128_world_input(16, 16, 0), 0);
  let local = 0;
  for (; local < 30000 && !owner.snapshot().complete; ++local) tick();
  assert.equal(local, perStageTicks[index], 'actualReplayWorldtickscount');
  assert.deepEqual(projectionBytes(), projections[index], 'all15rawprojectionstage' + index);
  check(!world().normalRecord.started, 'ordinaryscoreownerabsent');
  if (index < 2) {
    check(owner.hasNext(), 'recordednextstageavailable');
    const tr = world().stageTransition;
    owner.prepareNaturalHandoff(tr);
    carry = m._th128_world_capture_stage_carry();
    check(carry > 0, 'actualcompletedplayLockprivatecarry');
    nextProgress = tr.nextProgress;
  } else check(owner.snapshot().complete && !owner.hasNext(), 'actualall3stagesplayed');
}
const summary = {
  passed: true,
  Factories: 1,
  Worlds,
  ticks,
  perStageTicks,
  plans,
  totalFrames: owner.totalFrames,
  actualStoreStageCount: 3,
  projectionsPerStage: 15,
  toolsFPS: [120, 150, 180],
  inputPlayLock: true,
  ordinaryRecordAbsent: true,
  storage: 'strictsyntheticIDB25slotCASreopen-notbrowser',
  thirdStageExtent: 'actualchapter1first3ticks-notthirdEndingReplay',
};
await fs.writeFile(path.join(out, 'green-evidence.json'), JSON.stringify(summary, null, 2) + '\n', { flag: 'wx' });
owner.cancel();
console.log(JSON.stringify(summary));
