import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import test from 'node:test';
import {pathToFileURL} from 'node:url';
import {wasmFixture, programFunctions} from '../runtime/sdl-program-fixture.mjs';

const normal = resolve(import.meta.dirname, '../../ports/th075');
const multi = normal + '-mp';
const entry = 'web/scripts/build-sdl.mjs';
const packageEntry = 'portable/package-eagler.mjs';
const sha = data => createHash('sha256').update(data).digest('hex');

function scratch(t) {
  const dir = mkdtempSync(resolve(tmpdir(), 'th075-check-'));
  t.after(() => rmSync(dir, {recursive: true, force: true, maxRetries: 3}));
  return {dir, build: resolve(dir, 'compiler'), out: resolve(dir, 'packaged')};
}

function run(cwd, args, {build, out}, fail) {
  const result = spawnSync(process.execPath, args, {
    cwd, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, env: {...process.env,
      EAGLER_RUNTIME_BUILD_DIR: build, EAGLER_RUNTIME_OUTPUT: out, EMSDK: 'unused', TH075_EMSDK: 'unused'},
  });
  assert.ifError(result.error);
  if (!fail) assert.equal(result.status, 0, result.stderr);
  else {
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, fail);
  }
  return result.stdout;
}

test('th075 source owners reject the opposite mode before creating any outputs', t => {
  const work = scratch(t);
  for (const folder of [normal, multi]) {
    const flags = folder === multi ? [] : ['--multiplayer'];
    run(folder, [entry, '--print-inputs', ...flags], work, /variant|mode/i);
    run(folder, [packageEntry, ...flags], work, /variant|mode/i);
  }
  assert.ok(!existsSync(work.build) && !existsSync(work.out));
});

