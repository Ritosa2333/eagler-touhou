import assert from 'node:assert/strict';
import test from 'node:test';
import { createThprac128Session } from '../../../ports/th128/site/runtime/thprac128.mjs';
import { bootPlay } from '../../runtime/th128/play.mjs';
import { nativeStub } from './native-receipt.mjs';

const routes = [
  ['A1-3', 3],
  ['A2-3', 5],
  ['B1-3', 8],
  ['B2-3', 10],
  ['C1-3', 13],
  ['C2-3', 15],
  ['EX', 16],
];

async function launchPage({ held, tainted = true, error = '' } = {}) {
  const controller = new AbortController(),
    requests = [];
  const page = await bootPlay({
    worldMode: Boolean(error),
    expose: ['startThprac128Session', 'startPracticeStage', 'transitionSelection'],
    replace: {
      lastCheckWorldError: error,
      async checkWorld(_emit, _updates, _shots, selection) {
        requests.push(selection);
        if (held) await held;
        if (!error && page.menu.launching && page.menu.launchSelection === selection)
          Object.assign(page.state, { stageSelection: selection, active: true, worldMode: true });
      },
    },
  });
  const { state } = page;
  state.mainController = { prepared: true };
  state.stageCatalog = {
    stages: [
      { id: 1 },
      { id: 2 },
      ...routes.map(([name, id]) => ({
        id,
        ecl: 'st_' + name.toLowerCase().replace('-', '_') + '.ecl',
      })),
    ],
  };
  Object.assign(state.module, {
    _th128_world_set_debug_infinite_respawn() {},
    _th128_world_state: () =>
      JSON.stringify({
        frame: 0,
        debug: { runTainted: tainted },
        flow: { currentId: state.stageSelection.stage.id, difficulty: state.stageSelection.difficulty },
      }),
    _th128_world_prepare_thprac128() {},
    _th128_world_thprac128_state() {
      const { receipt } = nativeStub(state.stageSelection.thprac);
      return JSON.stringify({ ...receipt, nonNormal: tainted });
    },
  });
  const owner = { signal: controller.signal, isCurrent: () => !controller.signal.aborted };
  return { ...page, requests, controller, owner };
}

for (const [route, stage] of routes) {
  test(route + ' starts a fresh, unranked debug run', async () => {
    const { startPracticeStage, owner, requests } = await launchPage();
    const receipt = await startPracticeStage(route, owner);
    assert.equal(requests.length, 1);
    const [selection] = requests;
    assert.equal(selection.stage.id, stage);
    assert.equal(selection.difficulty, stage === 16 ? 4 : 1);
    assert.equal(selection.seed, 34772);
    assert.equal(selection.progress, 0);
    assert.equal(selection.carryToken, undefined);
    assert.equal(selection.debugJump.normalModeClear, false);
    assert.equal(receipt.nativeTainted, true);
    assert.equal(receipt.normalModeClear, false);
    assert.equal(receipt.stageId, stage);
  });
}

test('invalid and retired debug launches never start a world', async () => {
  const { startPracticeStage, controller, owner, requests } = await launchPage();
  await assert.rejects(startPracticeStage('all-unlocked', owner), /路线/);
  controller.abort();
  await assert.rejects(startPracticeStage('A1-3', owner), { name: 'AbortError' });
  assert.equal(requests.length, 0);
});

test('the debug route cannot accept an ordinary record owner', async () => {
  const { startPracticeStage, owner } = await launchPage({ tainted: false });
  await assert.rejects(startPracticeStage('A1-3', owner), /taint/);
});

test('Extra phase and resources reach the world without a debug jump or carry', async () => {
  const { startThprac128Session, owner, requests } = await launchPage();
  const session = createThprac128Session({ stage: 15, section: 156, phase: 3, motivation: 54321 }, 4);
  const receipt = await startThprac128Session(session, owner);
  assert.equal(requests.length, 1);
  const [selection] = requests;
  assert.equal(selection.stage.id, 16);
  assert.deepEqual(selection.thprac.params, session.params);
  assert.equal(selection.carryToken, undefined);
  assert.equal(selection.debugJump, undefined);
  assert.equal(receipt.nativeTainted, true);
  assert.equal(receipt.normalModeClear, false);
});

