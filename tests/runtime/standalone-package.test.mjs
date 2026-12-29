import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import test from 'node:test';
import {sdlProgramFiles} from '../../common/contracts/product-catalog.mjs';
import {programFunctions, wasmFixture} from './sdl-program-fixture.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');

for (const game of ['th08', 'th10']) {
  test(game + ' ordinary package uses the selected build and rejects multiplayer and diagnostic binaries before writing', t => {
    const port = resolve(import.meta.dirname, '../../ports', game);
    const directory = mkdtempSync(resolve(tmpdir(), 'standalone-package-'));
    t.after(() => rmSync(directory, {force: true, recursive: true}));
    const output = resolve(directory, 'runtime');
    const {loader, wasm} = sdlProgramFiles(game);
    const source = 'web/cpp/game/' + readdirSync(resolve(port, 'web/cpp/game')).find(name => name.endsWith('.cpp'));
    const env = {...process.env, [game.toUpperCase() + '_OUTPUT']: directory, EAGLER_FONT_ROOT: directory,
      EAGLER_RUNTIME_OUTPUT: output, EAGLER_COMMON_ROOT: resolve(port, '../../common')};
    for (const name of ['blend.bin', 'codepages.bin', 'cp932.bin', loader]) writeFileSync(resolve(directory, name), 'sample');
    function pack(names, extraSources = {}) {
      const bytes = wasmFixture(names);
      writeFileSync(resolve(directory, wasm), bytes);
      writeFileSync(resolve(directory, 'build.json'), JSON.stringify({
        game, profile: 'sdl3', diagnostic: false, builtAt: '2026-12-01T00:00:00Z',
        sourceFiles: {[source]: sha(readFileSync(resolve(port, source))), ...extraSources},
        exports: names.map(name => ({name, kind: 'function'})),
        sha256: sha(bytes), loaderSha256: sha('sample'),
      }));
      return spawnSync(process.execPath, ['portable/package-eagler.mjs'], {cwd: port, env, encoding: 'utf8'});
    }
    const normal = programFunctions(game, 'normal');
    for (const [names, reason, extraSources] of [
      [normal, /wrong fixture sources/, {['../../tests/' + game + '/multiplayer/FixtureExports.cpp']: sha('fixture')}],
      [programFunctions(game, 'multiplayer'), /Unexpected multiplayer exports/],
      [[...normal, 'audit_enable'], /diagnostic export/],
    ]) {
      const result = pack(names, extraSources);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, reason);
      assert.equal(existsSync(output), false);
    }
    const valid = pack(normal);
    assert.equal(valid.status, 0, valid.stderr);
    assert.deepEqual(readFileSync(resolve(output, wasm)), wasmFixture(normal));
  });
}
