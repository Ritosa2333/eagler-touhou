import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '../..');
const title = resolve(root, 'ports/th08-mp/web/cpp/multiplayer');
const common = resolve(root, 'common/core/netplay');

function check(t, scenario, extra, runtime = title) {
  const out = mkdtempSync(join(tmpdir(), 'th08-netplay-'));
  t.after(() => rmSync(out, {recursive: true, force: true}));
  const program = join(out, process.platform === 'win32' ? 'test.exe' : 'test');
  const options = {cwd: out, stdio: 'inherit', windowsHide: true};
  execFileSync(process.env.CXX || 'g++', [
    '-std=c++17', '-UNDEBUG', '-fno-exceptions', '-fno-rtti', '-DTH_ENABLE_MULTIPLAYER_GAMEPLAY=1',
    '-I' + runtime, '-I' + title, '-I' + resolve(root, 'ports/th08-mp/tests'),
    '-I' + resolve(root, 'common/include'),
    join(title, 'SessionSetup.cpp'), join(runtime, 'NetplayRuntime.cpp'),
    ...['NetplayProtocol','NetplayCore','FrameDriver','NetplaySession'].map(name => join(common, name + '.cpp')),
    ...extra, join(import.meta.dirname, scenario), '-o', program,
  ], options);
  execFileSync(program, [], options);
}

test('th08 catches up to on-time input and closes correction before the next live frame', t => {
  // A frozen NetplayRuntime.cpp/.hpp pair can reproduce the old frontier bug.
  const baseline = process.env.TH08_NETPLAY_BASELINE;
  check(t, 'netplay-runtime-test.cpp', [], baseline ? resolve(baseline) : title);
});

test('th08 reuses sent captures across an early stage boundary and commits only simulated frames', t => {
  check(t, 'network-capture-boundary-test.cpp', [
    join(title, 'NetworkConnection.cpp'), join(common, 'SessionChannel.cpp'),
  ]);
});
