// Link both game and host objects from the same build as classic.wasm.
import {execFileSync} from 'node:child_process';
import {existsSync, readdirSync} from 'node:fs';
import {resolve} from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const build = resolve(process.argv[2]);
const sdk = resolve(process.env.EMSDK);
const compiler = ['upstream', 'install'].map(part => resolve(sdk, part, 'emscripten/em++.py')).find(existsSync);
if (!compiler) throw new Error('Missing Emscripten C++ compiler under ' + sdk);
const objects = resolve(build, 'objects');
const libraries = readdirSync(objects).filter(file => file.endsWith('.a')).map(file => resolve(objects, file));
const exports = ['_th03_classic_capture', '_th03_classic_restore', '_th03_classic_touch', '_th03_classic_assist_pair'];
execFileSync(process.env.PYTHON || 'python', [
  compiler, '-std=c++23', '-O2', '-I' + resolve(build, 'source/include'),
  'tests/th03/match-core.cpp', 'ports/th03/src/Classic.cpp',
  '-Wl,--start-group', ...libraries, '-Wl,--end-group',
  '-Wl,--wrap=th03_semantic_capture', '-Wl,--wrap=th03_semantic_restore',
  '-sEXPORTED_FUNCTIONS=' + JSON.stringify(exports), '-sMODULARIZE=1', '-sENVIRONMENT=node',
  '-sEXPORTED_RUNTIME_METHODS=["HEAPU8","HEAP32"]', '-sSTACK_SIZE=4194304', '-sALLOW_MEMORY_GROWTH=1',
  '--no-entry', '-o', resolve(build, 'match-core.mjs'),
], {cwd: root, stdio: 'inherit', env: {...process.env, EM_CONFIG: resolve(sdk, '.emscripten')}});
