import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

const root = resolve(import.meta.dirname, '../..');

// Link each scenario against the same compiled title and transport objects.
// No game data, connection or SDL host is needed for the frame transactions.
export async function runFrameTests(t, {title, sources, scenarios, flags = [], standard = 'c++17'}) {
  const out = mkdtempSync(join(tmpdir(), 'eagler-netplay-'));
  t.after(() => rmSync(out, {recursive: true, force: true}));
  const options = {cwd: out, stdio: 'inherit', windowsHide: true};
  const compile = args => execFileSync(process.env.CXX || 'g++', [
    '-std=' + standard, '-UNDEBUG', '-fno-exceptions', '-fno-rtti',
    '-DTH_NATIVE_PLATFORM=1', '-DTH_ENABLE_MULTIPLAYER_GAMEPLAY=1',
    '-I' + resolve(root, 'common/include'), '-I' + resolve(root, title), ...flags, ...args,
  ], options);
  const units = [
    ...['NetplayProtocol', 'NetplayCore', 'NetplaySession', 'SessionChannel']
      .map(name => 'common/core/netplay/' + name + '.cpp'),
    'common/platform/web/netplay/BrowserPeerTransport.cpp', ...sources,
  ];
  const objects = units.map((file, index) => {
    const object = join(out, index + '.o');
    compile(['-c', resolve(root, file), '-o', object]);
    return object;
  });
  for (const file of scenarios) {
    await t.test(file, () => {
      const program = join(out, process.platform === 'win32' ? 'test.exe' : 'test');
      compile([resolve(root, file), ...objects, '-o', program]);
      execFileSync(program, [], options);
    });
  }
}
