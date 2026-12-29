import fs from 'node:fs';
import {bootPlay} from './play.mjs';
import {webAudio, until} from './audio-fixture.mjs';
import assert from 'node:assert/strict';
import {pauseWorld, sha, MenuLedger} from './pause-world.mjs';

const world = pauseWorld(process.argv[2]);
const {r, events, durable, state, error, pauseState, need, counts} = world;
let native,
  sound,
  gameTicks = 0,
  menuTicks = 0;

let controller = null,
  ui = null,
  actualNativeCalls = [],
  heldSessions = [],
  rows = [];
const limits = {worldTicks: 6, menuTicks: 220};
function barrier() {
  let release, mark;
  const held = new Promise((resolve) => {
      release = resolve;
    }),
    entered = new Promise((resolve) => {
      mark = resolve;
    });
  return {held, entered, release, mark, arrived: false};
}
function check(name, work) {
  work();
  rows.push({name, passed: true});
}
async function bounded(p, label) {
  let timer;
  try {
    return await Promise.race([
      p,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('Bounded wait expired: ' + label)), 5000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function makeConsumer(queue) {
  if (r.play)
    assert.equal(
      sha(fs.readFileSync(r.play)),
      sha(fs.readFileSync(new URL('../../../ports/th128/site/play.mjs', import.meta.url))),
      'request and loaded play page differ',
    );
  const instrumented = new Proxy(native, {
    get(target, key) {
      const value = Reflect.get(target, key);
      if (typeof value !== 'function') return value;
      return (...args) => {
        if (String(key).startsWith('_th128_')) actualNativeCalls.push({name: String(key), args: [...args]});
        return Reflect.apply(value, target, args);
      };
    },
  });
  const forbidden = (label) => () => {
    throw Error('Outside admitted lifecycle scope: ' + label);
  };
  class Gate extends sound.MenuAudioGate {
    constructor(q) {
      super(q, {createContext: () => webAudio(events)});
    }
  }
  const page = await bootPlay({
    controls: false,
    expose: ['originalPauseConsumer'],
    modules: {
      './runtime/sound.mjs': {
        OriginalPauseController: sound.OriginalPauseController,
        MenuAudioGate: Gate,
        OwnedMenuSoundLedger: MenuLedger,
        consumeMenuSoundWindow: sound.consumeMenuSoundWindow,
        originalReplayPreviewPacket: sound.originalReplayPreviewPacket,
        originalReplayNameContextPacket: sound.originalReplayNameContextPacket,
        originalNameProfilePacket: sound.originalNameProfilePacket,
        OwnedReplayStore: forbidden('automaticReplayStore'),
        OwnedLastNameFieldStore: forbidden('automaticNameStore'),
      },
      './runtime/draw.mjs': {loadOriginalHelpPage: forbidden('graphics')},
      './inspector.mjs': {safeAssetUrl: forbidden('assetURL')},
    },
    replace: {
      ordinaryWorldAudioLane: async () => null,
      resetHighFrameratePresentation: forbidden('resume'),
      worldMovementInput: forbidden('movement'),
      status: forbidden('status'),
      returnToTitle: forbidden('Title'),
      returnOwnedReplayToTitle: forbidden('ReplayTitle'),
      restartOwnedReplay: forbidden('ReplayRestart'),
      recordOwnedMainSession: forbidden('recordOwnedMainSession'),
      prepareStage: forbidden('prepareStage'),
      startLaunch: forbidden('startLaunch'),
    },
  });
  ui = page.state;
  Object.assign(ui, {
    module: instrumented,
    action: 1,
    stageSelection: {stage: {id: 1}, difficulty: r.rank},
    gameSounds: queue,
    nativePause: null,
    pressed: new Set(),
    worldMode: true,
    active: true,
    paused: true,
    replayPlayback: false,
    nameFieldProfile: null,
  });
  Object.assign(page.menu, {pauseOpen: true, page: 'pause', fault: false});
  return page.originalPauseConsumer;
}
function installStores(label) {
  const gate = barrier(),
    slots = Array(25).fill(null),
    profile = {syntheticOwner: label};
  const replayStore = {
    async observe() {
      events.push({store: label, op: 'observe-replay'});
      return slots;
    },
    save() {
      throw Error('No replay save transaction admitted');
    },
  };
  const nameStore = {
    async observe() {
      events.push({store: label, op: 'observe-name-enter'});
      gate.arrived = true;
      gate.mark();
      await gate.held;
      events.push({store: label, op: 'observe-name-release'});
      return profile;
    },
    save() {
      throw Error('No name save transaction admitted');
    },
  };
  ui.replayStore = replayStore;
  ui.nameFieldStore = nameStore;
  ui.replaySlots = null;
  ui.nameFieldProfile = {syntheticSuccessorSentinel: label};
  return {gate, slots, replayStore, nameStore, profile, label};
}
async function recordThree() {
  for (let i = 0; i < 3; ++i) {
    ++gameTicks;
    assert(gameTicks <= limits.worldTicks);
    need(await world.step(), 'actual World tick');
  }
  const s = state();
  assert.equal(s.frame, 3);
  assert.equal(s.normalRecord.frames, 3);
  assert.equal(s.debug.runTainted, false);
  assert.equal(s.normalRecord.normalClear, false);
  return s;
}
async function navigateToHeldName(consumer, stores, label) {
  controller = consumer();
  const current = controller;
  await current.open();
  const frozen = state();
  assert.equal(pauseState().disabled[2], false);
  for (let step = 0; step < 110; ++step) {
    const p = pauseState();
    if (p.ready && !p.closing) {
      let key;
      if (p.confirm) key = p.confirmSelection === 0 ? 'KeyZ' : 'ArrowDown';
      else key = p.selection === 2 ? 'KeyZ' : 'ArrowDown';
      current.keyDown(key);
      current.keyUp(key);
    }
    let settled = false;
    const pending = current.step().then(
      () => {
        settled = true;
        return {ok: true};
      },
      (error) => {
        settled = true;
        return {ok: false, error};
      },
    );
    ++menuTicks;
    assert(menuTicks <= limits.menuTicks);
    await until(() => settled || stores.gate.arrived);
    const now = state();
    assert.equal(now.frame, frozen.frame);
    assert.deepEqual(now.flow.gameRandom, frozen.flow.gameRandom);
    if (stores.gate.arrived) {
      await stores.gate.entered;
      await Promise.resolve();
      assert.equal(settled, false, 'explicit name observation is still awaited');
      const opened = pauseState();
      assert.equal(opened.active, true);
      assert.equal(opened.action, 4);
      assert.equal(opened.replayPhase, 1);
      assert.equal(opened.replayProfileBound, false);
      const held = {...stores, controller: current, pending, settled: () => settled, opened, world: now};
      heldSessions.push(held);
      durable(label + '-save-owner-entered.json', {
        pause: opened,
        world: now,
        gameTicks,
        menuTicks,
        nativeCallCount: actualNativeCalls.length,
        explicitEntered: true,
        pending: true,
      });
      return held;
    }
    const outcome = await pending;
    assert.equal(outcome.ok, true, outcome.error?.stack);
  }
  throw Error('Original ReplaySave menu did not reach name barrier');
}
function resetAndProve(label) {
  world.reset();
  check(label + ' reset removes native pause', () =>
    assert.deepEqual(pauseState(), {configured: false, active: false}),
  );
  check(label + ' reset removes recording', () => {
    const s = state();
    assert.equal(s.normalRecord.started, false);
    assert.equal(s.normalRecord.frames, 0);
    assert.equal(s.normalRecord.normalClear, false);
  });
  const rejects = {
    pauseTick: native._th128_world_pause_tick(0, 0),
    saveOpen: native._th128_world_replay_save_open(),
    pauseCommit: native._th128_world_pause_commit(1),
  };
  check(label + ' no-owner calls rejected', () =>
    assert.deepEqual(rejects, {pauseTick: 0, saveOpen: 0, pauseCommit: 0}),
  );
  durable(label + '-reset.json', {
    pause: pauseState(),
    world: state(),
    rejects,
    meaning: 'No-owner operations, not a stale valid save ACK',
  });
}
try {
  const start = Date.now();
  let queue;
  ({native, sound, queue} = await world.open());
  const consumer = await makeConsumer(queue);
  await world.configure();
  const firstRecord = await recordThree(),
    oldStore = installStores('old');
  const old = await navigateToHeldName(consumer, oldStore, 'old');
  const firstGeneration = firstRecord.flow.worldGeneration;
  await bounded(old.controller.dispose(), 'old dispose');
  check('dispose does not claim native close', () => {
    assert.equal(old.controller.closed, true);
    assert.equal(pauseState().active, true);
    assert.equal(pauseState().replayPhase, 1);
  });
  ui.nativePause = null;
  ui.action++;
  ui.stageSelection = {stage: {id: 1}, difficulty: r.rank};
  resetAndProve('between-worlds');
  await world.configure();
  const secondRecord = await recordThree();
  check('new World generation', () => assert.notEqual(secondRecord.flow.worldGeneration, firstGeneration));
  const nextStore = installStores('successor'),
    next = await navigateToHeldName(consumer, nextStore, 'successor');
  check('both real native save entries', () =>
    assert.equal(actualNativeCalls.filter((x) => x.name === '_th128_world_replay_save_open').length, 2),
  );
  const beforeCalls = actualNativeCalls.length,
    beforeState = state(),
    beforePause = pauseState(),
    beforeSlots = ui.replaySlots,
    beforeProfile = ui.nameFieldProfile,
    beforeOwner = ui.nativePause;
  check('old await remains held after successor open', () => assert.equal(old.settled(), false));
  old.gate.release();
  const outcome = await bounded(old.pending, 'old callback settle');
  check('retired callback settles cleanly', () => assert.equal(outcome.ok, true, outcome.error?.stack));
  check('retired callback issues no native call', () => assert.equal(actualNativeCalls.length, beforeCalls));
  check('retired callback preserves successor refs', () => {
    assert.equal(ui.nativePause, beforeOwner);
    assert.equal(ui.replaySlots, beforeSlots);
    assert.equal(ui.nameFieldProfile, beforeProfile);
    assert.equal(ui.replayStore, nextStore.replayStore);
    assert.equal(ui.nameFieldStore, nextStore.nameStore);
  });
  check('retired callback preserves actual native state', () => {
    assert.deepEqual(state(), beforeState);
    assert.deepEqual(pauseState(), beforePause);
  });
  await bounded(next.controller.dispose(), 'successor dispose');
  ui.nativePause = null;
  ++ui.action;
  resetAndProve('final');
  const finalCalls = actualNativeCalls.length;
  next.gate.release();
  const nextOutcome = await bounded(next.pending, 'second callback settle');
  check('second disposed callback makes no native call', () => {
    assert.equal(nextOutcome.ok, true, nextOutcome.error?.stack);
    assert.equal(actualNativeCalls.length, finalCalls);
  });
  check('no save ACK or name commit', () => {
    assert.equal(actualNativeCalls.filter((x) => x.name === '_th128_world_replay_saved').length, 0);
    assert.equal(actualNativeCalls.filter((x) => x.name === '_th128_world_replay_snapshot').length, 0);
  });
  check('one Factory two Worlds six ticks', () => {
    assert.deepEqual(counts, {Factories: 1, WorldStarts: 2});
    assert.equal(gameTicks, 6);
  });
  check('no stderr from native', () => assert.equal(events.filter((x) => x && x.stderr).length, 0));
  const result = {
    passed: true,
    ...counts,
    gameTicks,
    recordedFrames: [firstRecord.normalRecord.frames, secondRecord.normalRecord.frames],
    menuTicks,
    worldGenerations: [firstGeneration, secondRecord.flow.worldGeneration],
    realNativeSaveOpens: 2,
    lateNativeCalls: 0,
    menuFrameAndGameRNGFrozen: true,
    checks: rows.length,
    rows,
    fullOriginalConsumer: true,
    actualWorldReset: true,
    nativeRetiredByDispose: false,
    nativeResetAndReopenProven: true,
    storageAndAudioSynthetic: true,
    browser: 0,
    GPU: 0,
    nativeCompiles: 0,
    realDurableACK: 0,
    fullTitleMainPrepared: false,
    normalClearClaimed: false,
    fullReplayClaimed: false,
    sameWorldReopenWithoutResetProven: false,
    fullSaveTransactionProven: false,
    elapsedMs: Date.now() - start,
  };
  assert(result.elapsedMs < r.maxWallMs);
  durable('branch-result.json', result);
  durable('native-calls.json', actualNativeCalls);
  durable('synthetic-events.json', events);
  console.log(JSON.stringify(result));
} catch (e) {
  durable('first-failure.json', {
    message: e.message,
    stack: e.stack,
    ...counts,
    gameTicks,
    menuTicks,
    rows,
    world: native ? state() : null,
    pause: native ? pauseState() : null,
    nativeError: native ? error() : null,
    nativeCalls: actualNativeCalls,
    events,
  });
  console.error(e.stack);
  process.exitCode = 1;
} finally {
  for (const h of heldSessions) {
    h.gate.release();
    await bounded(h.controller.dispose(), 'cleanup dispose').catch(() => {});
    await bounded(h.pending, 'cleanup pending').catch(() => {});
  }
  if (controller) await bounded(controller.dispose(), 'last controller').catch(() => {});
  await world.close();
}
