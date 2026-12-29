import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, join, resolve} from 'node:path';

const repo = resolve(import.meta.dirname, '../..');
const suffix = process.platform === 'win32' ? '.exe' : '';
const sdk = process.env.WASI_SDK_ROOT || process.env.WASI_SDK_PATH;
const bin = process.env.WASI_SDK_BIN || (sdk && resolve(sdk, 'bin'));
const wasiCompiler = process.env.EAGLER_WASI_CXX || (bin && resolve(bin, 'clang++' + suffix));
const common = process.env.EAGLER_COMMON_ROOT || resolve(repo, 'common');

// Ending controls also compile the resource graph, but instantiate no renderer.
export async function runInputCase(port, source, flags = [], {discardUnused = false} = {}) {
  if (!/^th\d{2,3}(-mp)?$/.test(port)) throw Error('Invalid port: ' + port);
  const title = resolve(repo, 'ports', port);
  const portable = resolve(title, /^th14(-mp)?$/.test(port) ? 'runtimes/th12' : '.', 'portable');
  const out = mkdtempSync(join(tmpdir(), port + '-input-'));
  try {
    const target = join(out, 'check' + (wasiCompiler ? '.wasm' : suffix));
    const options = {cwd: out, windowsHide: true, stdio: 'inherit'};
    execFileSync(wasiCompiler || process.env.CXX || 'g++', [
      ...(wasiCompiler ? ['--target=wasm32-wasip1'] : []),
      '-O2', '-std=c++17', '-UNDEBUG', '-ffp-contract=off', '-fno-exceptions', '-fno-rtti',
      '-I' + resolve(common, 'include'), '-I' + portable, '-I' + join(portable, 'input'),
      ...(discardUnused ? ['-ffunction-sections', '-fdata-sections',
        process.platform === 'darwin' && !wasiCompiler ? '-Wl,-dead_strip' : '-Wl,--gc-sections'] : []),
      ...(discardUnused && wasiCompiler ? ['-Wl,-z,stack-size=1048576'] : []),
      ...flags, source, '-o', target,
    ], options);
    if (wasiCompiler) {
      const {WASI} = await import('node:wasi');
      const wasi = new WASI({version: 'preview1', returnOnExit: true});
      const {instance} = await WebAssembly.instantiate(readFileSync(target), {wasi_snapshot_preview1: wasi.wasiImport});
      const status = wasi.start(instance);
      if (status !== 0) throw Error(port + '/' + basename(source) + ' failed: ' + status);
    } else {
      execFileSync(target, [], options);
    }
    console.log('PASS', port, basename(source), wasiCompiler ? 'WASI' : 'native');
  } finally {
    rmSync(out, {recursive: true, force: true});
  }
}
