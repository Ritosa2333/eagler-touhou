import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {after} from 'node:test';
import {join, resolve} from 'node:path';

const root = resolve(import.meta.dirname, '../..');
export const cpp = resolve(root, 'ports/th08-mp/web/cpp');
export const common = resolve(process.env.EAGLER_COMMON_ROOT ?? join(root, 'common'));
export const sdk = process.env.WASI_SDK_PATH ?? process.env.WASI_SDK_ROOT;
const suffix = process.platform === 'win32' ? '.exe' : '';

const target = sdk ? ['--target=wasm32-wasip1'] : [];
const compiler = sdk ? resolve(sdk, 'bin/clang++' + suffix) : process.env.CXX || 'g++';

// SoftFloat is a C translation unit shared by both gameplay modes.
const builds = new Map();
after(() => {
  for (const build of builds.values()) rmSync(build, {recursive: true, force: true});
});
function softFloat(sourceRoot) {
  if (builds.has(sourceRoot)) return join(builds.get(sourceRoot), 'softfloat.o');
  const build = mkdtempSync(join(tmpdir(), 'th08-arithmetic-'));
  builds.set(sourceRoot, build);
  const object = join(build, 'softfloat.o');
  const cc = sdk ? resolve(sdk, 'bin/clang' + suffix) : process.env.CC || 'gcc';
  execFileSync(cc, [...target, '-std=c11', '-O2', '-DSOFTFLOAT_FAST_INT64', '-DINLINE_LEVEL=5',
    '-c', join(sourceRoot, 'third_party/softfloat.c'), '-o', object], {cwd: build, windowsHide: true, stdio: 'inherit'});
  return object;
}

// The same authored case runs on a local C++17 compiler or the requested WASI SDK.
// A configured SDK must work. A failed compile or a failed main propagates to Node.
export async function runCpp(t, name, {
  sources = [], flags = [], multiplayer = true, game = [], compileOnly = [], sourceRoot = cpp, stdin,
  fixture = join(import.meta.dirname, name + '-test.cpp'),
} = {}) {
  const out = mkdtempSync(join(tmpdir(), 'th08-'));
  t.after(() => rmSync(out, {recursive: true, force: true}));
  const options = {cwd: out, windowsHide: true, stdio: 'inherit'};
  const program = join(out, name + (sdk ? '.wasm' : suffix));
  const compileFlags = [
    ...target,
    '-O2', '-std=c++17', '-UNDEBUG', '-fno-exceptions', '-fno-rtti',
    ...(multiplayer ? ['-DTH_ENABLE_MULTIPLAYER_GAMEPLAY=1'] : []),
    '-I' + join(common, 'include'), ...flags,
    '-I' + sourceRoot, '-I' + join(sourceRoot, 'multiplayer'), '-I' + join(sourceRoot, 'game'),
  ];
  // The two effect owners must also compile in both modes. Linking them would
  // pull in the full renderer, which the slot-routing test does not instantiate.
  for (const unit of compileOnly) {
    execFileSync(compiler, [...compileFlags, '-c', join(sourceRoot, 'game', unit + '.cpp'),
      '-o', join(out, unit + '.o')], options);
  }
  execFileSync(compiler, [
    ...compileFlags, ...(sdk ? ['-Wl,-z,stack-size=1048576'] : []),
    ...sources, ...game.map(unit => join(sourceRoot, 'game', unit + '.cpp')),
    fixture, ...(game.length ? [softFloat(sourceRoot)] : []), '-o', program,
  ], options);
  if (!sdk) {
    execFileSync(program, [], stdin === undefined ? options : {...options, stdio: [stdin, 'inherit', 'inherit']});
    return;
  }

  const {WASI} = await import('node:wasi');
  const wasi = new WASI({version: 'preview1', args: [], env: {}, stdin, returnOnExit: true});
  const bytes = readFileSync(program);
  const {instance} = await WebAssembly.instantiate(bytes, {wasi_snapshot_preview1: wasi.wasiImport});
  const status = wasi.start(instance);
  if (status !== 0) throw new Error(`${name} exited with ${status}`);
  t.diagnostic(JSON.stringify({name, passed: true, wasmSha256: createHash('sha256').update(bytes).digest('hex')}));
}
