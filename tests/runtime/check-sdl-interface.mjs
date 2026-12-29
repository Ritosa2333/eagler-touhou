// node tests/runtime/check-sdl-interface.mjs th08 [directory containing build.json and th08.wasm]
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

const port = process.argv[2];
if (!/^th(?:08|10)(?:-mp)?$/.test(port)) throw Error('Expected th08, th08-mp, th10 or th10-mp');
const game = port.replace(/-mp$/, '');
const multiplayer = port.endsWith('-mp');
const profile = multiplayer ? 'multiplayer' : 'sdl3';
const root = resolve(import.meta.dirname, '../..');
const title = resolve(root, 'ports', port);
const buildRoot = resolve(process.argv[3] ?? join(title, 'web/artifacts', profile));
const build = JSON.parse(readFileSync(join(buildRoot, 'build.json')));
assert.equal(build.game, game);
assert.equal(build.profile, profile);
assert.equal(build.diagnostic, false);
const bytes = readFileSync(join(buildRoot, game + '.wasm'));
assert.equal(createHash('sha256').update(bytes).digest('hex'), build.sha256, 'Stale Wasm');
const wasm = new WebAssembly.Module(bytes);
const imports = WebAssembly.Module.imports(wasm);
assert.deepEqual(imports.filter(entry => /^th(?:08|10)_(?:device|graphics)$/.test(entry.module)), []);
for (const name of ['glDrawArrays', 'glDrawElements'])
  assert.ok(imports.some(entry => entry.name === name && entry.kind === 'function'), name);
const exports = WebAssembly.Module.exports(wasm);
for (const name of ['sdl_music_enabled','sdl_ogg_decode_mode','sdl_music_resource_changed','sdl_music_stats'])
  assert.ok(exports.some(entry => entry.name === name && entry.kind === 'function'), name);

const cwd = mkdtempSync(join(tmpdir(), port + '-sdl-'));
try {
  const target = join(cwd, process.platform === 'win32' ? 'commands.exe' : 'commands');
  const options = {cwd, windowsHide:true, stdio:'inherit'};
  execFileSync(process.env.CXX || 'g++', [
    '-std=c++17', '-UNDEBUG', '-DTH_NATIVE_PLATFORM=1', '-DTH_SDL3=1',
    '-DTITLE_NUMBER=' + Number(game.slice(2)),
    ...(multiplayer ? ['-DTH_ENABLE_MULTIPLAYER_GAMEPLAY=1'] : []),
    '-I' + join(title, 'web/cpp'), '-I' + join(title,'web/cpp/multiplayer'),
    '-I' + resolve(process.env.EAGLER_COMMON_ROOT ?? join(root,'common'), 'include'),
    join(import.meta.dirname, 'sdl-interface.cpp'), '-o', target,
  ], options);
  execFileSync(target, [], options);
  console.log(JSON.stringify({port, passed:true, sha256:build.sha256}));
} finally {
  rmSync(cwd, {recursive:true, force:true});
}
