import {spawnSync} from 'node:child_process';
import {mkdirSync, readdirSync} from 'node:fs';
import {delimiter, dirname, join} from 'node:path';
import {artifact, loadGame, multiplayer, root} from './port.mjs';

const {emscripten} = await loadGame('scripts/toolchain.mjs');
const {runtimeSources: sources} = await loadGame('scripts/runtime-sources.mjs');
const {python, compiler} = emscripten(root);
export {python};
const common = join(root, '../../common');

// ANM callbacks in the multiplayer scene restore the active pilot's seat.
export const animationSources = [
  'src/game/AnmLogic.cpp', 'src/game/AnmScene.cpp',
  ...(multiplayer ? ['src/game/Multiplayer.cpp'] : []),
];

// The multiplayer core also links browser peer transport and the input journal.
export function runtimeSources() {
  const files = sources(root);
  if (multiplayer) {
    files.push(join(common, 'platform/web/netplay/BrowserPeerTransport.cpp'));
    for (const name of readdirSync(join(common, 'core/netplay'))) {
      if (name.endsWith('.cpp')) files.push(join(common, 'core/netplay', name));
    }
  }
  return files;
}

export function compile(args, stdio = 'pipe') {
  mkdirSync(dirname(args[args.indexOf('-o') + 1]), {recursive: true});
  const flags = multiplayer ? ['-DTH12_MULTIPLAYER=1', '-Isrc/multiplayer', '-I' + join(common, 'include')] : [];
  return spawnSync(python, [compiler, '-Isrc', ...flags, ...args], {
    cwd: root, encoding: 'utf8', windowsHide: true, stdio,
    env: {...process.env, EM_CACHE: process.env.EM_CACHE || artifact('emscripten-cache'),
      EMSDK_PYTHON: python, PATH: dirname(python) + delimiter + process.env.PATH},
  });
}
