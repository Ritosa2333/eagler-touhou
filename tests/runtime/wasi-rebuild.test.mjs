import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpSync, existsSync, globSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '../..');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

const ports = new Set(globSync('ports/*/web/{tests/cpp/helpers,scripts/cpp/build}.mjs', {cwd: root})
  .map(file => file.split(/[\\/]/)[1]));
for (const file of globSync('tests/*/web/cpp/core-exports.cpp', {cwd: root})) {
  const game = file.split(/[\\/]/)[1];
  ports.add(game);
  if (existsSync(join(root, 'ports', game + '-mp'))) ports.add(game + '-mp');
}

for (const port of [...ports].sort()) {
  const sdk = process.env.WASI_SDK_ROOT || (port === 'th09' && process.env.WASI_SDK_BIN)
    || (port.startsWith('th17') && process.env.TH17_WASI_CXX);
  test(`${port} WASI comparison rebuilds only consumers of changed headers`, {
    skip: !sdk && 'Set WASI_SDK_ROOT to run the compiler and inspect the Wasm',
  }, t => {
    const checkout = mkdtempSync(join(tmpdir(), 'wasi comparison '));
    t.after(() => rmSync(checkout, {recursive: true, force: true}));
    const web = join(checkout, 'ports', port, 'web');
    const out = join(web, 'artifacts/cpp');
    const objects = join(out, 'objects');
    const wasm = join(out, 'game-core-test.wasm');
    const report = join(out, 'game-core-test-build.json');
    const cached = new Date('2000-01-01T00:00:00Z');
    const game = port.replace(/-mp$/, '');
    const moved = existsSync(join(root, 'tests', game, 'web/cpp/core-exports.cpp'));
    if (port === 'th09') assert.ok(moved, 'TH09 comparison fixtures must be present in tests/th09/web');
    const fixtures = moved ? '../../../tests/' + game + '/web' : 'tests';
    const entry = moved ? '../../../tests/runtime/wasi-comparison.mjs' : 'scripts/cpp/build.mjs';
    const env = {...process.env, TH_BUILD_JOBS: '1', EAGLER_TEST_PORT: port,
      [game.toUpperCase() + '_CORE_TEST_OUTPUT']: out, EAGLER_COMMON_ROOT: join(root, 'common')};
    if (port.startsWith('th17') && !env.TH17_WASI_CXX) {
      env.TH17_WASI_CXX = resolve(env.WASI_SDK_ROOT, 'bin', process.platform === 'win32' ? 'clang++.exe' : 'clang++');
    }
    cpSync(join(root, 'tools/build'), join(checkout, 'tools/build'), {recursive: true});
    if (moved) {
      for (const file of ['tests/runtime/web-target.mjs', 'tests/' + game + '/web/target.mjs']) {
        cpSync(join(root, file), join(checkout, file));
      }
    }
    for (const file of [entry, fixtures + '/cpp/helpers.mjs', 'target.json', 'scripts/native/machine.mjs', 'scripts/native/pe.mjs']) {
      cpSync(join(root, 'ports', port, 'web', file), join(web, file));
    }
    delete env.TH11_CORE_TEST_FILE;
    delete env.EAGLER_WORKSPACE;

    function write(file, text) {
      const path = resolve(web, file);
      mkdirSync(dirname(path), {recursive: true});
      writeFileSync(path, text + '\n');
    }
    const graphics = '../portable/sdl/GraphicsState.hpp';
    const pixel = 'cpp/renderer/PixelFormat.hpp';
    const snapshot = fixtures + '/world-snapshot.hpp';
    write(graphics, '#define USE_PIXEL_HEADER 1');
    write(pixel, 'constexpr int format = 1;');
    if (port === 'th09') {
      write(fixtures + '/cpp/replay-observers.hpp', 'constexpr int recorded = 17;');
      write('cpp/game/Replay.cpp', 'static_assert(recorded == 17);');
    }
    write(snapshot, 'constexpr int seed = 17;');
    write('cpp/game/Unused.hpp', '#error unused');
    write('cpp/game/Texture.hpp', `#include "../../../portable/sdl/GraphicsState.hpp"
      #if USE_PIXEL_HEADER
      #include "../renderer/PixelFormat.hpp"
      #else
      constexpr int format = 3;
      #endif`);
    write('cpp/game/Texture.cpp', '#include "Texture.hpp"\nint texture() { return format; }');
    write(fixtures + '/cpp/core-exports.cpp', `#include "../world-snapshot.hpp"
      int texture();
      extern "C" __attribute__((export_name("format"))) int read_format() { return texture(); }
      extern "C" __attribute__((export_name("seed"))) int read_seed() { return seed; }`);

    function build() {
      return spawnSync(process.execPath, [entry, moved ? port : '--test'], {cwd: web, windowsHide: true, encoding: 'utf8', env});
    }
    function check(expected, count) {
      const run = build();
      assert.equal(run.status, 0, run.stderr);
      const bytes = readFileSync(wasm);
      const module = new WebAssembly.Module(bytes);
      const {format, seed} = new WebAssembly.Instance(module).exports;
      assert.deepEqual([format(), seed()], expected);
      const {sha256, sourceHashes} = JSON.parse(readFileSync(report));
      assert.equal(sha256, digest(bytes));
      const files = readdirSync(objects).filter(name => name.endsWith('.o')).map(name => join(objects, name));
      assert.equal(files.filter(path => statSync(path).mtimeMs !== cached.getTime()).length, count);
      for (const file of files) utimesSync(file, cached, cached);
      return sourceHashes;
    }

    check([1, 17], port === 'th09' ? 3 : 2);
    write(pixel, 'constexpr int format = 2;');
    assert.equal(check([2, 17], 1)[pixel], digest(readFileSync(resolve(web, pixel))));
    write(graphics, '#define USE_PIXEL_HEADER 0');
    assert.equal(check([3, 17], 1)[graphics], digest(readFileSync(resolve(web, graphics))));
    write(pixel, '#error inactive_pixel_header');
    check([3, 17], 0);
    write(snapshot, 'constexpr int seed = 19;');
    assert.equal(check([3, 19], 1)[snapshot], digest(readFileSync(resolve(web, snapshot))));
    check([3, 19], 0);
    write('cpp/game/Unused.hpp', '#error still_unused');
    check([3, 19], 0);
    write(snapshot, '#error broken_snapshot');
    const failed = build();
    assert.notEqual(failed.status, 0);
    assert.match(failed.stderr, /broken_snapshot/);
    assert.equal(existsSync(wasm), false);
    assert.equal(existsSync(report), false);
    write(snapshot, 'constexpr int seed = 17;');
    check([3, 17], 1);
    write(pixel, 'constexpr int format = 1;');
    write(graphics, '#define USE_PIXEL_HEADER 1');
    check([1, 17], 1);

    function consume() {
      return spawnSync(process.execPath, ['--input-type=module', '-e', `
        import {core} from './${fixtures}/cpp/helpers.mjs';
        const {format, seed} = await core();
        console.log(JSON.stringify([format(), seed()]));
      `], {cwd: web, windowsHide: true, encoding: 'utf8', env});
    }
    const before = consume();
    assert.equal(before.status, 0, before.stderr);
    assert.deepEqual(JSON.parse(before.stdout), [1, 17]);
    rmSync(join(checkout, 'tools'), {recursive: true});
    write(snapshot, 'constexpr int seed = 23;');
    const detached = build();
    assert.notEqual(detached.status, 0);
    assert.equal(existsSync(wasm), false);
    assert.equal(existsSync(report), false);
    assert.match(detached.stderr, /EAGLER_WORKSPACE/);
    const stale = consume();
    assert.notEqual(stale.status, 0);
    assert.match(stale.stderr, /ENOENT.*game-core-test\.wasm/);
    env.EAGLER_WORKSPACE = root;
    check([1, 23], 1);
    const resumed = consume();
    assert.equal(resumed.status, 0, resumed.stderr);
    assert.deepEqual(JSON.parse(resumed.stdout), [1, 23]);
  });
}
