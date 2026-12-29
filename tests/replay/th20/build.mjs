// Build in a separate directory. Only this browser fixture exposes replay ticks,
// touch observations and the optional clock experiment.
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createObjectCompiler} from '../../../tools/build/object-compiler.mjs';

const here = import.meta.dirname;
const root = resolve(here, '../../..');
const port = resolve(root, 'ports/th20');
const plan = JSON.parse(execFileSync(process.execPath, [resolve(port, 'portable/build.mjs'), '--print-inputs'],
  {encoding: 'utf8', windowsHide: true}));
const sources = new Set(plan.translationUnits.map(file => resolve(port, file)));
const source = file => resolve(port, 'web/cpp/sdl', file);
for (const [original, driver] of [
  ['ApplicationHost.cpp', resolve(here, 'FrameDriver.cpp')],
  ['InputHost.cpp', resolve(root, 'tests/input/th20/TouchProbe.cpp')],
]) {
  if (!sources.delete(source(original))) throw Error('Missing production source ' + original);
  sources.add(driver);
}
const verifier = resolve(here, 'ReplayVerifier.cpp');
sources.add(verifier);
const softfloat = resolve(port, 'web/cpp/third_party/softfloat.c');
if (!sources.delete(softfloat)) throw Error('Missing TH20 SoftFloat source');
const flags = plan.compilerFlags;
const cxx = flags.indexOf('-std=c++20');
if (cxx < 0) throw Error('Unknown TH20 compiler flags');
const experiments = process.env.TH20_REPLAY_CLOCK_EXPERIMENTS === '1';
const activation = '_ZN4th206source6replay9ReplayInf16enable_callbacksEv';
if (process.argv.includes('--print-inputs')) {
  console.log(JSON.stringify({sources: [...sources, softfloat], experiments, activation}, null, 2));
  process.exit(0);
}

const index = process.argv.indexOf('--out');
if (index < 0 || !process.argv[index + 1]) throw Error('Use node tests/replay/th20/build.mjs --out <fixture directory>');
const out = resolve(process.argv[index + 1]);
if (existsSync(resolve(out, 'build.json')) || out === resolve(port, 'web/artifacts/sdl3'))
  throw Error('Choose a separate test directory outside the release build');
const sdk = process.env.EMSDK;
if (!sdk) throw Error('Set EMSDK to an installed Emscripten SDK');
const emcc = ['upstream', 'install'].map(dir => resolve(sdk, dir, 'emscripten/emcc.py')).find(existsSync);
if (!emcc) throw Error('Missing emcc.py under EMSDK');
const compiler = createObjectCompiler({
  workspace: root, cwd: root, command: [process.env.TH_PYTHON ?? 'python', emcc],
  env: {...process.env, EM_CONFIG: process.env.EM_CONFIG ?? resolve(sdk, '.emscripten')},
  objects: resolve(out, 'objects'), headers: [], sources: [...sources, softfloat],
  inputs: [import.meta.filename], responseDirectory: out,
});

const objects = [await compiler.compile(softfloat, [
  ...flags.slice(0, cxx), '-std=c11', '-DSOFTFLOAT_FAST_INT64', '-DINLINE_LEVEL=5',
])];
for (const file of sources) {
  const extra = experiments && file === verifier ? ['-DTH20_REPLAY_CLOCK_EXPERIMENTS=1'] : [];
  objects.push(await compiler.compile(file, [...flags, ...extra]));
}
await compiler.link([...flags, '-Wl,--wrap=' + activation, '--no-entry', '-sDEFAULT_TO_CXX=1',
  '-sMODULARIZE=1', '-sEXPORT_ES6=1', '-sENVIRONMENT=web,worker', '-sALLOW_MEMORY_GROWTH=1',
  '-sSTACK_SIZE=1048576', '-sINITIAL_MEMORY=67108864', '-sMAXIMUM_MEMORY=2147483648',
  '-sFILESYSTEM=1', '-lidbfs.js', '-sEXPORTED_RUNTIME_METHODS=FS,IDBFS', '-sINVOKE_RUN=0',
  '-sEXIT_RUNTIME=0', '-sMIN_WEBGL_VERSION=2', '-sMAX_WEBGL_VERSION=2',
  '-sGL_SUPPORT_AUTOMATIC_ENABLE_EXTENSIONS=0', ...objects, '-o', resolve(out, 'th20-sdl.mjs')]);
const module = new WebAssembly.Module(readFileSync(resolve(out, 'th20-sdl.wasm')));
const names = new Set(WebAssembly.Module.exports(module).map(entry => entry.name));
for (const name of ['sdl_loop_tick', 'sdl_touch_probe', 'sdl_player_state', 'replay_verifier_trace',
  'replay_verifier_finished', 'replay_verifier_activation', 'replay_verifier_items', 'replay_verifier_firing'])
  if (!names.has(name)) throw Error('Missing diagnostic export ' + name);
for (const name of ['replay_verifier_charge_offset', 'replay_verifier_shot_offset'])
  if (names.has(name) !== experiments) throw Error('Incorrect clock experiment profile ' + name);
