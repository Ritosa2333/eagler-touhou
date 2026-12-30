import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import test from 'node:test';
import {sourcePlan, sourceRuns} from './source-suite.mjs';

test('source discovery keeps standalone inputs and separates original files and installed programs', () => {
  const source = [
    'th09/server/replay-player.test.mjs', 'th09/web/server/relay.test.mjs',
    'th09/web/multiplayer/smoothness-window.test.mjs',
    'th11/web/browser/touch-ownership.test.mjs', 'th15/web/sdl/missing-music.test.mjs',
    'th16/harness/rng.test.mjs', 'th16/harness/new-case.test.mjs', 'th17/web/sdl/gpu-timing.test.mjs',
    'th11/frame-driver.test.mjs', 'th14/web/cpp/fresh.test.mjs',
    'th12/browser/game-profile.test.mjs', 'th12/logic/bullet-pool.test.mjs',
    'th12/logic/stage-flow.test.mjs', 'th12/mp/multiplayer-timing.test.mjs',
    'th12/room.test.mjs', 'th13/multiplayer.test.mjs', 'replay/th15/original-progress.test.mjs',
    'netplay/th11/rollback/enemy-rollback-test.mjs', 'netplay/th11/replay/replay-capacity-test.mjs',
    'gameplay/th128/logic.test.mjs', 'gameplay/th128/enemy/spell-flags-prefix-equivalence.test.mjs',
    'gameplay/th128/stage/terminal-carry.test.mjs', 'gameplay/th128/terminal-carry-frontend.test.mjs',
    'render/th128/draw-pipeline.test.mjs', 'render/th128/player-shot-group-order.test.mjs',
    'netplay/th128/session/frame-driver.test.mjs', 'practice/th128/launch.test.mjs',
  ];
  const original = ['th09/web/oracle/archive.test.mjs', 'th09/web/cpp/attack-queue.test.mjs',
    'th11/web/cpp/frame-statistics.test.mjs', 'th15/web/test-suite.mjs', 'th16/harness/anm-draw.test.mjs',
    'netplay/th11/audio/audio-output.test.mjs', 'netplay/th11/rollback/native-test.mjs',
    'netplay/th11/rollback/world-rollback-test.mjs', 'th12/browser/always-hitbox.test.mjs',
    'th12/logic/native-crt-host.test.mjs', 'th12/logic/anm-logic.test.mjs',
    'th15/web/native/application-restart.test.mjs', 'replay/th15/external-world-replay.test.mjs',
    'replay/th15/world-bootstrap.test.mjs', 'gameplay/th128/bullets/bullet-manager.test.mjs',
    'render/th128/draw-research.test.mjs', 'resources/th128/menu-ui-assets.test.mjs',
    'runtime/th128/runtime.test.mjs'];
  const packaged = ['th09/web/server/managed-storage.test.mjs', 'th09/web/server/release.test.mjs',
    'th12/logic/ecl-behavior.test.mjs', 'th12/logic/laser.test.mjs',
    'th12/logic/replay-startup.test.mjs', 'th12/logic/ecl-camera-pulse.test.mjs',
    'th15/web/sdl/audio-browser.test.mjs', 'th17/web/adapter-browser.test.mjs',
    'th17/web/sdl/application-upload-equivalence.test.mjs', 'th13/browser/replay-fixture.test.mjs',
    'netplay/th15/web/module-test.mjs', 'runtime/th128/runtime-publication.test.mjs'];
  assert.deepEqual(sourcePlan([...source, ...original, ...packaged]), {source, original, packaged});
});

test('TH12 checks the top level once, shared fixtures in both checkouts and MP fixtures in multiplayer', () => {
  const root = 'th12/sdl.test.mjs', mp = 'th12/mp/multiplayer-timing.test.mjs';
  const shared = ['th12/browser/title-scenes.test.mjs', 'th12/logic/bullet-pool.test.mjs'];
  const inputs = files => files.map(file => 'tests/' + file);
  const runs = files => sourceRuns(files).map(({target, files}) => [target?.directory, files]);
  assert.deepEqual(runs([root, ...shared, mp]), [
    [undefined, inputs([root])],
    ['ports/th12', inputs(shared)],
    ['ports/th12-mp', inputs([...shared, mp])],
  ]);
  assert.deepEqual(runs([mp]), [['ports/th12-mp', inputs([mp])]]);
});

test('committed cases in mixed files run without opening the original comparisons', () => {
  const th12 = 'th12/browser/stage-loader.test.mjs', th128 = 'render/th128/enemy-visuals.test.mjs';
  const {source, original} = sourcePlan([th12, 'th12/browser/always-hitbox.test.mjs', th128]);
  const runs = sourceRuns(source, original);
  assert.deepEqual(runs.map(({files, target}) => [files, target?.directory]), [
    [['tests/' + th128], undefined],
    [['tests/' + th12], 'ports/th12'],
    [['tests/' + th12], 'ports/th12-mp'],
  ]);
  assert.ok(runs[0].names.includes('enemy ANM RNG callback throws'));
  assert.ok(runs[1].names.includes('failed fetching leaves the active game'));
  assert.deepEqual(runs[2].names, runs[1].names);
});

test('a named Web comparison fails when its only scenario requires an unavailable input', () => {
  const entry = resolve(import.meta.dirname, 'web-suite.mjs');
  const env = {...process.env, TH11_CAMPAIGN_SOAK: ''};
  delete env.NODE_TEST_CONTEXT;
  const run = (...args) => spawnSync(process.execPath, [entry, 'th11', ...args], {
    env, encoding: 'utf8', windowsHide: true,
  });
  const selected = run('browser', 'touch-ownership');
  assert.equal(selected.status, 0, selected.stdout + selected.stderr);
  const skipped = run('cpp', 'campaign-soak');
  assert.equal(skipped.status, 1);
  assert.match(skipped.stderr, /No passing test for .*campaign-soak\.test\.mjs/);
  const missing = run('cpp', 'nonexistent-comparison');
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /Unknown cpp test/);
});

test('a role suite requires the selected replay or a matching installed pair', () => {
  const entry = resolve(import.meta.dirname, 'web-suite.mjs');
  const missing = resolve(import.meta.dirname, 'missing-th15-runtime');
  const env = {...process.env, TH15_TEST_RUNTIME: missing, TH15_WORLD_REPLAY: ''};
  delete env.NODE_TEST_CONTEXT;
  const run = (...args) => spawnSync(process.execPath, [entry, ...args], {
    env, encoding: 'utf8', windowsHide: true,
  });
  const selected = run('th15', 'replay', 'original-progress');
  assert.equal(selected.status, 0, selected.stdout + selected.stderr);
  const replay = run('th15', 'replay', 'external-world-replay');
  assert.equal(replay.status, 1);
  assert.match(replay.stdout + replay.stderr, /TH15_WORLD_REPLAY is required/);
  const module = run('th15-mp', 'netplay', 'module');
  assert.equal(module.status, 1);
  assert.match(module.stdout + module.stderr, /missing-th15-runtime.*multiplayer\.mjs/);
  const invalid = run('th15-mp', 'netplay', 'nonexistent-module');
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /Unknown netplay test/);
});
