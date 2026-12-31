import {wasmFixture, programFunctions} from '../runtime/sdl-program-fixture.mjs';
import {roomHudFiles} from '../../common/tools/web-room-hud.mjs';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {dirname, join, resolve} from 'node:path';
import test, {after} from 'node:test';
import {
  packageEagler, resolvePackagePlan, sha256,
} from '../../ports/th08-mp/portable/package-eagler.mjs';
import {TH08_PRESENTATION_LAB_EXPORTS} from './presentation-lab/native-abi.mjs';

for (const key of ['EAGLER_RUNTIME_OUTPUT', 'TH08_OUTPUT', 'TH08_MP_BUILD_ROOT']) {
  const previous = process.env[key];
  delete process.env[key];
  if (previous !== undefined) after(() => { process.env[key] = previous; });
}

function makeFixture() {
  const root = mkdtempSync(join(tmpdir(), 'th08-package-eagler-'));
  const fonts = join(root, 'private-fonts');
  function write(path, bytes) {
    const absolute = resolve(root, path);
    mkdirSync(dirname(absolute), {recursive: true});
    writeFileSync(absolute, bytes);
    return absolute;
  }
  const source = Buffer.from('packager source identity');
  const labSource = 'web/cpp/game/AnmRenderer.cpp';
  const ordinary = resolve(import.meta.dirname, '../../ports/th08');
  write('web/cpp/game/AnmRenderer.cpp', 'TH08 game marker');
  write('web/cpp/game/source.cpp', source);
  write('web/sdl-runtime/th08.html', '<!doctype html><head></head><body></body>');
  write('web/sdl-runtime/shell.mjs', 'const createRoomHud=/*TH08_ROOM_HUD*/null;');
  for(const source of roomHudFiles(resolve(root,'third_party/eagler-common')).values())
    write(source, '// HUD dependency');
  write('third_party/eagler-common/browser/runtime-inbox.mjs',
    readFileSync(new URL('../../common/browser/runtime-inbox.mjs', import.meta.url)));
  write('third_party/eagler-common/browser/webgl-presentation.mjs',
    readFileSync(new URL('../../common/browser/webgl-presentation.mjs', import.meta.url)));
  write('third_party/eagler-common/browser/save-sync.mjs',
    readFileSync(new URL('../../common/browser/save-sync.mjs', import.meta.url)));
  write('web/sdl-runtime/startup-branding.mjs', 'export const branding = true;');
  write('web/sdl-runtime/eagler-host.mjs', 'export const host = true;');
  write('web/sdl-runtime/directory-keyboard.mjs', 'export const keyboard = true;');
  write('third_party/eagler-common/browser/adonis-calibration.mjs', 'export const calibration = true;');
  write('web/sdl-runtime/multiplayer-host.mjs', 'export const multiplayer = true;');
  write('web/sdl-runtime/save-storage.mjs', 'export const storage = true;');
  write('web/sdl-runtime/practice.mjs', 'export const practice = true;');
  write('web/sdl-runtime/practice-config.mjs', 'export const practiceConfig = true;');
  write('web/sdl-runtime/practice-sections.mjs', 'export const practiceSections = true;');
  write('portable/browser/motion-replay.mjs', 'export const replay = true;');
  write('private-fonts/blend.bin', Buffer.from([1, 2, 3]));
  write('private-fonts/cp932.bin', Buffer.from([4, 5]));

  for (const {variant, profile, diagnostic, exports} of [
    {variant: 'normal', profile: 'sdl3', diagnostic: false, exports: []},
    {variant: 'multiplayer', profile: 'multiplayer', diagnostic: false, exports: []},
    {variant: 'normal', profile: 'presentation-lab', diagnostic: true, exports: TH08_PRESENTATION_LAB_EXPORTS},
  ]) {
    const buildRoot = resolve(root, 'web/artifacts', profile);
    const compiled = [...new Set([...programFunctions('th08', variant), 'practice_enable', ...exports])];
    const wasm = wasmFixture(compiled);
    const loader = Buffer.from('loader:' + profile);
    write(resolve(buildRoot, 'th08.wasm'), wasm);
    write(resolve(buildRoot, 'th08.mjs'), loader);
    write(resolve(buildRoot, 'browser-services.js'), '');
    write(resolve(buildRoot, 'build.json'), JSON.stringify({
      game: 'th08',
      builtAt: '2026-10-10T00:00:00.000Z',
      kind: 'cpp-sdl3',
      profile,
      variant,
      diagnostic,
      version: '3.4.1-sdl3',
      features: {thprac: true, languages: true, focusHitbox: false},
      architecture: {loop: 'test'},
      sourceFiles: diagnostic
        ? {[labSource]: sha256(readFileSync(resolve(ordinary, labSource)))}
        : {'web/cpp/game/source.cpp': sha256(source)},
      exports: compiled.map(name => ({name, kind: 'function'})),
      sha256: sha256(wasm),
      loaderSha256: sha256(loader),
    }));
  }

  return {root, fonts, commonRoot:resolve(root,'third_party/eagler-common'), dispose: () => rmSync(root, {recursive: true, force: true})};
}

