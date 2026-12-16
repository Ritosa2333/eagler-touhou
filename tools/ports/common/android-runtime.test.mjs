import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const catalog = JSON.parse(readFileSync(join(root,'common/android/assets/android-runtimes.json')));
const desktop = JSON.parse(readFileSync(join(root,'common/contracts/desktop-runtimes.json')));

test('native launcher profiles match the installed runtime declarations', () => {
  const games = JSON.parse(readFileSync(join(root,'native/assets/game_catalog.json')));
  const expected = new Map();
  for (const [key, {game, room, launch, target}] of Object.entries(catalog.runtimes)) {
    assert.equal(launch.desktopTouch, undefined);
    assert.ok(['none','optional','required'].includes(room));
    const profile = {
      product: room === 'none' ? game : game + 'mp', target,
      flags: Object.keys(launch).filter(key => launch[key] === true),
      ...(desktop.sharedFlags[key]?.length && {desktopFlags: desktop.sharedFlags[key]}),
      ...(launch.replay && {replayTiming:launch.replay.timing}),
    };
    const profiles = expected.get(game) ?? {};
    for (const mode of ['single','multiplayer']) {
      if (mode === 'single' ? room === 'required' : room === 'none') continue;
      assert.ok(!profiles[mode], 'ambiguous runtime for ' + game + '/' + mode);
      profiles[mode] = profile;
    }
    expected.set(game, profiles);
  }
  for (const {id, settings} of games) {
    const profiles = Object.entries(settings.nativeLaunch ?? {});
    const shared = profiles.filter(([, profile]) => !profile.desktopOnly);
    assert.deepEqual(Object.fromEntries(shared), expected.get(id) ?? {}, id);
    for (const [mode, profile] of profiles) {
      if (!profile.desktopOnly) continue;
      assert.equal(profile.desktopOnly, true);
      assert.equal(profile.product, mode === 'multiplayer' ? id + 'mp' : id);
      assert.equal(profile.target, mode === 'multiplayer' ? id + '-mp' : id);
      const definition = desktop.desktopOnly.find(runtime => runtime.target === profile.target);
      assert.ok(definition, profile.target);
      assert.deepEqual(profile.flags, Object.keys(definition.launch).filter(flag => definition.launch[flag] === true));
      assert.equal(profile.replayTiming, definition.launch.replay?.timing);
      const cmake = readFileSync(join(root, 'ports', profile.target, 'CMakeLists.txt'), 'utf8');
      assert.match(cmake, /eagler_install_native_runtime\(/);
    }
    expected.delete(id);
  }
  assert.equal(expected.size, 0);
});

test('Android selection rejects invalid sets and mismatched identities before SDK setup', t => {
  const directory = mkdtempSync(join(tmpdir(),'eagler-android-'));
  const script = join(directory,'validate.cmake');
  const identity = join(directory,'room.json');
  t.after(() => {
    for (const path of [script,identity]) {
      try { unlinkSync(path); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    rmdirSync(directory);
  });
  writeFileSync(script, [
    'cmake_minimum_required(VERSION 3.27)',
    'file(READ "common/android/assets/android-runtimes.json" catalog)',
    'include("common/android/RuntimeSelection.cmake")',
    'eagler_validate_android_runtimes(registered)',
  ].join('\n'));
  const check = (ports, ok, runtime, manifest) => {
    const args = ['-DEAGLER_ANDROID_PORT=' + ports];
    if (runtime) {
      writeFileSync(identity, JSON.stringify(manifest));
      args.push('-DEAGLER_ANDROID_' + runtime.toUpperCase() + '_ROOM_MANIFEST=' + identity);
    }
    const result = spawnSync('cmake',[...args,'-P',script],{cwd:root, encoding:'utf8'});
    if (result.error) throw result.error;
    assert.equal(result.status, ok ? 0 : 1, ports + ' ' + result.stderr);
  };
  const runtimeGeneration = 'a'.repeat(64);
  const legacy = {runtimeGeneration,build:'b'.repeat(24)};
  const words = {runtimeGeneration,buildWords:[0,1,2,4294967295]};
  check(catalog.defaultRuntime, true);
  check('th09', true);
  check('th09', true, 'th09', legacy);
  check(Object.keys(catalog.runtimes).join(';'), true, 'th10mp', words);
  for (const ports of ['', 'unknown','th10;','th09;th09','th10mp']) check(ports,false);
  check('th10',false,'th10',legacy);
  check('th10',false,'th09',legacy);
  check('th09',false,'th09',words);
  check('th09',false,'th09',{...legacy,build:['b'.repeat(24)]});
  check('th10mp',false,'th10mp',legacy);
  check('th10mp',false,'th10mp',{...words,runtimeGeneration:'wrong'});
  check('th10mp',false,'th10mp',{...words,runtimeGeneration:123});
  check('th10mp',false,'th10mp',{...words,buildWords:[1,2,3]});
  for (const last of [-1,4294967296,'1',1.5]) {
    check('th10mp',false,'th10mp',{runtimeGeneration,buildWords:[0,1,2,last]});
  }
});
