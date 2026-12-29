import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import test from 'node:test';
import {FireControl} from '../../ports/th03/web/fire-control.js';
import {createMatchInput} from '../../ports/th03/web/native-match-input.mjs';

const modulePath = process.env.TH03_TEST_CLASSIC;
const packagePath = process.env.TH03_TEST_DATA;
const create = modulePath && (await import(pathToFileURL(resolve(modulePath)))).default;

test('production Wasm and the standalone page agree on both lanes, selection, menus and charge', {
  skip: !modulePath && 'Set TH03_TEST_CLASSIC to classic.js',
}, async () => {
  const game = await create();
  assert.equal(typeof game._th03_classic_prepare_pair, 'function');
  let scene = 9;
  const monitor = {
    _th03_classic_scene: () => scene,
    _th03_classic_surrender_allowed: () => true,
    _th03_classic_surrender() {},
    _th03_classic_assist_pair() {},
  };
  const standalone = createMatchInput(monitor, {restartVote: true});
  const native = createMatchInput(Object.assign(game, monitor), {restartVote: true});
  const fire = new FireControl();
  let state = 91, playing = false;
  const next = () => (state = Math.imul(state, 1664525) + 1013904223 >>> 0);
  for (let frame = 0; frame < 4096; ++frame) {
    scene = frame % 271 < 160 ? 9 : 3;
    const pair = frame === 0 ? [516, 104] : [next() >>> 20, next() >>> 20];
    assert.deepEqual(native.prepare(pair, frame), standalone.prepare(pair, frame), 'room frame ' + frame);
    assert.deepEqual(native.pause.state, standalone.pause.state);
    const buttons = pair[0], options = pair[1] & 3;
    const transition = playing !== (scene === 9);
    if (transition) fire.reset();
    playing = scene === 9;
    const shot = fire.sample(!!(buttons & 512), !!(buttons & 32), frame * 1000 / 60, playing && !!(options & 1));
    const bits = (buttons & 31) | (shot ? 32 : 0);
    const system = bits | (buttons & 128 ? 4096 : 0) | (buttons & 256 ? 8192 : 0);
    const at = game._th03_classic_prepare_solo(buttons, scene, options) >>> 2;
    assert.deepEqual([...game.HEAP32.subarray(at, at + 4)], [bits, system, +(!!(buttons & 32)), +transition]);
  }
});

test('a real battle restores controller state and native simulation before re-sampling', {
  skip: !(modulePath && packagePath) && 'Set TH03_TEST_CLASSIC and TH03_TEST_DATA',
}, async () => {
  const {launchBrowser} = await import('../../tools/browser/launch.mjs');
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    const origin = 'http://127.0.0.1:18913';
    const files = new Map([
      ['classic.js', resolve(modulePath)], ['classic.wasm', resolve(modulePath).replace(/\.js$/, '.wasm')],
      ['th03.data', resolve(packagePath)], ['msgothic.ttc', resolve(import.meta.dirname, '../../common/fonts/msgothic.ttc')],
    ]);
    for (const name of ['managed-data.mjs', 'native-match-input.mjs', 'native-confirmed-driver.mjs',
      'native-charge-sample.mjs', 'fire-control.js', 'touch-input.js', 'native-versus-pause.mjs']) {
      files.set(name, resolve(import.meta.dirname, '../../ports/th03/web', name));
    }
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/') return route.fulfill({contentType: 'text/html', body: '<script src="/classic.js"></script>'});
      const path = files.get(url.pathname.slice(1));
      if (!path) return route.abort();
      return route.fulfill({path, contentType: path.endsWith('.mjs') ? 'text/javascript' : undefined});
    });
    await page.goto(origin);
    const outcome = await page.evaluate(async () => {
      const {ManagedContent} = await import('./managed-data.mjs');
      const {createMatchInput} = await import('./native-match-input.mjs');
      const {createConfirmedReplica} = await import('./native-confirmed-driver.mjs');
      const face = new FontFace('MS Gothic', 'url(/msgothic.ttc)');
      document.fonts.add(await face.load());
      const game = await window.createTh03Classic();
      const content = await ManagedContent.open(await (await fetch('/th03.data')).arrayBuffer());
      for (const dir of ['/content', '/user', '/user/REPLAY']) game.FS.mkdir(dir);
      for (const path of content.files.keys()) {
        if (!path.startsWith('native-th03/')) continue;
        const filename = '/content/' + path.slice(12);
        game.FS.mkdirTree(filename.slice(0, filename.lastIndexOf('/')));
        game.FS.writeFile(filename, new Uint8Array(await (await content.fetch(path)).arrayBuffer()));
      }
      const check = (condition, message) => { if (!condition) throw Error(message); };
      game._th03_classic_external_music(1);
      const solo = game._th03_classic_create();
      check(solo === 1, 'Solo creation ' + solo);
      check(game._th03_classic_step(0, 0, 0) === 0 && game._th03_classic_present(256), 'No title surface');
      game._th03_classic_destroy();
      game._th03_classic_room_seed(42);
      const created = game._th03_classic_create_versus();
      check(created === 1, 'Versus creation ' + created);
      game._th03_classic_defer_audio();
      const controls = createMatchInput(game, {});
      let frame = 0;
      while (frame < 750 && !game._th03_classic_surrender_allowed()) {
        const bits = frame % 60 < 5 ? 512 : 0;
        const {native} = controls.prepare([bits, bits], frame++);
        const result = game._th03_classic_step_pair(...native);
        check(result === 0, 'Selection ' + result);
      }
      const scene = game._th03_classic_scene();
      check(scene === 9 && game._th03_classic_surrender_allowed(), 'Did not reach battle, scene ' + scene);
      check(game._th03_classic_capture(0), 'No live checkpoint');
      const saved = controls.capture();
      const run = () => Array.from({length: 12}, (_, index) => {
        const {native} = controls.prepare([516, index < 3 ? 104 : 584], frame + index);
        check(game._th03_classic_step_pair(...native) === 0, 'Battle failed on tick ' + index);
        const address = game._th03_classic_audio_commands();
        const bytes = game._th03_classic_audio_command_count() * 4;
        return [native, game._th03_semantic_state_hash(), game._th03_semantic_replay_samples(),
          [...game.HEAPU8.slice(address, address + bytes)]];
      });
      const expected = run();
      check(controls.prepare([0, 128], frame + 12).menu.paused, 'No pause edge');
      check(game._th03_classic_restore(0), 'Restore failed');
      controls.restore(saved);
      check(controls.pause.state.owner === null, 'Stale pause owner after restore');
      const actual = run();
      const replica = createConfirmedReplica(game);
      game._th03_classic_prepare_pair = () => { throw Error('Replica recomputed fire'); };
      const step = game._th03_classic_step_pair;
      let received;
      game._th03_classic_step_pair = (...args) => { received = args; return step(...args); };
      replica.step({inputs: [516, 104], appliedInputs: [516, 104], native: [1, 2, 3, 0]});
      game._th03_classic_destroy();
      return {expected, actual, received};
    });
    assert.deepEqual(outcome.expected[0][0], [36, 40, 36, 2]);
    assert.deepEqual(outcome.actual, outcome.expected);
    assert.deepEqual(outcome.received, [1, 2, 3, 0]);
  } finally {
    await browser.close();
  }
});
