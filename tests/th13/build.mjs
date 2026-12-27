import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {root} from '../../tools/ports/inputs.mjs';

export function buildNative(target, build, jobs, groups, programs) {
  if (!Number.isSafeInteger(jobs) || jobs < 1) throw Error('--jobs 必须是正整数');
  const run = args => execFileSync('cmake', args, {stdio: 'inherit', windowsHide: true});
  const options = programs ? ['-DTH13_MULTIPLAYER_PROGRAMS=' + JSON.stringify(programs)] : [];
  run(['-S', resolve(root, target.directory), '-B', build, '-G', 'Ninja', '-DBUILD_TESTING=ON',
    '-DEAGLER_BUILD_SDL_HOST=OFF', '-DCMAKE_BUILD_TYPE=Release', '-DCMAKE_EXPORT_COMPILE_COMMANDS=ON',
    '-DTH13_TEST_GROUPS=' + groups.join(';'), ...options]);
  run(['--build', build, '--parallel', String(jobs)]);
}