test('package plans isolate ordinary, multiplayer and presentation-lab outputs', () => {
  const {root, dispose} = makeFixture();
  try {
    const normal = resolvePackagePlan(root, []);
    const multiplayer = resolvePackagePlan(root, ['--multiplayer']);
    assert.throws(() => resolvePackagePlan(root, ['--presentation-lab']), /Use ports\/th08/);
    assert.equal(normal.buildRoot, resolve(root, 'web/artifacts/sdl3'));
    assert.equal(normal.out, resolve(root, 'build-eagler'));
    assert.equal(multiplayer.buildRoot, resolve(root, 'web/artifacts/multiplayer'));
    assert.equal(multiplayer.out, resolve(root, 'build-eagler-multiplayer'));
    assert.equal(multiplayer.variant, 'multiplayer');
    assert.notEqual(normal.out, multiplayer.out);
    assert.throws(() => resolvePackagePlan(root, ['--multiplayer', '--presentation-lab']), /separate build variants/);
  } finally {
    dispose();
  }
});

test('ordinary, multiplayer and diagnostic packages retain their manifests and file hashes', () => {
  const {root, fonts, commonRoot, dispose} = makeFixture();
  try {
    const normal = packageEagler({root, fonts, commonRoot, args: []});
    const multiplayer = packageEagler({root, fonts, commonRoot, args: ['--multiplayer']});
    const lab = JSON.parse(execFileSync(process.execPath, ['portable/package-eagler.mjs', '--presentation-lab'], {
      cwd: resolve(import.meta.dirname, '../../ports/th08'), encoding: 'utf8',
      env: {...process.env, EAGLER_FONT_ROOT: fonts,
        TH08_OUTPUT: resolve(root, 'web/artifacts/presentation-lab'),
        EAGLER_RUNTIME_OUTPUT: resolve(root, 'artifacts/presentation-lab/runtime')},
    }));
    assert.equal(normal.out, resolve(root, 'build-eagler'));
    assert.equal(multiplayer.out, resolve(root, 'build-eagler-multiplayer'));
    assert.equal(lab.out, resolve(root, 'artifacts/presentation-lab/runtime'));
    assert.notEqual(normal.out, multiplayer.out);

    const normalManifest = JSON.parse(readFileSync(resolve(normal.out, 'manifest.json'), 'utf8'));
    const multiplayerManifestBytes = readFileSync(resolve(multiplayer.out, 'manifest.json'));
    const multiplayerManifest = JSON.parse(multiplayerManifestBytes.toString('utf8'));
    assert.equal(normalManifest.profile, 'production');
    assert.equal(normalManifest.features.multiplayer, undefined);
    assert.equal(normalManifest.variant, undefined);
    assert.equal(multiplayerManifest.game, 'th08');
    assert.equal(multiplayerManifest.profile, 'multiplayer');
    assert.equal(multiplayerManifest.product, 'th08mp');
    assert.equal(multiplayerManifest.variant, 'multiplayer');
    assert.equal(multiplayerManifest.features.multiplayer, true);
    assert.equal(multiplayerManifest.execution.sha256,
      JSON.parse(readFileSync(resolve(root, 'web/artifacts/multiplayer/build.json'), 'utf8')).sha256);

    for (const directory of [normal.out, multiplayer.out, lab.out]) {
      const manifestBytes = readFileSync(resolve(directory, 'manifest.json'));
      const runtimeFiles = JSON.parse(readFileSync(resolve(directory, 'runtime-files.json'), 'utf8'));
      const isMultiplayer=directory===multiplayer.out;
      assert.deepEqual(readFileSync(resolve(directory, 'runtime-inbox.mjs')),
        readFileSync(resolve(commonRoot, 'browser/runtime-inbox.mjs')));
      assert.deepEqual(readFileSync(resolve(directory, 'webgl-presentation.mjs')),
        readFileSync(resolve(commonRoot, 'browser/webgl-presentation.mjs')));
      assert.deepEqual(readFileSync(resolve(directory,'save-sync.mjs')),
        readFileSync(resolve(commonRoot,'browser/save-sync.mjs')));
      const shell=readFileSync(resolve(directory,'shell.mjs'),'utf8');
      assert.equal(shell.includes('./room-hud-bridge.mjs'),isMultiplayer);
      for(const name of roomHudFiles(root).keys())assert.equal(name in runtimeFiles.files,isMultiplayer,name);
      assert.deepEqual(runtimeFiles.files['manifest.json'], {
        bytes: manifestBytes.length,
        sha256: sha256(manifestBytes),
      });
      for (const [name, identity] of Object.entries(runtimeFiles.files)) {
        const bytes = readFileSync(resolve(directory, name));
        assert.equal(bytes.length, identity.bytes, name);
        assert.equal(sha256(bytes), identity.sha256, name);
      }
    }
    assert(existsSync(resolve(normal.out, 'save-storage.mjs')));
    assert(existsSync(resolve(multiplayer.out, 'save-storage.mjs')));
    for (const name of ['practice.mjs', 'practice-config.mjs', 'practice-sections.mjs']) {
      assert(existsSync(resolve(multiplayer.out, name)), name);
    }
    const labManifest = JSON.parse(readFileSync(resolve(lab.out, 'manifest.json'), 'utf8'));
    assert.equal(labManifest.profile, 'presentation-lab');
    assert.equal(labManifest.features.multiplayer, undefined);
    assert.equal(labManifest.product, undefined);
  } finally {
    dispose();
  }
});

