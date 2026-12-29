import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import test from 'node:test';
import {runFrameTests} from '../runtime/frame-driver.mjs';

const title = 'ports/th075-mp/web/cpp';
const scenario = 'tests/th075/frame-driver.cpp';
test('TH075 delay, rollback, sound and input use the same battle cursor', t =>
  runFrameTests(t, {title, sources: [], scenarios: [scenario]}));

// The same packet trace can also run against the WASI standard library.
const compiler = process.env.EAGLER_WASI_CXX;
if (compiler) test('TH075 paired sessions in WASI', async t => {
  const {WASI} = await import('node:wasi');
  const root = resolve(import.meta.dirname, '../..');
  const common = resolve(process.env.EAGLER_COMMON_ROOT || resolve(root, 'common'));
  const output = mkdtempSync(resolve(tmpdir(), 'th075-wasi-'));
  t.after(() => rmSync(output, {recursive: true, force: true}));
  const wasm = resolve(output, 'delay-session-test.wasm');
  execFileSync(compiler, ['-O2', '-std=c++17', '-UNDEBUG', '-fno-exceptions', '-fno-rtti',
    '-I' + resolve(root, title), '-I' + resolve(common, 'include'), resolve(root, scenario),
    ...['NetplayProtocol', 'NetplayCore', 'NetplaySession', 'SessionChannel']
      .map(name => resolve(common, 'core/netplay', name + '.cpp')),
    '-Wl,-z,stack-size=1048576', '-o', wasm], {stdio: 'inherit'});
  const wasi = new WASI({version: 'preview1', args: [], env: {}, preopens: {}, returnOnExit: true});
  const {instance} = await WebAssembly.instantiate(readFileSync(wasm), {wasi_snapshot_preview1: wasi.wasiImport});
  const code = wasi.start(instance);
  if (code) throw Error('TH075 WASI exited with ' + code);
});
