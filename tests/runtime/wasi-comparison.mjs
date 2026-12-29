// node tests/runtime/wasi-comparison.mjs th11-mp
import {existsSync, rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {checkout, webTarget} from './web-target.mjs';

const port = process.argv[2];
if (!port) throw new Error('Expected a game port');
const game = port.replace(/-mp$/, '');
const {web, fixtures, multiplayer} = webTarget(game, port);
const out = resolve(process.env[game.toUpperCase() + '_CORE_TEST_OUTPUT'] || resolve(web, 'artifacts/cpp'));
const wasm = resolve(out, 'game-core-test.wasm');
const report = resolve(out, 'game-core-test-build.json');
for (const file of [wasm, report]) rmSync(file, {force: true});

const tool = 'tools/build/wasi-comparison.mjs';
const tools = existsSync(resolve(checkout, tool)) ? checkout : process.env.EAGLER_WORKSPACE;
if (!tools) throw new Error('Set EAGLER_WORKSPACE to the checkout containing ' + tool);
const {buildComparison} = await import(pathToFileURL(resolve(tools, tool)));
const compiler = game === 'th17' && (process.env.TH17_WASI_CXX || (!process.env.WASI_SDK_ROOT &&
  resolve(checkout, 'toolchains/wasi-sdk/bin', process.platform === 'win32' ? 'clang++.exe' : 'clang++')));
await buildComparison(import.meta.filename, {
  game, wasm, report, web, workspace: checkout, compiler,
  fixture: resolve(fixtures, 'cpp/core-exports.cpp'),
  reportSharedHeaders: game === 'th11',
  bin: game === 'th09' ? process.env.WASI_SDK_BIN : undefined,
  flagsFor(bin) {
    const compile = ['-I' + web, '-DEAGLER_TEST_MULTIPLAYER=' + Number(multiplayer)];
    if (game !== 'th09') return {compile};
    const sysroot = resolve(bin, '../share/wasi-sysroot');
    return {
      compile: [...compile, '-include', resolve(fixtures, 'cpp/replay-observers.hpp'), '-isystem', resolve(sysroot, 'include/wasm32-wasip1/noeh/c++/v1')],
      link: ['-L' + resolve(sysroot, 'lib/wasm32-wasip1/noeh')],
    };
  },
});