test('packaging rejects build-variant, export-inventory and binary-hash mismatches before output', () => {
  const {root, fonts, commonRoot, dispose} = makeFixture();
  try {
    const buildPath = resolve(root, 'web/artifacts/multiplayer/build.json');
    const sourcePath = resolve(root, 'web/cpp/game/source.cpp');
    const build = JSON.parse(readFileSync(buildPath, 'utf8'));
    writeFileSync(buildPath, JSON.stringify({...build, variant: 'normal'}));
    assert.throws(() => packageEagler({root, fonts, commonRoot, args: ['--multiplayer']}), /profile or variant/);
    assert.equal(existsSync(resolve(root, 'build-eagler-multiplayer')), false);

    writeFileSync(buildPath, JSON.stringify(build));
    writeFileSync(buildPath, JSON.stringify({...build, exports: [{name: 'unexpected'}]}));
    assert.throws(() => packageEagler({root, fonts, commonRoot, args: ['--multiplayer']}), /export inventory/);
    assert.equal(existsSync(resolve(root, 'build-eagler-multiplayer')), false);

    writeFileSync(buildPath, JSON.stringify(build));
    writeFileSync(sourcePath, 'changed source');
    assert.throws(() => packageEagler({root, fonts, commonRoot, args: ['--multiplayer']}), /Rebuild modified source/);
    assert.equal(existsSync(resolve(root, 'build-eagler-multiplayer')), false);
    writeFileSync(sourcePath, 'packager source identity');

    writeFileSync(buildPath, JSON.stringify({...build, sha256: '0'.repeat(64)}));
    assert.throws(() => packageEagler({root, fonts, commonRoot, args: ['--multiplayer']}), /Build identity mismatch/);
    assert.equal(existsSync(resolve(root, 'build-eagler-multiplayer')), false);
  } finally {
    dispose();
  }
});

test('repackaging retires only the recorded, unchanged TH08 font', t => {
  const {root, fonts, commonRoot, dispose} = makeFixture();
  t.after(dispose);
  for (const args of [[], ['--multiplayer']]) {
    const pack = () => packageEagler({root, fonts, commonRoot, args});
    const {out} = pack();
    const inventory = resolve(out, 'runtime-files.json');
    const before = JSON.parse(readFileSync(inventory, 'utf8'));
    const name = 'fonts/msgothic.ttc';
    const file = resolve(out, name);
    const original = Buffer.from('previous private font');
    writeFileSync(file, original);
    assert.throws(pack, /Unexpected file in output/);
    assert.deepEqual(readFileSync(file), original);

    before.files[name] = {bytes: original.length, sha256: sha256(original)};
    writeFileSync(inventory, JSON.stringify(before));
    writeFileSync(file, 'different local font');
    assert.throws(pack, /Modified previous program/);
    assert.equal(readFileSync(file, 'utf8'), 'different local font');
    assert.deepEqual(JSON.parse(readFileSync(inventory, 'utf8')), before);

    writeFileSync(file, original);
    pack();
    assert.equal(existsSync(file), false);
    assert(!Object.hasOwn(JSON.parse(readFileSync(inventory, 'utf8')).files, name));
  }
});
