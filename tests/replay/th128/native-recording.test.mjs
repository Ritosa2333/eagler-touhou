import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeReplay, encodeReplay } from '../../../ports/th128/site/runtime/replay.mjs';
import {
  nativeReplayToFile,
  OwnedReplayPlayback,
  OwnedReplayStore,
} from '../../../ports/th128/site/runtime/sound.mjs';
import { nativeTouchReplayBlock, readTouchReplay } from '../../../ports/th128/site/runtime/touch-replay.mjs';
import { createThprac128Session } from '../../../ports/th128/site/runtime/thprac128.mjs';
import {
  attachThprac128Replay,
  readThprac128Replay,
  Thprac128ReplayPlayback,
} from '../../../ports/th128/site/runtime/thprac128-replay.mjs';
import { createThprac128Recorder } from '../../../ports/th128/site/runtime/thprac128-recording.mjs';
import { createReplayIDB } from '../../runtime/th128/launcher-session/replay-idb.mjs';
import { runNativeCpp } from '../../th128/native.mjs';

const samples = runNativeCpp([new URL('./native-recording.cpp', import.meta.url)], {
  includes: [new URL('../../../ports/th128/src/', import.meta.url)],
})
  .toString()
  .trim()
  .split(/\s+/)
  .map((hex) => Uint8Array.from(Buffer.from(hex, 'hex')));
const [chapter, route, original, withDialogue, touch] = samples;
const raw = process.env.TH128_THPRAC_REPLAY_RAW
  ? new Uint8Array(readFileSync(process.env.TH128_THPRAC_REPLAY_RAW))
  : chapter;
const identity = { coreSHA256: '1'.repeat(64), resourceSHA256: '2'.repeat(64) };
const params = createThprac128Session(
  {
    stage: 2,
    section: 10302,
    score: 1234567890,
    motivation: 54321,
    perfect_freeze: 12345,
    ice_power: 6789,
    ice_area: 800,
  },
  1,
);
test('actual native arbitrary-stage input history becomes source-correct RPY plus PRAC and returns identical playback packet', async () => {
  assert.equal(raw.length, 311);
  const base = nativeReplayToFile(raw),
    file = attachThprac128Replay(base, params, identity),
    decoded = decodeReplay(file),
    metadata = readThprac128Replay(file, identity);
  assert.deepEqual(decoded.rawPayload, raw.slice(36));
  assert.deepEqual(metadata.session.params, params.params);
  assert.equal(decoded.stages[0].stage, 3);
  assert.equal(decoded.stages[0].numFrames, 3);
  assert.deepEqual([...decoded.stages[0].inputRaw], [16, 0, 16, 0, 0, 0, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 16, 0]);
  const idb = createReplayIDB(),
    store = new OwnedReplayStore(idb),
    saved = await store.saveThprac(12, file, { expectedDigest: null, isCurrent: () => true });
  assert.equal(saved.strictDurability, true);
  assert.equal(saved.strictFullReadback, true);
  store.close();
  const reopened = new OwnedReplayStore(idb),
    bytes = await reopened.export(12),
    owner = new Thprac128ReplayPlayback(bytes, 12, identity);
  assert.deepEqual(owner.stagePacket(), raw.slice(148, 310));
  assert.equal(owner.firstSelection().stage, 3);
  assert.equal(owner.firstSelection().thprac.params.section, 10302);
  assert.equal(owner.playLock, true);
  assert.equal((await reopened.observe()).filter(Boolean).length, 1);
  reopened.close();
  owner.cancel();
});

test('PRAC preserves completed native tool and speed schedules and rejects future frames', () => {
  const file = nativeReplayToFile(raw);
  const tools = {
    events: [
      [0, 1],
      [1, 0],
    ],
    speed: [[0, { fps: 120, slow: 15, fast: 2, free: false }]],
  };
  const metadata = readThprac128Replay(attachThprac128Replay(file, params, { ...identity, tools }));
  assert.deepEqual(metadata.tools, tools);
  assert.throws(
    () => attachThprac128Replay(file, params, { ...identity, tools: { events: [[3, 1]], speed: [] } }),
    /frame|history|schedule/i,
  );
});

