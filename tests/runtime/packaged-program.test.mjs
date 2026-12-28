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
      const directory = resolve(seed, source.root);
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
      write('manifest.json', metadata);
      const loader = game + '.mjs', module = game + '.wasm';
      const original = readFileSync(resolve(directory, loader));
      writeFileSync(resolve(directory, loader), 'previous loader');
      await assert.rejects(verify, /executable identity/);
      writeFileSync(resolve(directory, loader), original);
      // A valid sibling binary may be present for another adapter. The shell
      // still has to run the program attested by this manifest.
      write('adapter.wasm', wasmFixture(programFunctions(game, 'normal')));
      if (game === 'th075') {
        write('shell.mjs', shell.replace(loader, 'adapter.mjs') + '\n// import "./' + loader + '"');
        await assert.rejects(verify, /shell.*program/);
        write('shell.mjs', shell + '\nfetch("./adapter.wasm");');
        await assert.rejects(verify, /shell.*program/);
        write('shell.mjs', shell);
        const other = variant === 'normal' ? entry.multiplayerRuntime : entry.runtime;
        write(loader, readFileSync(resolve(seed, other.root, loader)));
        manifest.execution.loaderSha256 = files[loader].sha256;
        write('manifest.json', JSON.stringify(manifest));
        await assert.rejects(verify, /loader bindings/);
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
