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
import { OwnedReplayStore, nativeReplayToFile } from '../../../../ports/th128/site/runtime/sound.mjs';
import { decodeReplay } from '../../../../ports/th128/site/runtime/replay.mjs';
import { createReplayIDB } from '../../../runtime/th128/launcher-session/replay-idb.mjs';
import { Worlds, setup, world, m, mem, ok, out, projectionBytes } from '../../../replay/th128/world.mjs';
const check = assert;
let ticks = 0;
function tick() {
  check(ticks < 20006, 'actualtickbudgetbefore20006');
  ++ticks;
  ok(m._th128_world_tick());
}
function raw() {
  const name = new TextEncoder().encode('TEST    '),
    n = mem([name], (p) => m._th128_world_thprac_replay_snapshot(1281268800, 0, p[0], 8));
  check(n >= 292, 'actualnativehistorysnapshot');
  return m.HEAPU8.slice(m._th128_world_thprac_replay_data(), m._th128_world_thprac_replay_data() + n);
}

const initial = createThprac128Session(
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
);
let sourceIdentity = await setup(initial),
  tools = createThprac128Tools(m, initial);
tools.setMask(1);
tools.setSpeed({ fps: 120, slow: 15, fast: 1, free: false });
let current = true;
const source = createThprac128Recorder(m, initial, sourceIdentity, {
  seconds: 10,
  isCurrent: () => current,
  tools: (n) => tools.history(n),
});
let previous = 0,
  sourceWorldTicks = 0;
for (; sourceWorldTicks < 10000 && !world().stageTransition.requested; ++sourceWorldTicks) {
  const s = world(),
    choice = s.message.routeChoice;
  let held = s.message.active ? (sourceWorldTicks % 2 ? 1 : 0) : 512;
  if (choice.phase === 'select') held = choice.message74 !== 2 ? 32 : 1;
  else {
    const e = s.entities.find((x) => x.active && !x.root && x.life > 0);
    if (e?.x > s.playerX + 4.5) held |= 128;
    else if (e?.x < s.playerX - 4.5) held |= 64;
  }
  source.clock(10 + (ticks + 1) / 60, 60);
  ok(m._th128_world_input(held, held & ~previous, previous & ~held));
  previous = held;
  tick();
}
check(world().stageTransition.requested, 'actualnaturalroutehandoff');
const firstNative = raw(),
  firstFile = source.capture(1281268800n, new TextEncoder().encode('TEST    '));
await fs.writeFile(path.join(out, 'first.native'), firstNative, { flag: 'wx' });
const continuation = typeof source.continuation === 'function' ? source.continuation() : null,
  transition = world().stageTransition,
  token = m._th128_world_capture_stage_carry();
check(token > 0, 'actualopaquecarry');
current = false;
source.close();
const nextSession = createThprac128Session(
    { ...initial.params, stage: transition.nextId - 1, section: 0, phase: 0, dlg: false },
    1,
  ),
  nextIdentity = await setup(nextSession, token, null, transition.nextProgress);
tools = createThprac128Tools(m, nextSession);
tools.setMask(1);
tools.setSpeed({ fps: 150, slow: 15, fast: 1, free: false });
const nextRecorder = createThprac128Recorder(m, nextSession, nextIdentity, {
  seconds: 10 + ticks / 60,
  isCurrent: () => true,
  tools: (n) => tools.history(n),
  continuation,
});
for (let i = 0; i < 3; ++i) {
  nextRecorder.clock(10 + (ticks + 1) / 60, 60);
  ok(m._th128_world_input(0, 0, 0));
  tick();
}
const aggregateRaw = raw(),
  nativeFile = nativeReplayToFile(aggregateRaw),
  nativeDecoded = decodeReplay(nativeFile);