const candidate = nativeReplayToFile(route);
const second = decodeReplay(candidate).stages[1];
const base = createThprac128Session({ ...params.params, stage: 0, section: 7, perfect_freeze: 30000 }, 1);
const next = createThprac128Session({ ...base.params, stage: 3, section: 0 }, 1);
const id2 = { ...identity, resourceSHA256: '3'.repeat(64) };
function plans() {
  const initial = {
    header: Buffer.from(second.rawHeader).toString('hex'),
    power: 6789,
    gameCalls: 17,
    displaySeed: 4,
    displayCalls: 18,
  };
  return [
    {
      params: base.params,
      identity,
      initial: null,
      tools: { events: [[0, 1]], speed: [] },
      worldFrames: 4,
      auxiliary: [[3, 1, 1, 0]],
    },
    {
      params: next.params,
      identity: id2,
      initial,
      tools: { events: [[0, 1]], speed: [] },
      worldFrames: 3,
      auxiliary: [],
    },
  ];
}
const file = attachThprac128Replay(candidate, base, { ...identity, stages: plans() });
const meta = readThprac128Replay(file, identity),
  plan = meta.stages[1];

test('both native stage histories survive PRAC with independent resources and auxiliary input', () => {
  assert.equal(meta.stages.length, 2);
  assert.equal(meta.frames, 6);
  assert.deepEqual(decodeReplay(file).rawPayload, decodeReplay(candidate).rawPayload);
  assert.deepEqual(meta.stages[0].auxiliary, [[3, 1, 1, 0]]);
  assert.equal(meta.stages[1].identity.resourceSHA256, id2.resourceSHA256);
  const playback = new Thprac128ReplayPlayback(file, 12, identity);
  assert.equal(playback.firstSelection().autoFlow, true);
  assert.deepEqual(
    playback.stageChoices().map((s) => s.stage),
    [1, 4],
  );
  playback.chooseStage(1);
  assert.equal(playback.firstSelection().stage, 4);
  assert.equal(playback.firstSelection().thprac.params.section, 0);
  assert.equal(playback.firstSelection().thpracReplayIdentity.resourceSHA256, id2.resourceSHA256);
  assert.equal(playback.restartSelected().firstSelection().stage, 4);
});

