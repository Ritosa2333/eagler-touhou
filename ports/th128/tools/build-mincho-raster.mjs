import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';

const root = resolve(import.meta.dirname, '..');
const upstream = 'freetype-VER-2-13-3';
export const minchoRasterFiles = Object.freeze(['runtime/original-mincho.mjs', 'runtime/original-mincho.wasm']);
export const minchoRasterInputs = [
  'tools/build-mincho-raster.mjs',
  'tools/freetype-mincho.patch',
  'src/text/OriginalMincho.cpp',
];

export function buildMinchoRaster() {
  const sdk = process.env.EMSDK;
  const compilerPath = process.env.TH128_EMCC ?? (sdk && join(sdk, 'upstream/emscripten/emcc.py'));
  if (!compilerPath) throw new Error('Set EMSDK or TH128_EMCC to build the TH128 Japanese text rasterizer.');
  const compiler = resolve(compilerPath);
  const toolchain = dirname(compiler);
  const python = process.env.TH128_PYTHON ?? process.env.EMSDK_PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');
  const env = {...process.env, EMSDK_PYTHON: python, PYTHONUTF8: '1'};
  const runPython = (args, options = {}) => execFileSync(python, args, {env, stdio: 'inherit', ...options});
  runPython([join(toolchain, 'embuilder.py'), 'build', 'freetype']);
  const rasterFiles = runPython(['-c', [
    'import sys',
    'sys.path.insert(0, sys.argv[1])',
    'from tools.ports import Ports',
    'print(Ports.get_dir("freetype", sys.argv[2], "src", "raster"))',
  ].join('\n'), toolchain, upstream], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit']}).trim();

  // Build a replacement bitmap renderer in an isolated directory. The SDK's
  // FreeType sources, libraries and other games' font rasterizers stay pristine.
  const temporaryRoot = resolve(tmpdir());
  const work = mkdtempSync(join(temporaryRoot, 'th128-mincho-'));
  try {
    const text = file => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
    writeFileSync(join(work, 'ftraster.c'), text(join(rasterFiles, 'ftraster.c')));
    writeFileSync(join(work, 'mincho.patch'), text(join(root, 'tools/freetype-mincho.patch')));
    execFileSync('git', ['apply', '--whitespace=nowarn', 'mincho.patch'], {cwd: work, stdio: 'inherit'});
    writeFileSync(join(work, 'raster.c'), '#define FT_MAKE_OPTION_SINGLE_OBJECT\n#include "ftraster.c"\n#include "ftrend1.c"\n');
    const object = join(work, 'raster.o');
    const flags = ['-O2', '-ffp-contract=off', '-sUSE_FREETYPE=1'];
    runPython([compiler, join(work, 'raster.c'), '-I', rasterFiles, '-DFT2_BUILD_LIBRARY', ...flags, '-c', '-o', object]);
    const output = join(work, 'original-mincho.mjs');
    const exports = ['_malloc', '_free', '_open_reference_font', '_raster_reference_glyph',
      '_read_raw_samples', '_set_reference_horizontal_ties'];
    runPython([join(toolchain, 'em++.py'), join(root, 'src/text/OriginalMincho.cpp'), object, ...flags,
      '-std=c++17', '-fno-exceptions', '-fno-rtti', '--no-entry', '-sMODULARIZE=1', '-sEXPORT_ES6=1',
      '-sENVIRONMENT=web', '-sSTACK_SIZE=1048576', '-sALLOW_MEMORY_GROWTH=1',
      '-sEXPORTED_FUNCTIONS='+exports.join(','), '-sEXPORTED_RUNTIME_METHODS=HEAPU8', '-o', output]);
    return new Map(minchoRasterFiles.map(name => [name, readFileSync(join(work, basename(name)))]));
  } finally {
    if (dirname(work) === temporaryRoot) rmSync(work, {recursive: true, force: true});
  }
}
