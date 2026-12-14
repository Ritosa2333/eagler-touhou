import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = resolve(root, process.env.TH04_OUTPUT || 'artifacts/runtime');
const sdk = process.env.EMSDK;
if (!sdk) throw Error('Set EMSDK to the Emscripten SDK directory');
const compiler = ['upstream/emscripten/emcc.py', 'install/emscripten/emcc.py']
    .map(name => resolve(sdk, name)).find(existsSync);
if (!compiler) throw Error('emcc.py not found in EMSDK');
mkdirSync(out, { recursive: true });
const wasm = resolve(out, 'th04-opna.wasm');
const run = spawnSync(process.env.TH_PYTHON || 'python', [
    compiler, '-std=c++17', '-O3', '-flto', '-ffp-contract=off',
    'desktop/web_opna.cpp', 'desktop/pmd_synth.cpp', 'desktop/opna_chip.cpp',
    '--no-entry', '-sDEFAULT_TO_CXX=1', '-sSTANDALONE_WASM=1', '-sFILESYSTEM=0',
    '-sALLOW_MEMORY_GROWTH=0', '-sINITIAL_MEMORY=4194304', '-sSTACK_SIZE=262144',
    '-sEXPORTED_FUNCTIONS=_opna_init,_opna_command,_opna_load,_opna_render,_opna_measure',
    '-o', wasm
], { cwd: root, stdio: 'inherit', windowsHide: true,
     env: { ...process.env, EM_CONFIG: process.env.EM_CONFIG || resolve(sdk, '.emscripten') } });
if (run.error) throw run.error;
if (run.status !== 0) throw Error('OPNA build failed');
const module = new WebAssembly.Module(readFileSync(wasm));
for (const imp of WebAssembly.Module.imports(module)) {
    if (imp.module !== 'wasi_snapshot_preview1' || imp.name !== 'proc_exit')
        throw Error('Unexpected OPNA import ' + imp.module + '.' + imp.name);
}
for (const file of ['audio.mjs', 'opna-worklet.mjs'])
    copyFileSync(resolve(root, 'web', file), resolve(out, file));
console.log('Built', wasm);