test('th075 ordinary build keeps both local mappings without any room or test sources', t => {
  const work = scratch(t);
  for (const folder of [normal, multi]) {
    const mp = folder === multi;
    const args = [entry, '--release', '--eagler', '--print-inputs', ...(mp ? ['--multiplayer'] : [])];
    const {inputs, compilerFlags, translationUnits} = JSON.parse(run(folder, args, work));
    for (const name of ['portable/input/KeyboardMap.inc', 'web/cpp/game/GameSettings.cpp', entry,
      'web/reference/release-acceptance.json', '../../tools/build/object-compiler.mjs',
      '../../common/include/eagler/input/BrowserGamepad.hpp']) {
      assert.equal(inputs[name]?.sha256, sha(readFileSync(resolve(folder, name))), name);
    }
    assert.ok(!compilerFlags.some(flag => /HARNESS|access-control/.test(flag)));
    const driver = resolve(import.meta.dirname, 'build-browser.mjs');
    const probeArgs = [driver, '--variant=' + (mp ? 'multiplayer' : 'normal'), '--print-inputs'];
    const probe = JSON.parse(run(folder, probeArgs, work));
    assert.ok(probe.inputs['../../tests/th075/build-browser.mjs']);
    assert.deepEqual(probe.translationUnits.filter(path => !translationUnits.includes(path)), [
      '../../tests/th075/browser-probes.cpp',
      mp ? '../../tests/netplay/th075/rollback-snapshot.cpp' : '../../tests/th075/local-seats.cpp',
    ].sort());
    assert.deepEqual(translationUnits.filter(path => !probe.translationUnits.includes(path)),
      mp ? ['web/cpp/sdl/Multiplayer.cpp'] : []);
    run(folder, [...probeArgs, '--release'], work, /release build cannot include probes/);
    assert.equal(compilerFlags.includes('-DTH075_MULTIPLAYER=1'), mp);
    assert.equal(translationUnits.includes('../../common/core/netplay/NetplayProtocol.cpp'), mp);
    assert.equal(Object.hasOwn(inputs, '../../common/include/eagler/input/FrameInput.hpp'), mp);
    assert.equal(Object.hasOwn(inputs, '../../common/include/eagler/netplay/FrameDriver.hpp'), mp);
    assert.ok(!Object.keys(inputs).some(name => /\/(?:tests|artifacts)\//.test(name)));
    if (!mp) assert.ok(!Object.keys(inputs).some(name => /netplay|multiplayer|RoomHud|QuickChat|th075-mp/i.test(name)));
  }
  assert.ok(!existsSync(work.build) && !existsSync(work.out));
});

test('th075 packaging verifies the executable mode, diagnostics and loader before replacing a file', t => {
  const work = scratch(t);
  mkdirSync(work.build);
  mkdirSync(work.out);
  const loader = 'export default function createModule(){}';
  const previous = resolve(work.out, 'th075.wasm');
  writeFileSync(previous, 'existing package');
  for (const mp of [false, true]) {
    const folder = mp ? multi : normal;
    const args = [packageEntry, ...(mp ? ['--multiplayer'] : [])];
    const expected = programFunctions('th075', mp ? 'multiplayer' : 'normal');
    for (const [names, wrongLoader, message] of [
      [[...expected, 'th075_probe_scene'], false, /diagnostic/i],
      [programFunctions('th075', mp ? 'normal' : 'multiplayer'), false, /multiplayer|room HUD|variant/i],
      [['graphics_allocate', 'application_original_options'], false, /game function|multiplayer|room HUD/i],
      [expected, true, /loader/i],
    ]) {
      const wasm = wasmFixture(names);
      writeFileSync(resolve(work.build, 'th075.wasm'), wasm);
      writeFileSync(resolve(work.build, 'th075.mjs'), wrongLoader ? loader.replace('create', 'change') : loader);
      writeFileSync(resolve(work.build, 'build.json'), JSON.stringify({
        multiplayer: mp, completeGame: true, builtAt: new Date().toISOString(), eagler: true,
        sourceFiles: {}, sources: {}, headers: {}, kind: 'th075-sdl3-web-release', sha256: sha(wasm), loaderSha256: sha(loader),
      }));
      run(folder, args, work, message);
      assert.equal(readFileSync(previous, 'utf8'), 'existing package');
    }
  }
});

test('th075 staging keeps the previous package on a late write error and permits retry', t => {
  const work = scratch(t);
  mkdirSync(work.build);
  const publish = (version, mode = 'normal') => {
    const wasm = wasmFixture(programFunctions('th075', mode), version);
    const loader = 'export default function load(){return new URL("th075.wasm",import.meta.url)} // ' + version;
    writeFileSync(resolve(work.build, 'th075.wasm'), wasm);
    writeFileSync(resolve(work.build, 'th075.mjs'), loader);
    writeFileSync(resolve(work.build, 'build.json'), JSON.stringify({
      multiplayer: mode === 'multiplayer', completeGame: true, builtAt: new Date().toISOString(), eagler: true,
      sources: {}, headers: {}, kind: 'th075-sdl3-web-release', sha256: sha(wasm), loaderSha256: sha(loader),
    }));
    return wasm;
  };
  const before = publish('before');
  run(normal, [packageEntry], work);
  const program = resolve(work.out, 'th075.wasm');
  const manifest = resolve(work.out, 'manifest.json');
  const oldManifest = readFileSync(manifest);
  const preload = resolve(work.dir, 'interrupt.mjs');
  writeFileSync(preload, [
    'import fs from "node:fs";',
    'import {syncBuiltinESMExports} from "node:module";',
    'import {basename} from "node:path";',
    'const write = fs.writeFileSync;',
    'fs.writeFileSync = (file,...args) => {',
    '  if (basename(file) === "runtime-files.json") throw Error("out of space");',
    '  return write(file,...args);',
    '};',
    'syncBuiltinESMExports();',
  ].join('\n'));
  const after = publish('after');
  run(normal, ['--import', pathToFileURL(preload).href, packageEntry], work, /out of space/);
  assert.deepEqual(readFileSync(program), before);
  assert.deepEqual(readFileSync(manifest), oldManifest);
  run(normal, [packageEntry], work);
  assert.deepEqual(readFileSync(program), after);
  publish('multiplayer', 'multiplayer');
  run(multi, [packageEntry, '--multiplayer'], work, /output|variant/i);
  assert.deepEqual(readFileSync(program), after);
  publish('later');
  writeFileSync(resolve(work.out, 'notes.txt'), 'private');
  run(normal, [packageEntry], work, /notes\.txt/);
  assert.equal(readFileSync(resolve(work.out, 'notes.txt'), 'utf8'), 'private');
});
