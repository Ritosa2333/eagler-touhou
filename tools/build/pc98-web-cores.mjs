// Build the executable modules without opening a user's DATA directory.
// The TH03 release builder also runs its visual and match probes with that DATA.
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {delimiter, resolve} from 'node:path';

export function buildSoewCore({port, output, sdk, jobs, run}) {
  const native = resolve(output, 'native-core'), upstream = resolve(output, 'th98port');
  const source = resolve(port, 'native-solo');
  run('pwsh', ['-NoProfile', '-File', resolve(source, 'bootstrap.ps1'), '-Destination', upstream]);
  const emscripten = resolve(sdk, 'upstream/emscripten');
  run(resolve(emscripten, 'emcmake'), ['cmake', '-S', source, '-B', native, '-G', 'Ninja',
    '-DCMAKE_BUILD_TYPE=Release', '-DTH98PORT_DIR=' + upstream],
    {PATH: emscripten + delimiter + process.env.PATH});
  run('cmake', ['--build', native, '--target', 'soew-full', '--parallel', String(jobs)]);
  return native;
}

export function buildClassicCore({root, output, sdk, jobs, run, visual}) {
  const native = resolve(output, 'native-core'), upstream = resolve(output, 'th98port');
  const revision = '0139181441e9eb895a311da66aa08463ba98ac54';
  if (!existsSync(resolve(upstream, '.git'))) {
    run('git', ['init', upstream]);
    run('git', ['-C', upstream, 'remote', 'add', 'origin', 'https://github.com/christianazinn/th98port.git']);
    run('git', ['-C', upstream, 'fetch', '--depth=1', 'origin', revision]);
    run('git', ['-C', upstream, 'checkout', '--detach', revision]);
  }
  const executable = name => execFileSync(process.platform === 'win32' ? 'where.exe' : 'which', [name],
    {encoding: 'utf8'}).trim().split(/\r?\n/)[0];
  const probes = visual === null ? ['-ProgramOnly']
    : ['-Content', visual.content, '-Ui', visual.ui, '-Chrome', visual.chrome];
  run(process.platform === 'win32' ? 'pwsh.exe' : 'pwsh', ['-NoProfile', '-File',
    resolve(root, 'tools/ports/th03-native-probe/build-visual.ps1'), '-Source', upstream, '-Emsdk', sdk,
    '-Cmake', executable('cmake'), '-Ninja', executable('ninja'), '-Build', native, ...probes, '-Jobs', String(jobs)]);
  return native;
}
