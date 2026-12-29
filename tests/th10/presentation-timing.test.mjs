import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '../..');
const sdk = process.env.WASI_SDK_PATH;
const suffix = process.platform === 'win32' ? '.exe' : '';
for (const port of ['th10', 'th10-mp']) {
  test(port + ' drops missed steps and keeps the paused world at its current pose', async t => {
    const dir = mkdtempSync(join(tmpdir(), 'th10-clock-'));
    t.after(() => rmSync(dir, {recursive: true, force: true}));
    const output = join(dir, 'cadence' + (sdk ? '.wasm' : suffix));
    const source = join(root, 'ports', port);
    const compiler = sdk ? join(sdk, 'bin', 'clang++' + suffix) : process.env.CXX || 'g++';
    execFileSync(compiler, [
      ...(sdk ? ['--target=wasm32-wasip1'] : []), '-std=c++17', '-O2', '-UNDEBUG',
      '-I' + join(source, 'portable'), '-I' + join(source, 'web/cpp'), '-I' + join(root, 'common/include'),
      join(import.meta.dirname, 'frame-cadence-test.cpp'), '-o', output,
    ], {stdio: 'inherit', windowsHide: true});
    if (!sdk) return void execFileSync(output, [], {stdio: 'inherit', windowsHide: true});
    const {WASI} = await import('node:wasi');
    const wasi = new WASI({version: 'preview1', returnOnExit: true});
    const {instance} = await WebAssembly.instantiate(readFileSync(output), wasi.getImportObject());
    if (wasi.start(instance)) throw Error(port + ' cadence regression');
  });
}
