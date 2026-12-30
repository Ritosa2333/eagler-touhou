import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { selectedPaths } from './workspace.mjs';

const portPaths = paths => paths.filter(path => /^ports\/[^/]+$/.test(path));
const covers = (paths, file) => paths.some(directory => file.startsWith(directory + '/'));

test('one game includes its shared test inputs without selecting unrelated games', () => {
  const frontend = selectedPaths('frontend');
  assert.deepEqual(portPaths(frontend), []);
  assert.equal(covers(frontend, 'ports/th09/web/sdl-runtime/managed.mjs'), false);
  for (const file of ['common/browser/competition-replay-upload.mjs', 'native/assets/touch_layout_catalog.json',
    'services/relay/src/netplay-relay.mjs', 'services/relay/package.json', 'services/relay/package-lock.json',
    'tests/storage/th128/native-score/score-fixture.mjs', 'tests/runtime/sdl-program-fixture.mjs',
    'common/formats/th09-replay.mjs', 'ports/th128/site/runtime/title-records.mjs',
    'ports/th143/web/launcher-statistics.mjs', 'docs/TOUHOU_PROGRESS.md', 'docs/play/faq.md',
    'docs/dev/self-host/EXTERNAL_RESOURCE_MODE.md']) {
    assert.ok(covers(frontend, file), file);
  }
  for (const game of ['th06', 'th08', 'th128']) {
    const paths = selectedPaths(game, 'both');
    for (const directory of frontend) assert.ok(covers(paths, directory + '/'), game + ': ' + directory);
    assert.ok(covers(paths, 'tests/runtime/game-window.mjs'), game);
    assert.ok(!paths.includes('ports'));
  }
});

test('TH06 and TH07 use one source directory for normal and multiplayer builds', () => {
  for (const game of ['th06', 'th07']) {
    const expected = [`ports/${game}`];
    assert.deepEqual(portPaths(selectedPaths(game, 'normal')), expected);
    assert.deepEqual(portPaths(selectedPaths(game, 'multiplayer')), expected);
    assert.deepEqual(portPaths(selectedPaths(game, 'both')), expected);
    assert.equal(existsSync(resolve(import.meta.dirname, '..', expected[0])), true);
  }
});

test('TH09 maps both product modes to its shared source directory', () => {
  const expected = ['ports/th09'];
  assert.ok(selectedPaths('th09', 'multiplayer').includes('archive/th09-multiplayer-20261018'));
  assert.deepEqual(portPaths(selectedPaths('th09', 'normal')), expected);
  assert.deepEqual(portPaths(selectedPaths('th09', 'multiplayer')), expected);
  assert.deepEqual(portPaths(selectedPaths('th09', 'both')), expected);
  assert.equal(existsSync(resolve(import.meta.dirname, '..', expected[0])), true);
  assert.equal(expected.includes('ports/th09-mp'), false);
});

test('TH10 multiplayer selects its separate source directory', () => {
  assert.deepEqual(portPaths(selectedPaths('th10', 'normal')), ['ports/th10']);
  const multiplayerSources = portPaths(selectedPaths('th10', 'multiplayer'));
  assert.deepEqual(multiplayerSources, ['ports/th10-mp']);
  assert.equal(existsSync(resolve(import.meta.dirname, '..', multiplayerSources[0])), true);
});

test('unknown build variants are rejected', () => {
  assert.throws(() => selectedPaths('th10', 'preview'), /没有 preview 构建/);
});

test('TH075 multiplayer can prepare resources without adding multiplayer files to normal builds', () => {
  assert.deepEqual(portPaths(selectedPaths('th075', 'normal')), ['ports/th075']);
  for (const mode of ['multiplayer', 'both']) {
    const paths = selectedPaths('th075', mode);
    assert.ok(covers(paths, 'ports/th075-mp/portable/prepare-split-content.mjs'));
    assert.ok(covers(paths, 'ports/th075/portable/prepare-resources.mjs'));
  }
});

test('multiplayer checkouts include the desktop and preparation sources used by their targets', () => {
  for (const game of ['th08', 'th12', 'th19']) {
    assert.deepEqual(portPaths(selectedPaths(game)), [`ports/${game}`]);
    assert.deepEqual(new Set(portPaths(selectedPaths(game, 'multiplayer'))), new Set([`ports/${game}`, `ports/${game}-mp`]));
  }
});

test('TH128 multiplayer packages the normal Runtime without adding MP to a normal checkout', () => {
  assert.deepEqual(portPaths(selectedPaths('th128', 'normal')), ['ports/th128']);
  assert.deepEqual(new Set(portPaths(selectedPaths('th128', 'multiplayer'))), new Set(['ports/th128', 'ports/th128-mp']));
});

test('native hosts include shared preparation and reference inputs in multiplayer checkouts', () => {
  for (const [game, inputs] of Object.entries({
    th08: ['desktop/Main.cpp'],
    th12: ['portable/prepared/Host.cmake', 'portable/prepared/Content.cpp'],
    th13: ['desktop/PreparedContent.cmake', 'web/sdl-runtime/runtime-assets.mjs'],
    th14: ['desktop/Launch.cpp', 'desktop/Launch.hpp'],
  })) {
    assert.ok(!selectedPaths(game, 'normal').includes('ports/' + game + '-mp'));
    for (const variant of ['multiplayer', 'both']) {
      const paths = selectedPaths(game, variant);
      for (const input of inputs) {
        const file = 'ports/' + game + '/' + input;
        assert.ok(covers(paths, file), file);
        assert.ok(existsSync(resolve(import.meta.dirname, '..', file)), file);
      }
    }
  }
});

test('TH14 native tests need one runtime tree and the shared desktop entry', () => {
  for (const variant of ['normal', 'multiplayer']) {
    const paths = selectedPaths('th14', variant);
    assert.deepEqual(portPaths(paths), [variant === 'normal' ? 'ports/th14' : 'ports/th14-mp']);
    const other = variant === 'normal' ? 'th14-mp' : 'th14';
    assert.ok(!paths.some(path => path.startsWith('ports/' + other + '/runtimes')));
    const fixtures = ['th14/native.cmake', 'runtime/th14/desktop-launch-test.cpp',
      'gameplay/th14/script-reference-test.cpp', 'audio/th14/music-prepare-test.cpp'];
    if (variant === 'multiplayer') fixtures.push('netplay/th14/launcher-room-test.cpp', 'netplay/th14/room-frames.cpp');
    for (const file of fixtures) {
      assert.ok(covers(paths, 'tests/' + file), file);
      assert.ok(existsSync(resolve(import.meta.dirname, '../tests', file)), file);
    }
  }
});