await fs.writeFile(path.join(out, 'aggregate.native'), aggregateRaw, { flag: 'wx' });
await fs.writeFile(
  path.join(out, 'record-observation.json'),
  JSON.stringify(
    {
      Factories: 1,
      Worlds,
      ticks,
      sourceWorldTicks,
      firstFrames: decodeReplay(firstFile).stages[0].numFrames,
      stages: nativeDecoded.stages.map((s) => ({ stage: s.stage, frames: s.numFrames })),
      nativeState: JSON.parse(m.UTF8ToString(m._th128_world_thprac_replay_state())),
    },
    null,
    2,
  ) + '\n',
  { flag: 'wx' },
);
assert.equal(nativeDecoded.stages.length, 2, 'actualpracticecarrylostearliernativehistory');
assert.equal(nativeDecoded.stages[0].stage, 1);
assert.equal(nativeDecoded.stages[1].stage, transition.nextId);
assert.deepEqual(
  nativeDecoded.stages[0].inputRaw,
  decodeReplay(firstFile).stages[0].inputRaw,
  'originalfirststagehistorypreservedexact',
);
const finalProjection = projectionBytes(),
  file = nextRecorder.capture(1281268800n, new TextEncoder().encode('TEST    ')),
  metadata = readThprac128Replay(file);
assert.equal(metadata.stages.length, 2);
assert.deepEqual(metadata.session.params, initial.params);
assert.equal(metadata.stages[0].identity.resourceSHA256, sourceIdentity.resourceSHA256);
assert.equal(metadata.stages[1].identity.resourceSHA256, nextIdentity.resourceSHA256);
assert.equal(metadata.stages[0].worldFrames, sourceWorldTicks);
check(metadata.stages[0].auxiliary.length > 0, 'actualrouteauxiliaryinputretained');
assert.deepEqual(decodeReplay(file).rawPayload, nativeDecoded.rawPayload, 'PRACkeepsoriginalnativeRPYpayload');
globalThis.indexedDB = createReplayIDB();
const store = new OwnedReplayStore();
await store.saveThprac(12, file, { expectedDigest: null });
store.close();
const reopened = new OwnedReplayStore(),
  stored = await reopened.export(12);
assert.deepEqual(stored, file, 'fullRPYCASreopenbytes');
reopened.close();
const owner = new Thprac128ReplayPlayback(stored, 12),
  first = owner.firstSelection();
await setup(first.thprac, 0, owner);
owner.bindNativeStage(m);
assert.equal(m._th128_world_input(0, 0, 0), 0, 'nativeplayLockrejectliveinput');
for (let i = 0; i < 10000 && !owner.snapshot().complete; ++i) tick();
check(owner.snapshot().complete && owner.hasNext(), 'firstactualnativeReplaystagecompleted');
const natural = world().stageTransition;
owner.prepareNaturalHandoff(natural);
const playbackToken = m._th128_world_capture_stage_carry();
check(playbackToken > 0, 'sameprivateplayLocknaturalcarry');
const selected = owner.firstSelection();
await setup(selected.thprac, playbackToken, owner, natural.nextProgress);
owner.bindNativeStage(m);
for (let i = 0; i < 3; ++i) tick();
assert(owner.snapshot().complete && !owner.hasNext());
assert.deepEqual(projectionBytes(), finalProjection, 'all15rawnativeprojectionsafterrealRPYmultistageplay');
assert(!world().normalRecord.started);
await fs.writeFile(path.join(out, 'aggregate.rpy'), file, { flag: 'wx' });
await fs.writeFile(
  path.join(out, 'green-evidence.json'),
  JSON.stringify(
    {
      passed: true,
      Factories: 1,
      Worlds,
      ticks,
      sourceWorldTicks,
      totalFrames: owner.totalFrames,
      projectionWords: 15,
      metadata,
      ordinaryRecordAbsent: true,
      storage: 'strictsyntheticIDB25slotCASreopen-notbrowser',
    },
    null,
    2,
  ) + '\n',
  { flag: 'wx' },
);
owner.cancel();
console.log(
  JSON.stringify({
    passed: true,
    Factories: 1,
    Worlds,
    ticks,
    sourceWorldTicks,
    projectionWords: 15,
    multistage: true,
  }),
);
