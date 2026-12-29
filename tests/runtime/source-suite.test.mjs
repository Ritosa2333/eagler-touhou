import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import test from 'node:test';
import {sourcePlan} from './source-suite.mjs';

test('source discovery keeps standalone inputs and separates original files and installed programs', () => {
  const source = [
    'th09/server/replay-player.test.mjs', 'th09/web/server/relay.test.mjs',
    'th09/web/multiplayer/smoothness-window.test.mjs',
    'th11/web/browser/touch-ownership.test.mjs', 'th15/web/sdl/missing-music.test.mjs',
    'th16/rng.test.mjs', 'th16/new-case.test.mjs', 'th17/web/sdl/gpu-timing.test.mjs',
    'th11/frame-driver.test.mjs', 'th14/web/cpp/fresh.test.mjs',
  ];
  const original = ['th09/web/oracle/archive.test.mjs', 'th09/web/cpp/attack-queue.test.mjs',
    'th11/web/cpp/frame-statistics.test.mjs', 'th15/web/test-suite.mjs', 'th16/anm-draw.test.mjs'];
  const packaged = ['th09/web/server/managed-storage.test.mjs', 'th09/web/server/release.test.mjs',
    'th15/web/sdl/audio-browser.test.mjs', 'th17/web/adapter-browser.test.mjs',
    'th17/web/sdl/application-upload-equivalence.test.mjs'];
  assert.deepEqual(sourcePlan([...source, ...original, ...packaged]), {source, original, packaged});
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
