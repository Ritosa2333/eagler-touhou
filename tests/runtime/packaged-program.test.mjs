import {sdlProgramFiles} from '../../common/contracts/product-catalog.mjs';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import test from 'node:test';
import {runtimeFileNames, verifyRuntimeProgram} from '../../launcher/lib/runtime-release.mjs';
import {writeSyntheticRuntimeRelease} from '../../launcher/tests/support/runtime-release-fixture.mjs';
import {programFunctions, wasmFixture} from './sdl-program-fixture.mjs';

const packageScript = resolve(import.meta.dirname, '../../launcher/scripts/package-runtime-release.mjs');
const identity = bytes => ({bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex')});

for (const game of ['th08', 'th10']) {
  test(game + ' accepts just one complete loader and module pair', () => {
    const current = sdlProgramFiles(game);
    const choices = [current.loader, current.wasm, game + '-sdl.mjs', game + '-sdl.wasm'];
    for (let mask = 0; mask < 16; mask++) {
      const files = choices.filter((name, index) => mask & (1 << index));
      const read = () => sdlProgramFiles(game, name => files.includes(name));
      if (mask === 3 || mask === 12) {
        const {loader, wasm} = read();
        assert.deepEqual([loader, wasm], files);
      } else {
        assert.throws(read, /incomplete or mixed/, files.join(', '));
      }
    }
  });
}

for (const game of ['th075', 'th08', 'th10']) {
  test(game + ' rejects a swapped program even after both inventories are regenerated', async t => {
    const dir = mkdtempSync(resolve(tmpdir(), 'runtime-program-'));
    t.after(() => rmSync(dir, {recursive: true, force: true}));
    const seed = resolve(dir, 'seed');
    const entry = (await writeSyntheticRuntimeRelease(seed, {requiredGames: [game]})).games[game];
    const output = resolve(dir, 'accepted');
    const args = [packageScript, '--games=' + game, '--output=' + output];
    const program = sdlProgramFiles(game).wasm;
    for (const [variant, source] of [['normal', entry.runtime], ['multiplayer', entry.multiplayerRuntime]]) {
      const target = resolve(dir, variant);
      cpSync(resolve(seed, source.root), target, {recursive: true});
      writeFileSync(resolve(target, 'runtime-files.json'), JSON.stringify({
        schema: 'eagler-touhou/runtime-directory/1', game, files: source.files,
      }));
      args.push('--' + game + (variant === 'normal' ? '' : '-multiplayer') + '-build=' + target);
    }
    const pack = () => spawnSync(process.execPath, args, {encoding: 'utf8'});
    const valid = pack();
    assert.equal(valid.status, 0, valid.stderr);
    const accepted = readFileSync(resolve(output, 'runtime-release.json'));
    for (const [variant, replacement, reason] of [
      ['normal', programFunctions(game, 'multiplayer'), /Unexpected multiplayer exports/],
      ['multiplayer', programFunctions(game, 'normal'), /missing the room HUD/],
      ['multiplayer', [...programFunctions(game, 'multiplayer'), 'mp_fixture_prepare'], /Fixture mutation export/],
      ['normal', [...programFunctions(game, 'normal'), 'audit_enable'], /diagnostic export/],
      ['normal', [...programFunctions(game, 'normal'), 'practice_enable'], /THPrac/],
      ['normal', programFunctions(game === 'th08' ? 'th10' : 'th08', 'normal'), /Missing game function/],
      ['normal', ['sdl_game_open', 'graphics_allocate', 'application_save'], /Missing game function/],
    ]) {
      const target = resolve(dir, variant);
      const saved = [program, 'manifest.json', 'runtime-files.json'].map(name => [name, readFileSync(resolve(target, name))]);
      const manifest = JSON.parse(saved[1][1]);
      const inventory = JSON.parse(saved[2][1]);
      const bytes = wasmFixture(replacement);
      inventory.files[program] = identity(bytes);
      manifest.execution.sha256 = inventory.files[program].sha256;
      const metadata = Buffer.from(JSON.stringify(manifest));
      inventory.files['manifest.json'] = identity(metadata);
      writeFileSync(resolve(target, program), bytes);
      writeFileSync(resolve(target, 'manifest.json'), metadata);
      writeFileSync(resolve(target, 'runtime-files.json'), JSON.stringify(inventory));
      const rejected = pack();
      assert.notEqual(rejected.status, 0);
      assert.match(rejected.stderr, reason);
      assert.deepEqual(readFileSync(resolve(output, 'runtime-release.json')), accepted);
      for (const [name, original] of saved) writeFileSync(resolve(target, name), original);
    }
  });

  test('published ' + game + ' directories keep their own loader and module together', async t => {
    const seed = mkdtempSync(resolve(tmpdir(), game + '-previous-'));
    t.after(() => rmSync(seed, {recursive: true, force: true}));
    const entry = (await writeSyntheticRuntimeRelease(seed, {requiredGames: [game]})).games[game];
    for (const [variant, source] of [['normal', entry.runtime], ['multiplayer', entry.multiplayerRuntime]]) {
      // Each direction needs the other mode's original loader even after
      // exercising the older -sdl file names.
      const directory = resolve(seed, variant);
      cpSync(resolve(seed, source.root), directory, {recursive: true});
      const files = {...source.files};
      const names = () => runtimeFileNames(game, files, variant);
      const verify = () => verifyRuntimeProgram(directory, game, variant, files);
      const write = (name, text) => {
        const bytes = Buffer.from(text);
        writeFileSync(resolve(directory, name), bytes);
        files[name] = identity(bytes);
      };
      const shell = readFileSync(resolve(directory, 'shell.mjs'), 'utf8');
      const metadata = readFileSync(resolve(directory, 'manifest.json'), 'utf8');
      const manifest = JSON.parse(metadata);
      assert(names().includes(game + '.wasm'));
      await verify();
      write('manifest.json', JSON.stringify({...manifest, product: variant === 'normal' ? game + 'mp' : game}));
      await assert.rejects(verify, /Wrong runtime manifest/);
      write('manifest.json', JSON.stringify({...manifest, features: {...manifest.features, thprac: true}}));
      await assert.rejects(verify, /THPrac/);
      if (game === 'th10' && variant === 'multiplayer') {
        write('manifest.json', JSON.stringify({...manifest, buildIdentity: '0'.repeat(64)}));
        await assert.rejects(verify, /build identity/);
        write('manifest.json', JSON.stringify({...manifest, buildIdentity: manifest.execution.sha256.toUpperCase()}));
        await verify();
      }
      write('manifest.json', metadata);
      const loader = game + '.mjs', module = game + '.wasm';
      const original = readFileSync(resolve(directory, loader));
      writeFileSync(resolve(directory, loader), 'previous loader');
      await assert.rejects(verify, /executable identity/);
      writeFileSync(resolve(directory, loader), original);
      const other = variant === 'normal' ? entry.multiplayerRuntime : entry.runtime;
      write(loader, readFileSync(resolve(seed, other.root, loader)));
      manifest.execution.loaderSha256 = files[loader].sha256;
      write('manifest.json', JSON.stringify(manifest));
      await assert.rejects(verify, /loader bindings/);
      write(loader, original);
      write('manifest.json', metadata);
      // A valid sibling binary may be present for another adapter. The shell
      // still has to run the program attested by this manifest.
      write('adapter.wasm', wasmFixture(programFunctions(game, 'normal')));
      if (game === 'th075') {
        write('shell.mjs', shell.replace(loader, 'adapter.mjs') + '\n// import "./' + loader + '"');
        await assert.rejects(verify, /shell.*program/);
        write('shell.mjs', shell + '\nfetch("./adapter.wasm");');
        await assert.rejects(verify, /shell.*program/);
        write('shell.mjs', shell);
        write(loader, original.toString().replace(module, 'adapter.wasm') + '\n// new URL("' + module + '",import.meta.url)');
        manifest.execution.loaderSha256 = files[loader].sha256;
        write('manifest.json', JSON.stringify(manifest));
        await assert.rejects(verify, /shell.*program/);
        write(loader, original);
        write('manifest.json', metadata);
        continue;
      }
      write('shell.mjs', shell.replace(module, 'adapter.wasm') + '\n// fetch("./' + module + '")');
      await assert.rejects(verify, /shell.*program/);
      write('shell.mjs', shell);
      for (const ext of ['mjs', 'wasm']) {
        const from = game + '.' + ext, to = game + '-sdl.' + ext;
        renameSync(resolve(directory, from), resolve(directory, to));
        files[to] = files[from];
        delete files[from];
        if (ext === 'mjs') assert.throws(names, /incomplete or mixed/);
      }
      await assert.rejects(verify, /shell.*program/);
      const oldLoader = shell.replace(loader, game + '-sdl.mjs');
      write('shell.mjs', oldLoader);
      await assert.rejects(verify, /shell.*program/);
      write('shell.mjs', oldLoader.replace(module, game + '-sdl.wasm'));
      await verify();
      assert(names().includes(game + '-sdl.wasm'));
      Object.assign(files, source.files);
      assert.throws(names, /incomplete or mixed/);
    }
  });
}

test('th09 validates its shared game, room functions and 96-bit handshake before replacing a release', async t => {
  const root = mkdtempSync(resolve(tmpdir(), 'th09-shared-program-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const seed = resolve(root, 'seed');
  const entry = (await writeSyntheticRuntimeRelease(seed, {requiredGames: ['th09']})).games.th09;
  const source = resolve(root, 'source'), output = resolve(root, 'output');
  cpSync(resolve(seed, entry.runtime.root), source, {recursive: true});
  const files = {...entry.runtime.files};
  const replace = (name, bytes) => {
    writeFileSync(resolve(source, name), bytes);
    files[name] = identity(bytes);
  };
  const version = build => replace('version.json', Buffer.from(JSON.stringify({game: 'th09', build})));
  const pack = () => {
    writeFileSync(resolve(source, 'runtime-files.json'), JSON.stringify({
      schema: 'eagler-touhou/runtime-directory/1', files,
    }));
    return spawnSync(process.execPath, [packageScript, '--games=th09', '--th09-build=' + source,
      '--output=' + output], {encoding: 'utf8'});
  };
  const valid = pack();
  assert.equal(valid.status, 0, valid.stderr);
  const accepted = readFileSync(resolve(output, 'runtime-release.json'));
  const {runtime, multiplayerRuntime} = JSON.parse(accepted).games.th09;
  assert.deepEqual(runtime, multiplayerRuntime);
  const reject = async reason => {
    for (const variant of ['normal', 'multiplayer']) {
      await assert.rejects(verifyRuntimeProgram(source, 'th09', variant, files), reason);
    }
    const result = pack();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, reason);
    assert.deepEqual(readFileSync(resolve(output, 'runtime-release.json')), accepted);
  };
  const loader = readFileSync(resolve(source, 'th09.mjs'));
  const legacy = readFileSync(resolve(source, 'manifest.json'));
  const manifest = JSON.parse(legacy);
  const execution = {sha256: files['th09.wasm'].sha256, loaderSha256: files['th09.mjs'].sha256};
  const attest = value => replace('manifest.json', Buffer.from(JSON.stringify({...manifest, execution: value})));
  attest(execution);
  await verifyRuntimeProgram(source, 'th09', 'normal', files);
  // A different loader can have exactly the same size and Wasm URL.
  replace('th09.mjs', Buffer.from(loader.toString().replace('function load(', 'function boot(')));
  await reject(/executable identity/);
  replace('th09.mjs', Buffer.from(loader.toString()
    .replace('wasmExports["th09_peer_connect"]', 'wasmExports["th09_peer_state"]')));
  attest({...execution, loaderSha256: files['th09.mjs'].sha256});
  await reject(/loader bindings/);
  replace('th09.mjs', loader);
  attest({...execution, sha256: '0'.repeat(64)});
  await reject(/executable identity/);
  attest({sha256: execution.sha256});
  await reject(/executable identity/);
  replace('manifest.json', legacy);
  replace('other.wasm', wasmFixture(programFunctions('th10', 'normal')));
  replace('th09.mjs', Buffer.from(loader.toString().replace('th09.wasm', 'other.wasm')));
  await reject(/shell.*program/);
  replace('th09.mjs', loader);
  replace('manifest.json', Buffer.from(JSON.stringify({
    ...manifest, features: {...manifest.features, thprac: true},
  })));
  await reject(/THPrac/);
  replace('manifest.json', legacy);
  version('0'.repeat(24));
  await reject(/build does not match/);
  const required = WebAssembly.Module.exports(new WebAssembly.Module(readFileSync(resolve(source, 'th09.wasm'))))
    .map(item => item.name);
  for (const [functions, reason] of [
    [programFunctions('th10', 'normal'), /Missing game function/],
    [required.filter(name => name !== 'th09_peer_connect'), /Missing game function th09_peer_connect/],
    [[...required, 'th09_probe_setup'], /diagnostic export/],
    [[...required, 'th09_title_open'], /diagnostic export/],
    [[...required, 'practice_enable'], /THPrac/],
  ]) {
    replace('th09.wasm', wasmFixture(functions));
    version(files['th09.wasm'].sha256.slice(0, 24));
    await reject(reason);
  }
});
