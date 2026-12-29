// Uses a WASI SDK for both engines. Keep this explicit entry separate from
// the Node-only suites discovered by tests/*/*.test.mjs.
import {readFileSync, readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {WASI} from 'node:wasi';
import {createObjectCompiler} from '../../../tools/build/object-compiler.mjs';

const root = resolve(import.meta.dirname, '../../..');
const bin = process.env.WASI_SDK_BIN || (process.env.WASI_SDK_ROOT && resolve(process.env.WASI_SDK_ROOT, 'bin'));
const compiler = process.env.EAGLER_WASI_CXX ||
  (bin && resolve(bin, process.platform === 'win32' ? 'clang++.exe' : 'clang++'));
if (!compiler) throw Error('Set WASI_SDK_ROOT or EAGLER_WASI_CXX');
const variant = process.argv.find(v => v.startsWith('--variant='))?.split('=')[1] ?? 'both';
if (!['normal', 'multiplayer', 'both'].includes(variant)) throw Error('Unknown variant: ' + variant);
const jobs = Math.max(1, Math.min(16, Number.parseInt(process.env.TH_BUILD_JOBS, 10) || 4));

for (const mode of variant === 'both' ? ['normal', 'multiplayer'] : [variant]) {
  const name = mode === 'normal' ? 'th075' : 'th075-mp';
  const workspace = resolve(root, 'ports', name);
  const game = resolve(workspace, 'web/cpp/game');
  const out = process.env.TH075_TEST_OUTPUT ? resolve(process.env.TH075_TEST_OUTPUT, 'animation-tests', name) :
    resolve(root, 'artifacts/validation/th075', mode);
  const flags = ['-O0', '-std=c++17', '-fno-exceptions', '-fno-rtti', '-Iweb/cpp/game'];
  const fixture = resolve(import.meta.dirname, 'animation-presentation.cpp');
  const sources = [fixture, ...readdirSync(game).filter(p => p.endsWith('.cpp')).sort().map(p => 'web/cpp/game/' + p)];
  const build = createObjectCompiler({
    workspace, cwd: workspace, command: [compiler], sources, headers: [], inputs: [fixture, import.meta.filename],
    objects: resolve(out, 'objects'), responseDirectory: out,
  });
  const objects = await build.compileAll(sources, flags, jobs);
  const wasm = resolve(out, 'animation-presentation.wasm');
  await build.link([...flags, ...objects, '-Wl,-z,stack-size=2097152', '-o', wasm]);
  console.log('Testing ' + name);
  const wasi = new WASI({version: 'preview1', args: [], env: {}, preopens: {}});
  const {instance} = await WebAssembly.instantiate(readFileSync(wasm), {wasi_snapshot_preview1: wasi.wasiImport});
  const status = wasi.start(instance);
  if (status !== 0) throw Error(name + ': animation checks exited ' + status);
}
