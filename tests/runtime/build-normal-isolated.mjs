// Build the ordinary games with only the headers and sources available to them.
// Use CMAKE_PREFIX_PATH for an isolated SDL3, SDL3_ttf and SDL3_image and GLES SDKs.
import {execFileSync} from 'node:child_process';
import {cpSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, join, resolve} from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const games = process.argv.slice(2);
if (!games.length) games.push('th06', 'th07');
const excluded = new Set(['netplay', 'multiplayer', 'Multiplayer.hpp', 'MultiplayerResources.cpp', 'CooperativeRules.hpp']);
const copy = (source, target) => cpSync(source, target, {
  recursive: true, filter: path => !excluded.has(basename(path)),
});

for (const game of games) {
  if (!['th06', 'th07'].includes(game)) throw Error('Expected th06 or th07');
  const work = mkdtempSync(join(tmpdir(), game + '-normal-'));
  try {
    const port = join(work, 'ports', game);
    for (const name of ['src', 'resources', 'CMakeLists.txt']) copy(join(root, 'ports', game, name), join(port, name));
    for (const name of ['include', 'fonts', 'third_party/stb_vorbis', 'cmake/NativeGles.cmake', 'cmake/NativeCompiler.cmake']) copy(join(root, 'common', name), join(work, 'common', name));
    const build = join(work, 'build');
    execFileSync('cmake', ['-S', port, '-B', build, '-DTH_EXTERNAL_ASSETS=ON', '-DTH_ENABLE_NETPLAY=OFF',
      '-DTH_ENABLE_MULTIPLAYER_GAMEPLAY=OFF', '-DCMAKE_BUILD_TYPE=Release'], {stdio: 'inherit'});
    execFileSync('cmake', ['--build', build, '--config', 'Release', '--target', game], {stdio: 'inherit'});
  } finally {
    rmSync(work, {recursive: true, force: true});
  }
}