test('multi-stage plans reject changing the core or reordering recorded stages', () => {
  const stages = plans();
  stages[1].identity = { ...id2, coreSHA256: '4'.repeat(64) };
  assert.throws(() => attachThprac128Replay(candidate, base, { ...identity, stages }), /core|identity/i);
  assert.throws(
    () => attachThprac128Replay(candidate, base, { ...identity, stages: plans().reverse() }),
    /stage|initial|identity/i,
  );
});
function moduleForPlan() {
  const p = plan.session.params,
    initial = {
      score: p.score,
      motivation: p.motivation,
      perfect_freeze: p.perfect_freeze,
      ice_power: p.ice_power,
      ice_area: p.ice_area,
    },
    actual = { ...initial, ice_power: plan.initial.power },
    receipt = {
      schema: 'th128-thprac-native-state/1',
      active: true,
      stage: p.stage,
      chapter: 1,
      section: 0,
      phase: 0,
      dlg: false,
      difficulty: 1,
      generation: 8,
      frame: 0,
      nonNormal: true,
      contexts: 15,
      initial,
      actual,
      continued: true,
      entryRandom: {
        game: { seed: 4056, calls: plan.initial.gameCalls },
        display: { seed: plan.initial.displaySeed, calls: plan.initial.displayCalls },
      },
    };
  return {
    HEAPU8: new Uint8Array(32768),
    _malloc: () => 32,
    _free() {},
    UTF8ToString: (x) => x,
    _th128_world_error: () => '',
    _th128_world_prepare_thprac128() {},
    _th128_world_thprac128_state: () => JSON.stringify(receipt),
    _th128_world_thprac_replay_begin: () => 1,
    _th128_world_thprac_replay_clock: () => 1,
    _th128_world_thprac_replay_state: () =>
      JSON.stringify({
        active: true,
        generation: 8,
        stage: 4,
        rank: 1,
        seed: 4056,
        frames: 0,
        totalFrames: 3,
        stages: 2,
        worldFrame: 0,
        clockPending: false,
        auxiliary: [],
      }),
    _th128_world_thprac_tools_playback: () => 1,
    _th128_world_thprac_replay_playback_load: () => 1,
    _th128_world_replay_playback_state: () =>
      JSON.stringify({
        active: true,
        stage: 4,
        rank: 1,
        generation: 8,
        frames: 3,
        consumed: 0,
        complete: false,
        auxiliaryKnown: true,
        auxiliaryLive: false,
        worldFrames: 3,
        worldConsumed: 0,
        auxiliaryFrames: 0,
        auxiliaryConsumed: 0,
      }),
    _th128_world_replay_playback_cancel: () => 1,
  };
}
function tamperPower() {
  const d = decodeReplay(file),
    block = d.userBlocks.at(-1),
    zero = block.data.indexOf(0),
    j = JSON.parse(new TextDecoder().decode(block.data.slice(0, zero)));
  j._web.stages[1].initial.power = 99;
  const data = new TextEncoder().encode(JSON.stringify(j)),
    size = (12 + data.length + 1 + 3) & ~3,
    raw = new Uint8Array(size),
    v = new DataView(raw.buffer);
  [0x52455355, size, 0x43415250].forEach((n, i) => v.setUint32(i * 4, n, true));
  raw.set(data, 12);
  d.userBlocks[d.userBlocks.length - 1] = {
    raw,
    kind: 0x43415250,
    headerRaw: raw.slice(0, 12),
    data: raw.slice(12),
  };
  return encodeReplay(d);
}
test('actual two-stage native Replay slot records both stages after strict CAS and reopen', async () => {
  const db = createReplayIDB(),
    s = new OwnedReplayStore(db);
  await s.saveThprac(9, file, { expectedDigest: null });
  s.close();
  const reopened = new OwnedReplayStore(db),
    rows = await reopened.observe();
  assert.equal(rows[9].stageCount, 2);
  assert.deepEqual(await reopened.export(9), file);
  reopened.close();
});
test('recording cannot adopt a forged continuation despite matching stage/rank labels', () => {
  const fake = {
    schema: 'th128-practice-record-continuation/1',
    session: meta.session,
    identity: meta.identity,
    stages: [{ params: meta.session.params, identity: meta.identity }],
  };
  assert.throws(
    () =>
      createThprac128Recorder(moduleForPlan(), plan.session, plan.identity, { seconds: 30, continuation: fake }),
    /continuation|owner|provenance/i,
  );
});
test('natural playback carry rejects metadata power that differs from the actual native receipt', () => {
  const p = new Thprac128ReplayPlayback(tamperPower(), 9),
    m = moduleForPlan();
  p.chooseStage(1);
  p.prepareNativeStage(m, { naturalCarry: true });
  assert.throws(() => p.bindNativeStage(m), /natural|resource|RNG/i);
});
const source = decodeReplay(nativeReplayToFile(original));
const actualAuxiliary = [
  [11806, 513, 1, 0],
  [11807, 512, 0, 1],
  [11808, 544, 32, 0],
];
function trailer(rows) {
  const words = [0x31484354, 2, rows.length];
  for (const row of rows)
    words.push(
      row.stage,
      row.worldFrames,
      row.events.length,
      row.auxiliary.length,
      ...row.events.flat(),
      ...row.auxiliary.flat(),
    );
  const b = new Uint8Array(words.length * 4),
    v = new DataView(b.buffer);
  words.forEach((n, i) => v.setUint32(i * 4, n, true));
  return b;
}
function ordinary(auxiliary = actualAuxiliary, worldFrames = 11809) {
  const old = readTouchReplay(source)[0],
    tail = trailer([{ ...old, worldFrames, auxiliary }]),
    prefix = original.subarray(0, 36 + source.rawPayload.length),
    native = new Uint8Array(prefix.length + tail.length);
  native.set(prefix);
  native.set(tail, prefix.length);
  return native;
}
test('three dialogue frames leave 11806 main input packets intact', () => {
  const decoded = decodeReplay(nativeReplayToFile(withDialogue)),
    plan = readTouchReplay(decoded)[0];
  assert.deepEqual(decoded.rawPayload, withDialogue.slice(36, 36 + source.rawPayload.length));
  assert.equal(decoded.stages[0].numFrames, 11806);
  assert.deepEqual(plan.auxiliary, actualAuxiliary);
  assert.equal(plan.worldFrames, 11809);
  assert.deepEqual(plan.events, [
    [0, 1, -576, 51200],
    [11806, 0, 0, 0],
  ]);
  const packet = new OwnedReplayPlayback(nativeReplayToFile(withDialogue), 9).stagePacket(),
    base = 144 + 11806 * 6,
    v = new DataView(packet.buffer);
  assert.deepEqual(packet.subarray(0, 144), source.stages[0].rawHeader);
  assert.deepEqual(packet.subarray(144, base), source.stages[0].inputRaw);
  assert.deepEqual(
    [0, 1, 2, 3].map((i) => v.getUint32(base + i * 4, true)),
    [0x58554150, 11809, 3, 0],
  );
  assert.deepEqual(
    Array.from({ length: 3 }, (_, i) =>
      Array.from({ length: 4 }, (_, k) => v.getUint32(base + 16 + i * 16 + k * 4, true)),
    ),
    actualAuxiliary,
  );
});
test('ordinary v2USER full strictIDB save close reopen retains complete original inputs and auxiliary bytes', async () => {
  const native = withDialogue,
    expected = nativeReplayToFile(native),
    db = createReplayIDB(),
    store = new OwnedReplayStore(db);
  const saved = await store.save(12, native, { expectedDigest: null });
  assert.equal(saved.strictFullReadback, true);
  assert.equal(saved.strictDurability, true);
  store.close();
  const reopened = new OwnedReplayStore(db),
    read = await reopened.export(12);
  assert.deepEqual(read, expected);
  assert.deepEqual(readTouchReplay(decodeReplay(read))[0].auxiliary, actualAuxiliary);
  reopened.close();
});
test('auxiliary mismatched World extent unordered frames and non16bit input words are rejected without accepting partial history', () => {
  for (const [rows, frames] of [
    [actualAuxiliary, 11808],
    [[actualAuxiliary[1], actualAuxiliary[0], actualAuxiliary[2]], 11809],
    [[[11806, 65536, 0, 0], actualAuxiliary[1], actualAuxiliary[2]], 11809],
    [[[11809, 1, 0, 0], actualAuxiliary[1], actualAuxiliary[2]], 11809],
  ])
    assert.throws(() => nativeReplayToFile(ordinary(rows, frames)));
  const legacy = readTouchReplay(source)[0];
  assert.equal(Object.hasOwn(legacy, 'auxiliary'), false);
  assert.equal(new OwnedReplayPlayback(nativeReplayToFile(original), 9).stagePacket().length, 144 + 11806 * 6);
});
test('practice duplicate TCH1 and PRAC auxiliary owners must exactly agree before binding any native module', () => {
  const bytes = file;
  const decoded = decodeReplay(bytes),
    metadata = readThprac128Replay(bytes),
    plans = metadata.stages.map((p, i) => ({
      stage: decoded.stages[i].stage,
      worldFrames: p.worldFrames,
      events: [],
      auxiliary: p.auxiliary,
    }));
  assert(plans[0].auxiliary.length > 0);
  const block = nativeTouchReplayBlock(trailer(plans), decoded.stages);
  assert.deepEqual(decoded.userBlocks[0].raw, block.raw);
  assert.doesNotThrow(() => new Thprac128ReplayPlayback(encodeReplay(decoded), 9));
  const bad = plans.map((p) => ({ ...p, auxiliary: p.auxiliary.map((r) => r.slice()) }));
  bad[0].auxiliary[0][1] ^= 1;
  decoded.userBlocks[decoded.userBlocks.length - 2] = nativeTouchReplayBlock(trailer(bad), decoded.stages);
  assert.throws(() => new Thprac128ReplayPlayback(encodeReplay(decoded), 9), /auxiliary Replay owners differ/);
});

