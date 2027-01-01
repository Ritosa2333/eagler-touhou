import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import test from 'node:test';

for (const multiplayer of [false, true]) {
  const game = multiplayer ? 'th05-mp' : 'th05';
  const cwd = resolve(import.meta.dirname, '../../ports', game);
  const inputs = (diagnostic, option = '--print-inputs') => {
    const env = {...process.env, TH05_BROWSER_TESTS: diagnostic ? '1' : '0', EMSDK: 'unused'};
    delete env.EAGLER_COMMON_ROOT;
    delete env.TH05_OUTPUT;
    return JSON.parse(execFileSync(process.execPath, ['scripts/build-eagler.mjs', option], {cwd, env}));
  };

  test(game + ' reports the files read by the browser build without including local or diagnostic inputs', () => {
    const report = inputs(false);
    const files = Object.keys(report.inputs);
    assert.equal(report.directory, game);
    for (const name of [
      'portable/locales.json', 'portable/LocalizationTable.inc', 'portable/Platform.hpp', 'scripts/build-eagler.mjs',
      'scripts/generate-locales.py', 'scripts/generate-audio-layout.mjs', '../../launcher/lib/th05-audio-layout.mjs',
      'resources/audio/original.json', 'web/shell.mjs', '../../common/browser/directory-keyboard.mjs',
      ...(multiplayer ? [] : ['web/ordinary-frame.mjs', '../../common/browser/ordinary-frame.mjs']),
      '../../common/browser/browser-gamepad-input.hpp', '../../common/include/eagler/input/BrowserGamepad.hpp',
      '../../tools/build/object-compiler.mjs',
    ]) {
      const bytes = readFileSync(resolve(cwd, name));
      assert.deepEqual(report.inputs[name], {bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex')}, name);
    }
    assert.ok(!files.some(name => /^(?:artifacts|tests)\//.test(name)));
    assert.ok(!report.inputs['scripts/prepare-content.mjs']);
    assert.ok(!report.translationUnits.includes('Game/Game.cpp'));
    assert.ok(report.compilerFlags.includes('-fexceptions'));
    assert.ok(report.compilerFlags.includes('-include'));
    assert.equal(files.some(path => path.includes('/netplay/')), multiplayer);
    assert.equal(files.includes('../../common/browser/ordinary-frame.mjs'), !multiplayer);
    assert.equal(files.includes('../../common/include/eagler/input/FrameInput.hpp'), multiplayer);
    assert.equal(files.includes('../../common/include/eagler/netplay/FrameDriver.hpp'), multiplayer);
    assert.ok(!files.includes('../../common/include/eagler/netplay/AdonisConnection.hpp'));
    assert.equal(report.translationUnits.includes('../../common/core/netplay/NetplayCore.cpp'), multiplayer);
    assert.equal(files.includes('resources/player-art/source.json'), multiplayer);
    assert.equal(files.includes('scripts/generate-player-art.py'), multiplayer);
    assert.deepEqual(inputs(true), report, 'the environment cannot enable a probe in a release entry');
    const diagnostic = JSON.parse(execFileSync(process.execPath, [
      resolve(import.meta.dirname, 'build-browser.mjs'), '--variant=' + (multiplayer ? 'multiplayer' : 'normal'), '--print-inputs',
    ], {cwd}));
    assert.deepEqual(diagnostic.translationUnits.filter(path => !report.translationUnits.includes(path)),
      ['../../tests/th05/BrowserNativeTests.cpp']);
    assert.ok(diagnostic.inputs['../../tests/th05/build-browser.mjs']);
    assert.deepEqual(diagnostic.compilerFlags, report.compilerFlags);
    const legacy = inputs(false, '--print-inputs-json');
    assert.deepEqual(legacy.sources.sort(), report.translationUnits);
    assert.deepEqual(legacy.flags, report.compilerFlags);
  });
}
