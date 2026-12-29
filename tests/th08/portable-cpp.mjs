import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

const root = resolve(import.meta.dirname, '../..');
export const cpp = resolve(root, 'ports/th08-mp/web/cpp');
export const common = resolve(process.env.EAGLER_COMMON_ROOT ?? join(root, 'common'));
export const sdk = process.env.WASI_SDK_PATH ?? process.env.WASI_SDK_ROOT;
const suffix = process.platform === 'win32' ? '.exe' : '';

// The same authored case runs on a local C++17 compiler or the requested WASI SDK.
// A configured SDK must work. A failed compile or a failed main propagates to Node.
export async function runCpp(t, name, {sources = [], flags = [], multiplayer = true} = {}) {
  const out = mkdtempSync(join(tmpdir(), 'th08-'));
  t.after(() => rmSync(out, {recursive: true, force: true}));
  const options = {cwd: out, windowsHide: true, stdio: 'inherit'};
  const compiler = sdk ? resolve(sdk, 'bin/clang++' + suffix) : process.env.CXX || 'g++';
  const program = join(out, name + (sdk ? '.wasm' : suffix));
  execFileSync(compiler, [
    ...(sdk ? ['--target=wasm32-wasip1'] : []),
    '-O2', '-std=c++17', '-UNDEBUG', '-fno-exceptions', '-fno-rtti',
    ...(multiplayer ? ['-DTH_ENABLE_MULTIPLAYER_GAMEPLAY=1'] : []),
    '-I' + join(common, 'include'), ...flags,
    '-I' + cpp, '-I' + join(cpp, 'multiplayer'), '-I' + join(cpp, 'game'),
    ...(sdk ? ['-Wl,-z,stack-size=1048576'] : []),
    ...sources, join(import.meta.dirname, name + '-test.cpp'), '-o', program,
  ], options);
  if (!sdk) {
    execFileSync(program, [], options);
    return;
  }

  const {WASI} = await import('node:wasi');
  const wasi = new WASI({version: 'preview1', args: [], env: {}, returnOnExit: true});
  const bytes = readFileSync(program);
  const {instance} = await WebAssembly.instantiate(bytes, {wasi_snapshot_preview1: wasi.wasiImport});
  const status = wasi.start(instance);
  if (status !== 0) throw new Error(`${name} exited with ${status}`);
  t.diagnostic(JSON.stringify({name, passed: true, wasmSha256: createHash('sha256').update(bytes).digest('hex')}));
}
