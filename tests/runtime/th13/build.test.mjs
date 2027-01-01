import {webRoomHudBuild} from '../../../common/tools/web-room-hud.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {sourceObjectPath} from '../../../tools/build/source-object.mjs';
import {checkProcess, checkWasm} from '../../../ports/th13/portable/build-output.mjs';
import {variants} from '../../th13/variants.mjs';
const wasm = Buffer.from([0,97,115,109,1,0,0,0]);
for (const {entry, variant} of variants) {
  const name = variant === 'normal' ? 'th13' : 'th13-mp';
  const multi = variant === 'multiplayer';
  function fixture(t) {
    const dir = mkdtempSync(resolve(tmpdir(), 'th13-build-test-'));
    t.after(() => rmSync(dir, {recursive: true, force: true}));
    const port = resolve(dir, `ports/${name}`);
    const put = (name, text) => {const path = resolve(dir, name); mkdirSync(resolve(path, '..'), {recursive: true}); writeFileSync(path, text); return path;};
    put(`ports/${name}/portable/build.mjs`, readFileSync(new URL('portable/build.mjs', entry)));
    put('ports/th13/portable/build-output.mjs', readFileSync(new URL('../../../ports/th13/portable/build-output.mjs', import.meta.url)));
    for (const file of ['build-harness.mjs', 'harness-paths.mjs'])
      put('tests/th13/harness/' + file, readFileSync(new URL('../../th13/harness/' + file, import.meta.url)));
    put('tests/th13/harness/state_digest.hpp', '// synthetic harness header');
    for (const file of ['source-object.mjs', 'runtime-inputs.mjs', 'compiler-arguments.mjs']) put('tools/build/' + file, readFileSync(new URL('../../../tools/build/' + file, import.meta.url)));
    for (const unit of ['game', 'platform', 'sdl']) put(`ports/${name}/web/cpp/${unit}/a.cpp`, '// synthetic');
    if (multi) {
      put(`ports/${name}/web/cpp/multiplayer/session.cpp`, '// multiplayer translation unit');
      put(`ports/${name}/web/cpp/multiplayer/session.hpp`, '// multiplayer header');
      const hud = webRoomHudBuild(resolve(dir, 'common'), dir);
      put('common/tools/web-room-hud.mjs', readFileSync(new URL('../../../common/tools/web-room-hud.mjs', import.meta.url)));
      for (const source of [...hud.inputs.slice(1), ...hud.sources, ...hud.imguiSources]) put(source, '// HUD dependency');
      put('common/third_party/imgui/imgui.h', '// imgui');
      put('common/include/eagler/overlay/RoomChat.hpp', '// room chat');
      put('common/platform/web/netplay/BrowserPeerTransport.cpp', '#include "BrowserPeerBridge.inc"');
      put('common/platform/web/netplay/BrowserPeerBridge.inc', '// bridge 1');
      for (const name of ['InputReplay', 'NetplayCore', 'NetplayInput', 'NetplayProtocol',
        'NetplaySession', 'RollbackJournal', 'SessionChannel'])
        put('common/core/netplay/' + name + '.cpp', '// browser/shared translation unit');
      for (const name of ['DesktopSwarmTurn', 'NativeRoomTransport', 'session'])
        put('common/core/netplay/' + name + '.cpp', '// outside the browser target');
      put('common/include/eagler/netplay/session.hpp', '// shared netplay header');
    }
    put(`ports/${name}/web/cpp/game/a.hpp`, '// header');
    for (const file of [`ports/${name}/portable/input/TouchController.hpp`, 'common/include/eagler/input/BrowserGamepad.hpp',
      'common/include/eagler/text/RuntimeFontRaster.hpp', 'common/include/eagler/audio/WebSfx.hpp', 'common/include/eagler/presentation/FrameDeadline.hpp',
      'common/include/eagler/presentation/SdlWindowSwap.hpp', 'common/include/eagler/wasm/Export.hpp'])
      put(file, '// synthetic dependency');
    put(`ports/${name}/portable/sdl/Renderer.cpp`, '// renderer');
    put(`ports/${name}/portable/sdl/backend.hpp`, '// backend 1');
    put('common/include/eagler/input/BrowserGamepad.hpp', '#include "../../../browser/browser-gamepad-input.hpp"');
    put('common/browser/browser-gamepad-input.hpp', '// gamepad 1');
    put('ports/'+name+'/web/cpp/sdl/a.cpp', '#include <eagler/input/BrowserGamepad.hpp>');
    put('tests/th13/harness/harness.cpp', '// harness');
    // Windows does not interpret a Python shebang. Run the same synthetic
    // compiler via its interpreter, preserving the real subprocess and exit code.
    const shim = process.platform === 'win32' ? ['--require', put('fixture.cjs', `
      const processes = require('node:child_process');
      const compiler = require('node:path').resolve(__dirname, process.platform === 'win32' ? 'sdk/bin/clang++.exe' : 'sdk/bin/clang++');
      for (const key of ['spawn', 'spawnSync']) {
        const original = processes[key];
        processes[key] = (file, args, options) => file === compiler
          ? original('python', [file, ...args], options) : original(file, args, options);
      }
      require('node:module').syncBuiltinESMExports();
    `)] : [];
    const run = (script, env = {}, args = []) => {
      const file = script === 'build-harness.mjs'
        ? resolve(dir, 'tests/th13/harness', script) : resolve(port, 'portable', script);
      return spawnSync(process.execPath, [...shim, file, ...args], {
        encoding: 'utf8', cwd: port,
        env: {...process.env, TH13_HARNESS_WORKSPACE: port,
          TH13_HARNESS_OUT: resolve(port, 'web/artifacts/wasi'),
          TH13_OUTPUT: '', TH13_WEB_CAPTURE: '0', ...env},
      });
    };
    return {dir, port, put, run};
  }
  test(variant + ' | spawn errors/null/signals/nonzero cannot pass; wasm validation', () => {
    for (const run of [{status: null}, {status: 0, signal: 'SIGTERM'}, {status: 0, error: Error('ENOENT')}, {status: 1}]) assert.throws(() => checkProcess(run));
    checkProcess({status: 0}); checkWasm(wasm);
    assert.throws(() => checkWasm(Buffer.from('stale')));
  });
  test(variant + ' | harness removes stale proof; successful fresh output has hashed manifest', t => {
    const f = fixture(t);
    const sdk = resolve(f.dir, 'sdk');
    const compiler = f.put(process.platform === 'win32' ? 'sdk/bin/clang++.exe' : 'sdk/bin/clang++', '#!/usr/bin/env python3\nimport sys, pathlib\nif "--version" in sys.argv: print("synthetic compiler 1")\nelse: pathlib.Path(sys.argv[sys.argv.index("-o")+1]).write_bytes(bytes([0,97,115,109,1,0,0,0]))\n');
    if (process.platform !== 'win32') assert.equal(spawnSync('chmod', ['+x', compiler]).status, 0);
    let run = f.run('build-harness.mjs', {WASI_SDK_PATH: sdk});
    assert.equal(run.status, 0, run.stderr);
    const output = resolve(f.port, 'web/artifacts/wasi');
    const manifest = JSON.parse(readFileSync(resolve(output, 'build.json')));
    assert.equal(manifest.binary.sha256.length, 64);
    assert.equal(manifest.toolchain.sha256.length, 64);
    assert.ok(Object.keys(manifest.sources).some(p => p.endsWith('a.hpp')));
    assert.ok(manifest.compileFlags.includes('-ffp-contract=off'));
    run = f.run('build-harness.mjs', {WASI_SDK_PATH: ''});
    assert.notEqual(run.status, 0);
    assert.equal(existsSync(resolve(output, 'build.json')), false);
    assert.equal(existsSync(resolve(output, 'th13-harness.wasm')), false);
    writeFileSync(compiler, '#!/usr/bin/env python3\nimport sys\nif "--version" in sys.argv: print("noop")\n');
    run = f.run('build-harness.mjs', {WASI_SDK_PATH: sdk});
    assert.notEqual(run.status, 0);
    assert.equal(existsSync(resolve(output, 'build.json')), false);
    assert.equal(existsSync(resolve(output, 'th13-harness.wasm')), false);
  });
  test(variant + ' | web cache invalidates on portable headers and compiler identity', t => {
    const f = fixture(t);
    const compilerText = version => `import sys, pathlib\nif '--version' in sys.argv: print('synthetic ${version}')\nelse:\n p=pathlib.Path(sys.argv[sys.argv.index('-o')+1]); p.write_bytes(bytes([0,97,115,109,1,0,0,0]))\n if p.suffix == '.mjs': p.with_suffix('.wasm').write_bytes(bytes([0,97,115,109,1,0,0,0]))\n`;
    f.put('sdk/upstream/emscripten/emcc.py', compilerText(1));
    const env = {EMSDK: resolve(f.dir, 'sdk'), TH_PYTHON: process.platform === 'win32' ? 'python' : 'python3'};
    const build = () => { const run = f.run('build.mjs', env); assert.equal(run.status, 0, run.stderr); return JSON.parse(readFileSync(resolve(f.port, 'web/artifacts/sdl3/build.json'))); };
    const a = build();
    const objectDir = resolve(f.port, 'web/artifacts/sdl3/objects');
    const keys = () => readdirSync(objectDir).filter(p => p.endsWith('.key')).sort().map(p => p + readFileSync(resolve(objectDir, p), 'utf8')).join('\n');
    const k1 = keys();
    build(); assert.equal(keys(), k1);
    if (multi) {
      f.put('common/platform/web/netplay/BrowserPeerBridge.inc', '// bridge 2');
      const updated = build();
      const changed = keys().split('\n').filter(line => !k1.split('\n').includes(line));
      assert.equal(changed.length, 1);
      const peer = resolve(f.dir, 'common/platform/web/netplay/BrowserPeerTransport.cpp');
      const key = sourceObjectPath(objectDir, f.port, peer) + '.key';
      assert.ok(changed[0].startsWith(key.slice(objectDir.length + 1)));
      assert.notDeepEqual(a.sourceFiles, updated.sourceFiles);
      const keysBeforeHeader = keys();
      f.put('common/include/eagler/netplay/session.hpp', '// shared netplay header changed');
      build(); const kNet = keys(); assert.notEqual(kNet, keysBeforeHeader);
    }
    const beforeGamepad = keys().split('\n');
    f.put('common/browser/browser-gamepad-input.hpp', '// gamepad 2');
    const gamepad = build();
    const changed = keys().split('\n').filter((value, i) => value !== beforeGamepad[i]);
    const sdl = sourceObjectPath(objectDir, f.port, resolve(f.port, 'web/cpp/sdl/a.cpp'));
    assert.equal(changed.length, 1);
    assert.ok(changed[0].startsWith(sdl.slice(objectDir.length + 1) + '.key'));
    const privateHeader = resolve(f.dir, 'common/browser/browser-gamepad-input.hpp');
    assert.equal(gamepad.sourceFiles[privateHeader], createHash('sha256').update('// gamepad 2').digest('hex'));
    const beforeSwap = keys();
    f.put('common/include/eagler/presentation/SdlWindowSwap.hpp', '// swap result changed');
    build(); assert.notEqual(keys(), beforeSwap);
    const beforeBackend = keys();
    f.put(`ports/${name}/portable/sdl/backend.hpp`, '// backend 2');
    const b = build(); const k2 = keys(); assert.notEqual(k2, beforeBackend);
    f.put('sdk/upstream/emscripten/emcc.py', compilerText(2));
    const c = build(); assert.notEqual(keys(), k2);
    assert.notDeepEqual(a.sourceFiles, b.sourceFiles);
    assert.notDeepEqual(b.toolchain, c.toolchain);
    const printed = f.run('build.mjs', env, ['--print-inputs']);
    assert.equal(printed.status, 0, printed.stderr);
    const inputs = JSON.parse(printed.stdout).inputs;
    assert.ok(inputs['portable/sdl/backend.hpp']);
    assert.ok(inputs['../../common/browser/browser-gamepad-input.hpp']);
    assert.ok(Object.keys(inputs).some(p => p.endsWith('common/include/eagler/presentation/SdlWindowSwap.hpp')));
    if (multi) {
      assert.ok(Object.keys(inputs).some(p => p.endsWith('common/platform/web/netplay/BrowserPeerBridge.inc')));
      assert.ok(inputs['web/cpp/multiplayer/session.cpp']);
      assert.ok(inputs['web/cpp/multiplayer/session.hpp']);
      assert.ok(Object.keys(inputs).some(p => p.endsWith('common/platform/web/netplay/BrowserPeerTransport.cpp')));
      for (const name of ['DesktopSwarmTurn', 'NativeRoomTransport', 'session'])
        assert.equal(Object.keys(inputs).some(p => p.endsWith('common/core/netplay/' + name + '.cpp')), false);
      assert.ok(Object.keys(inputs).some(p => p.endsWith('common/include/eagler/netplay/session.hpp')));
      assert.ok(c.flags.includes('-DTH13_MULTIPLAYER=1'));
    }
    assert.ok(c.linkFlags.includes('-sMODULARIZE=1'));
    const out = resolve(f.port, 'web/artifacts/sdl3');
    const failed = expected => {
      const run = f.run('build.mjs', {...env, ...expected.env});
      assert.notEqual(run.status, 0, run.stdout);
      assert.match(run.stderr, expected.error);
      for (const name of ['build.json', 'th13-sdl.wasm', 'th13-sdl.mjs']) assert.equal(existsSync(resolve(out, name)), false);
    };
    failed({env: {TH_PYTHON: resolve(f.dir, 'missing-python')}, error: /ENOENT/});
    f.put('sdk/upstream/emscripten/emcc.py', "import sys\nif '--version' in sys.argv: print('noop')\n");
    failed({env: {}, error: /Missing fresh object/});
    f.put('sdk/upstream/emscripten/emcc.py', "import os, signal\nos.kill(os.getpid(), signal.SIGTERM)\n");
    failed({env: {}, error: process.platform === 'win32' ? /compiler failed: 15\b/ : /SIGTERM/});
  });

  test(variant + ' | TH13_OUTPUT isolates outputs and failure invalidates only its own proof', t => {
    const f = fixture(t);
    f.put('sdk/upstream/emscripten/emcc.py', `import sys, pathlib\nif '--version' in sys.argv: print('synthetic isolated compiler')\nelse:\n p=pathlib.Path(sys.argv[sys.argv.index('-o')+1]); p.write_bytes(bytes([0,97,115,109,1,0,0,0]))\n if p.suffix == '.mjs': p.with_suffix('.wasm').write_bytes(bytes([0,97,115,109,1,0,0,0]))\n`);
    const env = {EMSDK: resolve(f.dir, 'sdk'), TH_PYTHON: process.platform === 'win32' ? 'python' : 'python3', TH13_WEB_CAPTURE: '0'};
    const defaultDir = resolve(f.port, 'web/artifacts/sdl3');
    const proofNames = ['build.json', 'th13-sdl.wasm', 'th13-sdl.mjs'];
    let result = f.run('build.mjs', {...env, TH13_OUTPUT: ''});
    assert.equal(result.status, 0, result.stderr);
    const defaults = proofNames.map(name => readFileSync(resolve(defaultDir, name)));
    const checkDefaults = () => proofNames.forEach((name, index) =>
      assert.deepEqual(readFileSync(resolve(defaultDir, name)), defaults[index]));
    const hash = bytes => createHash('sha256').update(bytes).digest('hex');
    for (const [setting, out] of [
      ['isolated-relative', resolve(f.port, 'web/artifacts/isolated-relative')],
      [resolve(f.dir, 'isolated-absolute'), resolve(f.dir, 'isolated-absolute')],
    ]) {
      result = f.run('build.mjs', {...env, TH13_OUTPUT: setting});
      assert.equal(result.status, 0, result.stderr);
      const manifest = JSON.parse(readFileSync(resolve(out, 'build.json')));
      assert.equal(manifest.sha256, hash(readFileSync(resolve(out, 'th13-sdl.wasm'))));
      assert.equal(manifest.loaderSha256, hash(readFileSync(resolve(out, 'th13-sdl.mjs'))));
      checkDefaults();
      const proofBeforePrint = proofNames.map(name => readFileSync(resolve(out, name)));
      const printed = f.run('build.mjs', {...env, TH13_OUTPUT: setting}, ['--print-inputs']);
      assert.equal(printed.status, 0, printed.stderr);
      proofNames.forEach((name, index) =>
        assert.deepEqual(readFileSync(resolve(out, name)), proofBeforePrint[index]));
      result = f.run('build.mjs', {...env, TH13_OUTPUT: setting, TH_PYTHON: resolve(f.dir, 'missing-python')});
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /ENOENT/);
      for (const name of proofNames) assert.equal(existsSync(resolve(out, name)), false, name);
      checkDefaults();
    }
  });
}
