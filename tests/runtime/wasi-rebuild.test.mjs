import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpSync, existsSync, globSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '../..');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

const games = new Set(globSync('tests/th*/web/cpp/{helpers.mjs,core-exports.cpp}', {cwd: root})
  .map(file => file.split(/[\\/]/)[1]));
const ports = globSync('ports/*/web/cpp/game', {cwd: root})
  .map(path => path.split(/[\\/]/)[1]).filter(port => games.has(port.replace(/-mp$/, '')));
assert.ok(ports.length, 'No checked-out WASI comparison tests and game sources');

for (const port of ports.sort()) {
  const game = port.replace(/-mp$/, '');
  const sdk = process.env.WASI_SDK_ROOT || (port === 'th09' && process.env.WASI_SDK_BIN)
    || (port.startsWith('th17') && process.env.TH17_WASI_CXX);
  test(`${port} WASI comparison rebuilds only consumers of changed headers`, {
    skip: !sdk && 'Set WASI_SDK_ROOT to run the compiler and inspect the Wasm',
  }, t => {
    const checkout = mkdtempSync(join(tmpdir(), 'wasi comparison '));
    t.after(() => rmSync(checkout, {recursive: true, force: true, maxRetries: 5}));
    const web = join(checkout, 'ports', port, 'web');
    const out = join(web, 'artifacts/cpp');
    const objects = join(out, 'objects');
    const wasm = join(out, 'game-core-test.wasm');
    const report = join(out, 'game-core-test-build.json');
    const cached = new Date('2000-01-01T00:00:00Z');
    const entry = 'tests/runtime/wasi-comparison.mjs';
    const fixtures = 'tests/' + game + '/web';
    const env = {...process.env, TH_BUILD_JOBS: '1', EAGLER_COMMON_ROOT: join(root, 'common'),
      EAGLER_TEST_PORT: port};
    delete env[game.toUpperCase() + '_CORE_TEST_OUTPUT'];
    delete env.TH11_CORE_TEST_FILE;
    delete env.EAGLER_WORKSPACE;
    cpSync(join(root, 'tools/build'), join(checkout, 'tools/build'), {recursive: true});
    cpSync(join(root, 'ports', port, 'web', 'target.json'), join(web, 'target.json'));
    const helper = fixtures + '/cpp/helpers.mjs';
    const dependencies = [fixtures + '/target.mjs', 'tests/runtime/wasi-core.mjs', 'tests/runtime/native-machine.mjs', 'tests/runtime/pe.mjs'];
    for (const file of [entry, helper, 'tests/runtime/web-target.mjs', ...dependencies]) cpSync(join(root, file), join(checkout, file));

    function write(file, text) {
      const path = resolve(web, file);
      mkdirSync(dirname(path), {recursive: true});
      writeFileSync(path, text + '\n');
    }
    const graphics = '../portable/sdl/GraphicsState.hpp';
    const pixel = 'cpp/renderer/PixelFormat.hpp';
    const fixture = '../../../' + fixtures + '/cpp/core-exports.cpp';
    const snapshot = '../../../' + fixtures + '/world-snapshot.hpp';
    const shared = '../../../tests/render/palette.hpp';
    assert.ok(existsSync(resolve(root, 'ports', port, 'web', fixture)), 'Missing comparison fixture ' + fixture);
    write(graphics, '#define USE_PIXEL_HEADER 1');
    write(pixel, 'constexpr int format = 1;');
    const sourcesExpected = ['cpp/game/Texture.cpp', fixture];
    const observers = '../../../' + fixtures + '/cpp/replay-observers.hpp';
    if (port === 'th09') {
      sourcesExpected.unshift('cpp/game/Replay.cpp');
      write(observers, 'constexpr int recorded = 17;');
      write('cpp/game/Replay.cpp', 'static_assert(recorded == 17);');
    }
    write(snapshot, 'constexpr int seed = 17;');
    write(shared, 'constexpr int offset = 0;');
    write('cpp/game/Unused.hpp', '#error unused');
    write('cpp/game/Texture.hpp', `#include "../../../portable/sdl/GraphicsState.hpp"
      #if USE_PIXEL_HEADER
      #include "../renderer/PixelFormat.hpp"
      #else
      constexpr int format = 3;
      #endif`);
    write('cpp/game/Texture.cpp', '#include "Texture.hpp"\nint texture() { return format; }');
    write(fixture, `#if !defined(EAGLER_TEST_MULTIPLAYER) || EAGLER_TEST_MULTIPLAYER != ${Number(port.endsWith('-mp'))}
      #error wrong_test_port
      #endif
      #include "../world-snapshot.hpp"
      #include "../../../render/palette.hpp"
      int texture();
      extern "C" __attribute__((export_name("format"))) int read_format() { return texture() + offset; }
      extern "C" __attribute__((export_name("seed"))) int read_seed() { return seed; }`);

    function build() {
      return spawnSync(process.execPath, [entry, port], {cwd: checkout, windowsHide: true, encoding: 'utf8', env});
    }
    function check(expected, count) {
      const run = build();
      assert.equal(run.status, 0, run.stderr);
      const bytes = readFileSync(wasm);
      const module = new WebAssembly.Module(bytes);
      const {format, seed} = new WebAssembly.Instance(module).exports;
      assert.deepEqual([format(), seed()], expected);
      const {sha256, sources, headers, sourceHashes} = JSON.parse(readFileSync(report));
      assert.equal(sha256, digest(bytes));
      assert.deepEqual(sources, sourcesExpected);
      if (port === 'th09') assert.ok(headers.includes(observers));
      assert.ok(headers.includes(snapshot) && headers.includes(shared));
      for (const path of [fixture, snapshot, shared]) {
        assert.equal(sourceHashes[path], digest(readFileSync(resolve(web, path))), path);
      }
      const files = readdirSync(objects).filter(name => name.endsWith('.o')).map(name => join(objects, name));
      assert.equal(files.filter(path => statSync(path).mtimeMs !== cached.getTime()).length, count);
      for (const file of files) utimesSync(file, cached, cached);
      return sourceHashes;
    }

    check([1, 17], sourcesExpected.length);
    if (port === 'th09') {
      write(observers, 'constexpr int recorded = 16 + 1;');
      check([1, 17], sourcesExpected.length);
    }
    write(pixel, 'constexpr int format = 2;');
    assert.equal(check([2, 17], 1)[pixel], digest(readFileSync(resolve(web, pixel))));
    write(graphics, '#define USE_PIXEL_HEADER 0');
    assert.equal(check([3, 17], 1)[graphics], digest(readFileSync(resolve(web, graphics))));
    write(pixel, '#error inactive_pixel_header');
    check([3, 17], 0);
    write(snapshot, 'constexpr int seed = 19;');
    check([3, 19], 1);
    write(shared, 'constexpr int offset = 5;');
    check([8, 19], 1);
    write(shared, 'constexpr int offset = 0;');
    check([3, 19], 1);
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
        import {core} from './${helper}';
        const {format, seed} = await core();
        console.log(JSON.stringify([format(), seed()]));
      `], {cwd: checkout, windowsHide: true, encoding: 'utf8', env});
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
    const incremental = readFileSync(wasm);
    rmSync(objects, {recursive: true});
    check([1, 23], sourcesExpected.length);
    assert.deepEqual(readFileSync(wasm), incremental);
  });
}
