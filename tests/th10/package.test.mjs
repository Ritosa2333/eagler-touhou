import {wasmFixture, programFunctions, roomHud} from '../runtime/sdl-program-fixture.mjs';
import assert from 'node:assert/strict';
import {cpSync, mkdtempSync, readdirSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, relative, resolve, sep} from 'node:path';
import test, {after} from 'node:test';
import {TH10_PRESENTATION_LAB_EXPORTS} from '../../ports/th10-mp/portable/presentation-lab/native-abi.mjs';

const checkout = resolve(import.meta.dirname, '../..');
for (const key of ['EAGLER_RUNTIME_OUTPUT', 'TH10_OUTPUT', 'EAGLER_COMMON_ROOT']) {
  const original = process.env[key];
  delete process.env[key];
  after(() => {
    if (original === undefined) delete process.env[key];
    else process.env[key] = original;
  });
}
process.env.EAGLER_COMMON_ROOT = resolve(checkout, 'common');
const {packageEagler, resolvePackagePlan, sha256} =
  await import('../../ports/th10-mp/portable/package-eagler.mjs');
const sourceIdentity = 'packager source identity';
function makeFixture(t, {thprac = false} = {}) {
  const root = mkdtempSync(join(tmpdir(), 'th10-package-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const fonts = join(root, 'private-fonts');
  function write(path, bytes) {
    const absolute = resolve(root, path);
    mkdirSync(dirname(absolute), {recursive: true});
    writeFileSync(absolute, bytes);
  }
  const source = Buffer.from(sourceIdentity);
  write('web/cpp/game/source.cpp', source);
  for (const folder of ['web/sdl-runtime', 'portable/browser'])
    cpSync(resolve(checkout, 'ports/th10-mp', folder), resolve(root, folder), {recursive: true});
  write(join('private-fonts', 'blend.bin'), Buffer.from([1, 2, 3]));
  write(join('private-fonts', 'codepages.bin'), Buffer.from([4, 5]));

  for (const {variant, profile, diagnostic, exports} of [
    {variant: 'normal', profile: 'sdl3', diagnostic: false, exports: []},
    {variant: 'multiplayer', profile: 'multiplayer', diagnostic: false, exports: []},
    {variant: 'normal', profile: 'presentation-lab', diagnostic: true, exports: TH10_PRESENTATION_LAB_EXPORTS},
  ]) {
    const buildRoot = resolve(root, 'web/artifacts', profile);
    const compiledExports = [...new Set([...programFunctions('th10', variant), ...exports, ...(thprac ? ['practice_enable'] : [])])];
    const wasm = wasmFixture(compiledExports, variant);
    const loader = Buffer.from('loader:' + variant);
    write(resolve(buildRoot, 'th10.wasm'), wasm);
    write(resolve(buildRoot, 'th10.mjs'), loader);
    write(resolve(buildRoot, 'browser-services.js'), '');
    write(resolve(buildRoot, 'build.json'), JSON.stringify({
      game: 'th10',
      builtAt: '2026-10-10T00:00:00.000Z',
      kind: 'cpp-sdl3',
      profile,
      variant,
      diagnostic,
      version: '3.5.1-sdl3',
      features: {thprac, languages: true, focusHitbox: false},
      architecture: {loop: 'test'},
      sourceFiles: {'web/cpp/game/source.cpp': sha256(source)},
      exports: compiledExports.map(name => ({name})),
      sha256: sha256(wasm),
      loaderSha256: sha256(loader),
    }));
  }

  return {root, fonts};
}

test('package plans keep normal, multiplayer and presentation-lab outputs separate', () => {
  const root = resolve(checkout, 'ports/th10-mp');
  const normal = resolvePackagePlan(root, []);
  const multiplayer = resolvePackagePlan(root, ['--multiplayer']);
  const lab = resolvePackagePlan(root, ['--presentation-lab']);
  assert.equal(normal.buildRoot, resolve(root, 'web/artifacts/sdl3'));
  assert.equal(normal.out, resolve(root, 'build-eagler'));
  assert.equal(multiplayer.buildRoot, resolve(root, 'web/artifacts/multiplayer'));
  assert.equal(multiplayer.out, resolve(root, 'build-eagler-multiplayer'));
  assert.equal(multiplayer.variant, 'multiplayer');
  assert.notEqual(normal.out, multiplayer.out);
  assert.equal(lab.buildRoot, resolve(root, 'web/artifacts/presentation-lab'));
  assert.equal(lab.out, resolve(root, 'artifacts/presentation-lab/runtime'));
  assert.throws(() => resolvePackagePlan(root, ['--multiplayer', '--presentation-lab']), /separate build variants/);
  assert.throws(() => resolvePackagePlan(root, ['--multiplayer', '--multiplayer-fixtures']), /cannot be packaged/);
});

test('th10-mp keeps its three package profiles and file identities separate', t => {
  const {root, fonts} = makeFixture(t);
  const normal = packageEagler({root, fonts, args: []});
  const multiplayer = packageEagler({root, fonts, args: ['--multiplayer']});
  const lab = packageEagler({root, fonts, args: ['--presentation-lab']});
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
  assert.equal(multiplayerManifest.game, 'th10');
  assert.equal(multiplayerManifest.profile, 'multiplayer');
  assert.equal(multiplayerManifest.product, 'th10mp');
  assert.equal(multiplayerManifest.variant, 'multiplayer');
  assert.equal(multiplayerManifest.features.multiplayer, true);
  assert.equal(multiplayerManifest.execution.sha256,
    JSON.parse(readFileSync(resolve(root, 'web/artifacts/multiplayer/build.json'), 'utf8')).sha256);

  for (const [directory, manifestBytes] of [
    [normal.out, readFileSync(resolve(normal.out, 'manifest.json'))],
    [multiplayer.out, multiplayerManifestBytes],
  ]) {
    const runtimeFiles = JSON.parse(readFileSync(resolve(directory, 'runtime-files.json'), 'utf8'));
    assert.deepEqual(runtimeFiles.files['manifest.json'], {
      bytes: manifestBytes.length,
      sha256: sha256(manifestBytes),
    });
    const outputs = readdirSync(directory, {recursive: true, withFileTypes: true})
      .filter(entry => entry.isFile() && entry.name !== 'runtime-files.json')
      .map(entry => relative(directory, join(entry.parentPath, entry.name)).split(sep).join('/'));
    assert.deepEqual(Object.keys(runtimeFiles.files).sort(), outputs.sort());
    for (const [name, identity] of Object.entries(runtimeFiles.files)) {
      const bytes = readFileSync(resolve(directory, name));
      assert.equal(bytes.length, identity.bytes, name);
      assert.equal(sha256(bytes), identity.sha256, name);
    }
  }
  assert(!existsSync(resolve(normal.out, 'room-hud-bridge.mjs')));
  assert(existsSync(resolve(multiplayer.out, 'room-hud-bridge.mjs')));
  assert(existsSync(resolve(normal.out, 'save-storage.mjs')));
  assert(existsSync(resolve(multiplayer.out, 'save-storage.mjs')));
  for (const output of [normal.out, multiplayer.out, lab.out]) {
    assert(existsSync(resolve(output, 'practice-loader.mjs')));
    for (const optional of ['practice.mjs', 'practice-config.mjs', 'practice-sections.mjs'])
      assert.equal(existsSync(resolve(output, optional)), output === multiplayer.out, optional);
  }
  assert.equal(multiplayerManifest.features.thprac, false);
  const labManifest = JSON.parse(readFileSync(resolve(lab.out, 'manifest.json'), 'utf8'));
  assert.equal(labManifest.profile, 'presentation-lab');
  assert.equal(labManifest.features.multiplayer, undefined);
  assert.equal(labManifest.product, undefined);
});

test('THPrac-enabled packages contain every lazily loaded practice module', t => {
  const {root, fonts} = makeFixture(t, {thprac: true});
  for (const args of [[], ['--multiplayer'], ['--presentation-lab']]) {
    const {out} = packageEagler({root, fonts, args});
    const manifest = JSON.parse(readFileSync(resolve(out, 'manifest.json'), 'utf8'));
    const inventory = JSON.parse(readFileSync(resolve(out, 'runtime-files.json'), 'utf8'));
    assert.equal(manifest.features.thprac, true);
    for (const name of ['practice-loader.mjs', 'practice.mjs', 'practice-config.mjs', 'practice-sections.mjs']) {
      assert.equal(sha256(readFileSync(resolve(out, name))), inventory.files[name].sha256, name);
    }
  }
});

test('THPrac package declarations must agree with the actual native export', t => {
  for (const thprac of [false, true]) {
    const {root, fonts} = makeFixture(t, {thprac});
    const path = resolve(root, 'web/artifacts/sdl3/build.json');
    const build = JSON.parse(readFileSync(path, 'utf8'));
    build.features.thprac = !thprac;
    writeFileSync(path, JSON.stringify(build));
    assert.throws(() => packageEagler({root, fonts, args: []}), /native capability/);
    assert.equal(existsSync(resolve(root, 'build-eagler')), false);
  }
});

test('th10-mp checks room controls and excludes test exports in the packaged binary', t => {
  const {root, fonts} = makeFixture(t);
  const directory = resolve(root, 'web/artifacts/multiplayer');
  const path = resolve(directory, 'build.json');
  const build = JSON.parse(readFileSync(path, 'utf8'));
  for (const [names, error] of [
    ...roomHud.map(missing => [roomHud.filter(name => name !== missing), /missing the room HUD/]),
    [[...roomHud, 'mp_fixture_prepare'], /Fixture mutation export/],
  ]) {
    const binary = wasmFixture(names, 'forged-profile');
    writeFileSync(resolve(directory, 'th10.wasm'), binary);
    writeFileSync(path, JSON.stringify({...build, sha256: sha256(binary)}));
    assert.throws(() => packageEagler({root, fonts, args: ['--multiplayer']}), error);
    assert.equal(existsSync(resolve(root, 'build-eagler-multiplayer')), false);
  }
});

test('packaging rejects build-variant and artifact-hash mismatches before output', t => {
  const {root, fonts} = makeFixture(t);
  const buildPath = resolve(root, 'web/artifacts/multiplayer/build.json');
  const build = JSON.parse(readFileSync(buildPath, 'utf8'));
  writeFileSync(resolve(root, 'web/cpp/game/source.cpp'), 'changed after compilation');
  assert.throws(() => packageEagler({root, fonts, args: ['--multiplayer']}), /modified source/);
  assert.equal(existsSync(resolve(root, 'build-eagler-multiplayer')), false);
  writeFileSync(resolve(root, 'web/cpp/game/source.cpp'), sourceIdentity);

  writeFileSync(buildPath, JSON.stringify({...build, variant: 'normal'}));
  assert.throws(() => packageEagler({root, fonts, args: ['--multiplayer']}), /profile or variant/);
  assert.equal(existsSync(resolve(root, 'build-eagler-multiplayer')), false);

  writeFileSync(buildPath, JSON.stringify({...build, sha256: '0'.repeat(64)}));
  assert.throws(() => packageEagler({root, fonts, args: ['--multiplayer']}), /Build identity mismatch/);
  assert.equal(existsSync(resolve(root, 'build-eagler-multiplayer')), false);
});

test('repackaging th10 retires only the recorded, unmodified program', t => {
  const {root, fonts} = makeFixture(t);
  for (const args of [[], ['--multiplayer']]) {
    const pack = () => packageEagler({root, fonts, args});
    const {out} = pack();
    const extra = resolve(out, 'fonts/msgothic.ttc');
    writeFileSync(extra, 'untracked');
    assert.throws(pack, /Unexpected file/);
    assert.equal(readFileSync(extra, 'utf8'), 'untracked');
    rmSync(extra);
    const path = resolve(out, 'runtime-files.json');
    const previous = JSON.parse(readFileSync(path, 'utf8'));
    for (const ext of ['mjs', 'wasm']) {
      const from = 'th10.' + ext, to = 'th10-sdl.' + ext;
      renameSync(resolve(out, from), resolve(out, to));
      previous.files[to] = previous.files[from];
      delete previous.files[from];
    }
    writeFileSync(path, JSON.stringify(previous));
    const loader = resolve(out, 'th10-sdl.mjs'), original = readFileSync(loader);
    writeFileSync(loader, 'modified');
    assert.throws(pack, /Modified previous program/);
    assert.equal(readFileSync(loader, 'utf8'), 'modified');
    assert(!existsSync(resolve(out, 'th10.wasm')));
    writeFileSync(loader, original);
    rmSync(loader);
    pack();
    const current = JSON.parse(readFileSync(path, 'utf8'));
    for (const ext of ['mjs', 'wasm']) {
      const oldName = 'th10-sdl.' + ext, name = 'th10.' + ext;
      assert.deepEqual(current.files[name], previous.files[oldName]);
      assert(!Object.hasOwn(current.files, oldName));
      assert(!existsSync(resolve(out, oldName)));
    }
  }
});
