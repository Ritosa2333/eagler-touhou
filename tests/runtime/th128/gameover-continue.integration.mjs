import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {pauseWorld, sha} from './pause-world.mjs';

const world = pauseWorld(process.argv[2]);
const {r, events, durable, state, error, pauseState, need, counts} = world;
let native,
  sound,
  gameTicks = 0,
  menuTicks = 0;

const {trace} = world;
const inputDigest = createHash('sha256');
let lastHeld = 0,
  continues = 0;
let naturalGameOvers = 0,
  titleCommitted = false,
  scoreReceipt = null,
  scoreWrites = 0,
  controller;
async function consumeNaturalGameOver() {
  ++naturalGameOvers;
  assert(naturalGameOvers <= 2);
  const before = state(),
    frozenFrame = before.frame,
    frozenRandom = before.flow.gameRandom;
  assert(before.motivationRaw < 0);
  assert.equal(before.debug.runTainted, false);
  assert.equal(before.normalRecord.frames, frozenFrame);
  const initial = pauseState();
  assert.equal(initial.kind, 1);
  assert.equal(initial.continues, naturalGameOvers - 1);
  assert.equal(initial.active, true);
  assert.equal(initial.disabled[0], false);
  if (naturalGameOvers === 2) assert.equal(initial.disabled[2], true);
  durable('natural-gameover-' + naturalGameOvers + '.json', {
    gameTicks,
    continues,
    actualState: before,
    pause: initial,
    syntheticAudioStorage: true,
  });
  if (naturalGameOvers === 2) {
    assert.equal(native._th128_world_replay_save_open(), 0, 'continued native run must reject replay saving');
    trace.push({kind: 'continuedReplayRejected', error: error()});
  }
  let resumed = false;
  controller = new sound.OriginalPauseController({
    module: native,
    releaseInput() {
      need(native._th128_world_input(0, 0, 763), 'release_original_pause_input');
      lastHeld = 0;
    },
    consumeSound: world.drain,
    audio: {
      async enter() {
        events.push('synthetic-menu-audio-enter');
      },
      async leave() {
        events.push('synthetic-menu-audio-leave');
      },
      async suspend() {},
    },
    onResume() {
      resumed = true;
      ++continues;
    },
    onTitle() {
      titleCommitted = true;
    },
    onRestart() {
      throw Error('Restart outside598scope');
    },
    async onPresentation(snapshot) {
      assert.equal(snapshot.serial, initial.serial);
    },
  });
  await controller.open({alreadyOpened: true});
  const choose = naturalGameOvers === 1 ? 0 : 1;
  for (let steps = 0; controller.active && steps < 100; ++steps) {
    const menu = pauseState();
    if (menu.ready && !menu.closing) {
      const code = menu.selection === choose ? 'KeyZ' : 'ArrowDown';
      controller.keyDown(code);
      controller.keyUp(code);
    }
    await controller.step();
    ++menuTicks;
    const after = state();
    assert.equal(after.frame, frozenFrame, 'pause must not advance World frame');
    assert.deepEqual(after.flow.gameRandom, frozenRandom, 'pause must not advance gameplay RNG');
  }
  assert.equal(controller.active, false, 'bounded original menu must commit its selected action');
  assert.equal(pauseState().active, false);
  if (naturalGameOvers === 1) {
    assert.equal(resumed, true);
    assert.equal(continues, 1);
    assert.equal(pauseState().continues, 1);
    const after = state();
    assert.equal(after.scoreRaw, 0);
    assert.equal(after.motivationRaw, 20000);
    assert.equal(after.normalRecord.frames, before.normalRecord.frames);
    assert.equal(after.normalRecord.prepared, false);
    durable('actual-continue-commit.json', {
      before: initial,
      after: pauseState(),
      actualState: after,
      menuTicks,
      continues,
    });
  } else {
    assert.equal(titleCommitted, true);
    assert.equal(resumed, false);
    assert.equal(continues, 1);
    durable('actual-failed-title-action.json', {pause: pauseState(), actualState: state(), menuTicks, continues});
  }
  await controller.dispose();
  controller = null;
}
try {
  ({native, sound} = await world.open());
  await world.configure();
  const started = Date.now();
  while (!titleCommitted && gameTicks < r.maxGameTicks && Date.now() - started < r.maxWallMs) {
    const message = JSON.parse(native.UTF8ToString(native._th128_world_message_state()));
    const confirm = message.active && message.waiting && gameTicks % 12 === 0,
      holding = 512 | (confirm ? 1 : 0),
      pressed = holding & ~lastHeld,
      released = lastHeld & ~holding;
    const tick = await world.step(holding, pressed, released);
    ++gameTicks;
    lastHeld = holding;
    inputDigest.update(Buffer.from(Uint16Array.from([holding, pressed, released]).buffer));
    if (tick === 2) await consumeNaturalGameOver();
    else need(tick, 'actual_World_tick');
    if (gameTicks % 500 === 0)
      process.stdout.write(
        JSON.stringify({progress: {gameTicks, naturalGameOvers, continues, elapsedMs: Date.now() - started}}) + '\n',
      );
  }
  assert(
    titleCommitted && naturalGameOvers === 2 && continues === 1,
    'bounded natural failure/continue/Title chain incomplete',
  );
  const before = state();
  assert.equal(before.normalRecord.frames, gameTicks - naturalGameOvers);
  assert.equal(before.normalTerminal.begun, false);
  assert.equal(before.normalRecord.normalClear, false);
  assert.equal(before.normalRecord.prepared, false);
  assert.equal(before.debug.runTainted, false);
  const timestamp = BigInt(Math.floor(Date.now() / 1000)),
    bytes = native._th128_world_records_prepare(
      Number(timestamp & 0xffffffffn),
      Number(timestamp >> 32n),
      performance.now() / 1000,
    );
  assert.equal(bytes, 52232, error());
  const actual = state(),
    pointer = native._th128_world_records_data();
  const profile = native.HEAPU8.slice(pointer, pointer + bytes),
    metadata = {...actual.normalRecord, generation: actual.flow.worldGeneration};
  const capture = {profile, native: metadata, runId: 'case598-actual-failed-A1-continue1'};
  assert.equal(metadata.terminalStatsPrepared, false);
  assert.equal(metadata.normalClear, false);
  const view = new DataView(profile.buffer, profile.byteOffset, profile.byteLength);
  for (let route = 0; route < 7; ++route)
    for (let rank = 0; rank < 5; ++rank)
      assert.equal(
        view.getUint32(route * 1644 + 0x658 + rank * 4, true),
        0,
        'failure must not grant any route clear',
      );
  const store = {
    async commit(revision, source) {
      assert.equal(revision, 0);
      ++scoreWrites;
      const written = {
        revision: 1,
        runId: source.runId,
        native: {...source.native},
        profile: source.profile.slice(),
        strictFullReadback: true,
        strictDurability: true,
      };
      const readback = structuredClone(written);
      assert.deepEqual(readback.profile, source.profile);
      durable('actual-failed-native-profile-52232.bin', Buffer.from(source.profile));
      return readback;
    },
  };
  scoreReceipt = await sound.persistOwnedNativeScoreCapture(native, store, 0, capture);
  assert.equal(scoreReceipt.nativeAcknowledged, true);
  assert.equal(scoreWrites, 1);
  const final = state();
  assert.equal(final.normalRecord.acknowledged, true);
  assert.equal(final.normalRecord.normalClear, false);
  assert.equal(final.frame, before.frame);
  assert.deepEqual(final.flow.gameRandom, before.flow.gameRandom);
  const result = {
    passed: true,
    ...counts,
    gameTicks,
    recordedFrames: final.normalRecord.frames,
    naturalGameOvers,
    continues,
    menuTicks,
    titleActionCommitted: titleCommitted,
    scoreWrites,
    profileBytes: bytes,
    profileSHA256: sha(Buffer.from(profile)),
    nativeACK: true,
    zeroClearCounters: true,
    gameRandom: final.flow.gameRandom,
    inputSHA256: inputDigest.digest('hex'),
    extraWorldTicksAfterTitle: 0,
    nativeError: error(),
    pause: pauseState(),
    actualNativeWorldAndPauseController: true,
    syntheticAudioOutputAndScoreStore: true,
    browser: 0,
    GPU: 0,
    realDurableACK: 0,
    fullTitleMainPrepared: false,
    purpose:
      'natural failure/oneContinue/failedTitle action/native score ACK; no unassisted clear gate, no rerun accepted fullroutes',
    trace,
  };
  assert.equal(result.nativeError, '');
  durable('branch-result.json', result);
  console.log(JSON.stringify(result));
} catch (e) {
  durable('first-failure.json', {
    message: e.message,
    stack: e.stack,
    ...counts,
    gameTicks,
    menuTicks,
    naturalGameOvers,
    continues,
    titleCommitted,
    actualState: native ? state() : null,
    pause: native ? pauseState() : null,
    nativeError: native ? error() : null,
    trace,
    syntheticAudioOutputAndScoreStore: true,
  });
  console.error(e.stack);
  process.exitCode = 1;
} finally {
  await controller?.dispose();
  await world.close();
}
