import assert from 'node:assert/strict';
import test from 'node:test';
import {loadOriginalHelpPage} from '../../../ports/th128/site/runtime/draw.mjs';
import {bootPlay} from './play.mjs';

function barrier() {
  const entered = Promise.withResolvers(),
    held = Promise.withResolvers();
  return {
    entered: entered.promise,
    held: held.promise,
    mark: entered.resolve,
    release: held.resolve,
    reject: held.reject,
  };
}

const fnv = (b) => {
  let h = 0x811c9dc5;
  for (const v of b) h = Math.imul(h ^ v, 0x01000193) >>> 0;
  return h;
};

function native(id, events, snapshot) {
  const heap = Uint8Array.from({length: 2048}, (_, n) => n & 255),
    call = (name) => events.push({kind: 'native', id, name});
  return {
    id,
    HEAPU8: heap,
    UTF8ToString: (x) => (typeof x === 'string' ? x : 'native-seam'),
    _th128_world_pause_open: () => {
      call('pause_open');
      return 1;
    },
    _th128_world_pause_tick: () => {
      call('pause_tick');
      return 1;
    },
    _th128_world_pause_commit: () => {
      call('pause_commit');
      return 1;
    },
    _th128_world_pause_state: () => JSON.stringify(snapshot),
    _th128_world_error: () => '',
    _th128_world_replay_snapshot: () => {
      call('snapshot');
      return 300;
    },
    _th128_world_replay_data: () => {
      call('data');
      return 100;
    },
    _th128_world_replay_checksum: () => {
      call('checksum');
      return fnv(heap.slice(100, 400));
    },
    _th128_world_replay_saved: () => {
      call('saved');
      return 1;
    },
    _th128_world_replay_save_open: () => {
      call('save_open');
      return 1;
    },
  };
}
async function environment(point) {
  const events = [],
    gate = barrier(),
    phase3 = ['replay-save', 'name-save'].includes(point),
    manual = point === 'help',
    restarting = point === 'restart';
  const snapshot = {
    active: true,
    ready: true,
    action: restarting ? 6 : phase3 || manual ? 0 : 4,
    replayPhase: phase3 ? 3 : 0,
    replaySlot: 1,
    replaySerial: 7,
    replayName: [65, 65, 65, 65, 65, 65, 65, 65, 0],
    replayNameContextReady: true,
    manual,
    helpPage: 3,
  };
  const A = native('A', events, snapshot),
    selection = {stage: {id: 10}, difficulty: 1};

  const statuses = [];
  const {state, menu, originalPauseConsumer} = await bootPlay({
    expose: ['originalPauseConsumer'],
    replace: {
      status(value) {
        statuses.push(value);
        events.push({kind: 'status', value});
      },
      bindOriginalReplayPreviews: () => events.push({kind: 'bind', name: 'previews'}),
      bindOriginalNameProfile: () => events.push({kind: 'bind', name: 'name-profile'}),
      bindOriginalReplayNameContext: () => events.push({kind: 'bind', name: 'name-context'}),
      async ordinaryWorldAudioLane() {
        await wait('audio-lane');
        return point === 'audio-lane'
          ? {
              sound() {
                events.push({kind: 'sound-after-lane'});
              },
            }
          : null;
      },
      releaseOriginalPauseInput: () => events.push({kind: 'release-input'}),
      helpPageRecord: (page) => ({page, file: 'help/' + page}),
      prepareStage: (id) => ({stage: {id}}),
      async startLaunch(selection) {
        events.push({kind: 'launch', stage: selection.stage.id});
      },
      async recordOwnedMainSession() {
        await wait('restart');
        events.push({kind: 'store-completed', tag: 'restart'});
      },
      returnToTitle: () => events.push({kind: 'title'}),
      returnOwnedReplayToTitle: () => events.push({kind: 'replay-title'}),
      restartOwnedReplay: async () => events.push({kind: 'restart-replay'}),
    },
    modules: {
      './runtime/sound.mjs': {
        OwnedMenuSoundLedger: class {},
        consumeMenuSoundWindow: async () => events.push({kind: 'sound-consume'}),
      },
      './runtime/draw.mjs': {
        async loadOriginalHelpPage() {
          await wait('help');
          events.push({kind: 'allowed-old-loader-completion'});
        },
      },
      './inspector.mjs': {safeAssetUrl: (base, file) => base + file},
    },
  });
  Object.assign(state, {
    module: A,
    action: 7,
    stageSelection: selection,
    nativePause: null,
    gameSounds: {
      context: {state: 'running'},
      gain: {gain: {value: 1}},
      channels: new Set(),
      retiredChannels: new Set(),
      disposed: false,
      stopChannel() {},
    },
    controller: new AbortController(),
    renderer: {id: 'A'},
    base: 'assets/',
    pressed: new Set(),
    worldMode: true,
    active: true,
    paused: true,
    replayPlayback: false,
    replaySlots: [{digest: 'old0'}, {digest: 'old1'}],
    nameFieldProfile: {digest: 'old-name'},
    manualPageLoaded: 0,
  });
  Object.assign(menu, {pauseOpen: true, page: 'pause', fault: false});
  const wait = async (tag) => {
    events.push({kind: 'wait-entry', tag});
    if (tag === point) {
      gate.mark();
      await gate.held;
    }
  };
  const oldSlots = [{digest: 'observed0'}, {digest: 'observed1'}],
    oldName = {digest: 'observed-name'},
    savedName = {digest: 'saved-name'};
  const receipt = {
    strictFullReadback: true,
    digest: 'saved',
    bytes: 300,
    rawBytes: 300,
    rawChecksum: fnv(A.HEAPU8.slice(100, 400)),
  };
  const replayStore = {
    async observe() {
      await wait('replay-observe');
      events.push({kind: 'store-completed', tag: 'replay-observe'});
      return oldSlots;
    },
    async save() {
      await wait('replay-save');
      events.push({kind: 'store-completed', tag: 'replay-save'});
      return receipt;
    },
  };
  const nameStore = {
    async observe() {
      await wait('name-observe');
      return oldName;
    },
    async save() {
      await wait('name-save');
      events.push({kind: 'store-completed', tag: 'name-save'});
      return savedName;
    },
  };
  state.replayStore = replayStore;
  state.nameFieldStore = nameStore;

  const controller = originalPauseConsumer();
  controller.active = true;
  return {
    events,
    gate,
    state,
    menu,
    statuses,
    controller,
    A,
    oldSlots,
    oldName,
    savedName,
    receipt,
    snapshot,
    replayStore,
    nameStore,
  };
}
function snapshotWrites(e) {
  return {
    slots: e.state.replaySlots,
    slot1: e.state.replaySlots?.[1],
    name: e.state.nameFieldProfile,
    manual: e.state.manualPageLoaded,
    menuOpen: e.menu.pauseOpen,
  };
}
async function executeScenario(point, mode) {
  const e = await environment(point);
  let settled = false;
  const pending = e.controller.step().then(
    () => {
      settled = true;
      return {ok: true};
    },
    (error) => {
      settled = true;
      return {ok: false, error};
    },
  );
  await Promise.race([
    e.gate.entered,
    pending.then(({error}) => {
      throw error ?? Error('barrier never entered ' + point);
    }),
  ]);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(settled, false, 'the awaited operation must still be held');
  if (mode === 'dispose') await e.controller.dispose();
  if (mode === 'replace' || mode === 'reject-replace') {
    e.state.module = native('B', e.events, e.snapshot);
    e.state.nativePause = {active: true};
    e.state.replaySlots = [{digest: 'successor0'}, {digest: 'successor1'}];
    e.state.nameFieldProfile = {digest: 'successor-name'};
    e.state.manualPageLoaded = 9;
    e.state.replayStore = {
      async observe() {
        e.events.push({kind: 'successor-store'});
        return [];
      },
      async save() {
        e.events.push({kind: 'successor-store'});
        return e.receipt;
      },
    };
    e.state.nameFieldStore = {
      async observe() {
        e.events.push({kind: 'successor-name'});
        return {};
      },
      async save() {
        e.events.push({kind: 'successor-name'});
        return {};
      },
    };
  }
  if (mode === 'selection') e.state.stageSelection = {stage: {id: 1}, difficulty: 0};
  if (mode === 'store') e.state.replayStore = {};
  const boundary = e.events.length,
    before = snapshotWrites(e),
    statusCount = e.statuses.length;
  if (mode.startsWith('reject')) e.gate.reject(Error('expected-current-failure'));
  else e.gate.release();
  const outcome = await pending;
  if (mode === 'reject-current') {
    assert.equal(outcome.ok, false);
    assert.match(outcome.error.message, /expected-current-failure/);
    return;
  }
  assert.equal(outcome.ok, true, outcome.error?.stack);
  if (mode === 'current') {
    if (point === 'replay-observe' || point === 'name-observe') {
      assert.equal(e.state.replaySlots, e.oldSlots);
      assert.equal(e.state.nameFieldProfile, e.oldName);
      assert.equal(e.events.filter((v) => v.kind === 'native' && v.name === 'save_open').length, 1);
    }
    if (point === 'replay-save' || point === 'name-save') {
      assert.equal(e.state.nameFieldProfile, e.savedName);
      assert.equal(e.state.replaySlots[1].digest, 'saved');
      assert.equal(e.events.filter((v) => v.kind === 'native' && v.name === 'saved').length, 1);
    }
    if (point === 'help') assert.equal(e.state.manualPageLoaded, 3);
    if (point === 'restart')
      assert.deepEqual(
        e.events.filter((v) => v.kind === 'launch'),
        [{kind: 'launch', stage: 6}],
      );
    if (point === 'audio-lane') assert(e.events.some((v) => v.kind === 'sound-after-lane'));
  } else {
    const late = e.events
      .slice(boundary)
      .filter((v) => v.kind !== 'store-completed' && v.kind !== 'allowed-old-loader-completion');
    assert.deepEqual(late, [], 'retired callback made new native/store/bind/UI calls');
    assert.deepEqual(snapshotWrites(e), before, 'retired callback changed successor state');
    assert.equal(e.statuses.length, statusCount);
  }
}