for (const mode of ['debug', 'thprac'])
  for (const successor of [false, true]) {
    test(
      mode + (successor ? ' abort leaves the successor running' : ' abort cancels only its pending launch'),
      async () => {
        const held = Promise.withResolvers();
        const { startPracticeStage, startThprac128Session, owner, controller, menu, requests } = await launchPage({
          held: held.promise,
        });
        const start = () =>
          mode === 'debug'
            ? startPracticeStage('A2-3', owner)
            : startThprac128Session(createThprac128Session(), owner);
        const pending = start();
        await assert.rejects(start(), /pending/);
        assert.equal(requests.length, 1);
        if (successor) {
          menu.launchSelection = { foreign: true };
          ++menu.launchId;
        }
        controller.abort();
        assert.equal(menu.launching, successor);
        held.resolve();
        await assert.rejects(pending, { name: 'AbortError' });
      },
    );
  }

test('an untainted native receipt stops the failed practice launch and releases it for retry', async () => {
  const { state, startThprac128Session, owner, requests } = await launchPage({ tainted: false });
  for (let attempt = 1; attempt <= 2; attempt++) {
    await assert.rejects(startThprac128Session(createThprac128Session(), owner), /receipt/);
    assert.equal(state.active, false);
    assert.equal(state.paused, true);
    assert.equal(requests.length, attempt);
  }
});

test('practice preserves native errors while its launch is current', async () => {
  const error = 'CONFIGURED_NATIVE_FAILURE';
  const { startThprac128Session, owner } = await launchPage({ error });
  await assert.rejects(startThprac128Session(createThprac128Session(), owner), { message: error });
});

test('a practice spell keeps automatic handoff and resets section selection for the next stage', async () => {
  const { startThprac128Session, transitionSelection, state, owner } = await launchPage();
  const session = createThprac128Session({ stage: 0, section: 7 });
  await startThprac128Session(session, owner);
  assert.equal(state.autoFlow, true);
  const next = transitionSelection({ configured: true, currentId: 1, progress: 0, nextId: 2, nextProgress: 1 });
  assert.equal(next.practiceContinuation, true);
  assert.deepEqual(next.thpracOrigin, session);
  assert.equal(next.thprac.params.stage, 1);
  assert.equal(next.thprac.params.section, 0);
});

test('title warmup does not change replay identity but gameplay assets do', async () => {
  const {
    state,
    checkpointModuleBuilds,
    thpracReplayResourceIdentity: identify,
  } = await bootPlay({
    expose: ['checkpointModuleBuilds', 'thpracReplayResourceIdentity'],
  });
  checkpointModuleBuilds.set(state.module, { artifacts: { 'core.wasm': { sha256: 'a'.repeat(64) } } });
  const base = new Map([
    ['runtime/st_a1_1.ecl', Uint8Array.of(1, 2, 3)],
    ['runtime/pl00.anm', Uint8Array.of(4, 5, 6)],
  ]);
  const warm = new Map([
    ...base,
    ['runtime/title.anm', Uint8Array.of(7)],
    ['runtime/title_v.anm', Uint8Array.of(8)],
  ]);
  const identity = await identify(state.module, base);
  assert.deepEqual(await identify(state.module, warm), identity);
  warm.set('runtime/pl00.anm', Uint8Array.of(4, 5, 7));
  assert.notDeepEqual(await identify(state.module, warm), identity);
});

test('the practice route opens once after runtime readiness', async () => {
  let opens = 0;
  const { state, syncThpracRouteMenu } = await bootPlay({
    practiceMenu: {
      open() {
        ++opens;
      },
    },
    expose: ['syncThpracRouteMenu'],
  });
  state.stageCatalog = { stages: [] };
  const snapshot = { page: 2, ready: true };
  syncThpracRouteMenu(snapshot);
  assert.equal(opens, 0);
  Object.assign(state.module, nativeStub(createThprac128Session()).module);
  syncThpracRouteMenu(snapshot);
  syncThpracRouteMenu(snapshot);
  assert.equal(opens, 1);
});
