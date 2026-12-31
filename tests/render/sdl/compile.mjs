import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';

export function compileRenderer(port, {swapFailure = false} = {}) {
  const sdk = process.env.EMSDK;
  const emcc = sdk && ['upstream', 'install'].map(folder => resolve(sdk, folder, 'emscripten/emcc.py')).find(existsSync);
  if (!emcc) throw Error('Set EMSDK to an installed Emscripten SDK');
  const out = mkdtempSync(resolve(tmpdir(), 'renderer-'));
  const sdl = resolve(port, 'portable/sdl');
  try {
    execFileSync(process.env.TH_PYTHON ?? 'python', [
      emcc, '-std=c++17', swapFailure ? '-O1' : '-O2', '-I' + resolve(port, '../../common/include'), '-I' + sdl,
      '-I' + resolve(port, '../../common/third_party/imgui'), '-DIMGUI_DISABLE_WIN32_FUNCTIONS',
      '--use-port=sdl3', '-sDEFAULT_TO_CXX=1', '--no-entry', '-sMODULARIZE=1', '-sEXPORT_ES6=1',
      '-sENVIRONMENT=web', '-sALLOW_MEMORY_GROWTH=1', '-sINITIAL_MEMORY=67108864',
      '-sMIN_WEBGL_VERSION=2', '-sMAX_WEBGL_VERSION=2', '-sEXIT_RUNTIME=0',
      ...(swapFailure ? [resolve(import.meta.dirname, 'SwapFailure.cpp'), '-Wl,--wrap=SDL_GL_SwapWindow'] : []),
      resolve(import.meta.dirname, 'Fixture.cpp'), resolve(sdl, 'Renderer.cpp'), '-o', 'fixture.mjs',
    ], {cwd: out, windowsHide: true, stdio: 'inherit'});
    return {loader: readFileSync(resolve(out, 'fixture.mjs')), wasm: readFileSync(resolve(out, 'fixture.wasm'))};
  } finally {
    rmSync(out, {recursive: true, force: true});
  }
}