async function helpLoaderScenario(t, mode) {
  const gate = barrier(),
    calls = [],
    textures = new Map();
  let current = true,
    closed = 0;
  const gl = {
    NO_ERROR: 0,
    createTexture() {
      calls.push('createTexture');
      return {};
    },
    bindTexture() {
      calls.push('bindTexture');
    },
    texImage2D() {
      calls.push('texImage2D');
    },
    texSubImage2D() {
      calls.push('texSubImage2D');
    },
    texParameteri() {},
    getError() {
      return 0;
    },
    deleteTexture() {},
  };
  const renderer = {
    gl,
    textures,
    disposed: false,
    releaseTexture() {
      calls.push('releaseTexture');
    },
  };

  const prior = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, 'createImageBitmap', prior);
    else delete globalThis.createImageBitmap;
  });
  globalThis.createImageBitmap = async () => {
    gate.mark();
    await gate.held;
    return {
      close() {
        closed++;
      },
    };
  };
  const ac = new AbortController();
  const p = loadOriginalHelpPage(
    renderer,
    {page: 3, url: 'data:application/octet-stream;base64,AQID', width: 384, height: 448},
    {signal: ac.signal, isCurrent: () => current},
  ).then(
    () => ({ok: true}),
    (error) => ({ok: false, error}),
  );
  await Promise.race([
    gate.entered,
    p.then(({error}) => {
      throw error ?? Error('no bitmap requested');
    }),
  ]);
  if (mode === 'retired') current = false;
  if (mode === 'aborted') ac.abort();
  gate.release();
  const outcome = await p;
  assert.equal(closed, 1, 'bitmap must be closed exactly once');
  if (mode === 'current') {
    assert.equal(outcome.ok, true, outcome.error?.stack);
    assert(calls.includes('texSubImage2D'));
    assert.equal(textures.get('46:1')?.helpPage, 3);
  } else {
    assert.deepEqual(calls, [], 'retired help loader uploaded to renderer');
    assert.equal(textures.size, 0);
    assert.equal(outcome.ok, false);
    assert.equal(outcome.error.name, 'AbortError');
  }
}
for (const point of ['replay-observe', 'name-observe', 'replay-save', 'name-save', 'help', 'audio-lane', 'restart']) {
  for (const mode of ['current', 'dispose', 'replace', 'reject-current', 'reject-replace']) {
    test('pause ' + point + '/' + mode, () => executeScenario(point, mode));
  }
}
for (const [point, mode] of [
  ['replay-save', 'selection'],
  ['replay-save', 'store'],
  ['name-observe', 'selection'],
]) {
  test('pause ' + point + '/' + mode, () => executeScenario(point, mode));
}
for (const mode of ['current', 'retired', 'aborted']) {
  test('help image upload/' + mode, (t) => helpLoaderScenario(t, mode));
}
