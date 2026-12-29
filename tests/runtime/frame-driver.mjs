import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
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
  for (const [index, file] of scenarios.entries()) {
    await t.test(file, () => {
      const program = join(out, 'test-' + index + (process.platform === 'win32' ? '.exe' : ''));
      compile([resolve(root, file), ...objects, '-o', program]);
      execFileSync(program, [], options);
    });
  }
}

const sdk = process.env.WASI_SDK_ROOT;
export const wasiCompiler = process.env.EAGLER_WASI_CXX ||
  (sdk && resolve(sdk, 'bin', process.platform === 'win32' ? 'clang++.exe' : 'clang++'));

// TH075 runs a complete C++ trace. TH128 calls the same production entry points
// from its JS lockstep loop, so that test needs a reactor instead of main().
export async function runWasiFrames({title, source, standard = 'c++17', units = [], symbols = []}) {
  const {WASI} = await import('node:wasi');
  const common = resolve(process.env.EAGLER_COMMON_ROOT || resolve(root, 'common'));
  const output = mkdtempSync(join(tmpdir(), 'eagler-frames-'));
  try {
    const wasm = join(output, 'frames.wasm');
    const reactor = symbols.length > 0;
    execFileSync(wasiCompiler, [
      '-O2', '-std=' + standard, '-UNDEBUG', '-fno-exceptions', '-fno-rtti',
      '-I' + resolve(root, title), '-I' + join(common, 'include'), resolve(root, source),
      ...['NetplayCore', ...units].map(name => join(common, 'core/netplay', name + '.cpp')),
      ...(reactor ? ['-mexec-model=reactor', ...symbols.map(name => '-Wl,--export=' + name)] : []),
      '-Wl,-z,stack-size=1048576', '-o', wasm,
    ], {stdio: 'inherit', windowsHide: true});
    const wasi = new WASI({version: 'preview1', returnOnExit: true});
    const {instance} = await WebAssembly.instantiate(readFileSync(wasm), wasi.getImportObject());
    if (reactor) {
      wasi.initialize(instance);
      return instance.exports;
    }
    const code = wasi.start(instance);
    if (code) throw Error(source + ' exited with ' + code);
  } finally {
    rmSync(output, {recursive: true, force: true});
  }
}