test('native touch RPY preserves the payload and both ordinary USER blocks before touch and PRAC', () => {
  const source = process.env.TH128_TOUCH_REPLAY_SAMPLE
    ? new Uint8Array(readFileSync(process.env.TH128_TOUCH_REPLAY_SAMPLE))
    : attachThprac128Replay(nativeReplayToFile(touch), createThprac128Session(), identity);
  const decoded = decodeReplay(source),
    original = decoded.rawPayload.slice();
  const block = (kind, data) => {
    const raw = new Uint8Array(12),
      v = new DataView(raw.buffer);
    v.setUint32(0, 0x52455355, true);
    v.setUint32(4, 12 + data.length, true);
    v.setUint32(8, kind, true);
    return { kind, headerRaw: raw, data: Uint8Array.from(data) };
  };
  const pair = [block(0, [1, 2, 3, 0]), block(1, [255, 7, 0, 0])];
  decoded.userBlocks.unshift(...pair);
  const read = decodeReplay(encodeReplay(decoded));
  assert.deepEqual(read.rawPayload, original);
  assert.deepEqual(
    read.userBlocks.map((b) => b.kind),
    [0, 1, 0x31484354, 0x43415250],
  );
  for (let i = 0; i < 2; ++i) {
    assert.deepEqual(read.userBlocks[i].headerRaw, pair[i].headerRaw);
    assert.deepEqual(read.userBlocks[i].data, pair[i].data);
  }
  assert.equal(readTouchReplay(read)[0].worldFrames, 11);
  decoded.userBlocks.push(decoded.userBlocks.at(-1));
  assert.throws(() => encodeReplay(decoded));
});
