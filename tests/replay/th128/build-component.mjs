import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describeCoreInputs } from '../../../ports/th128/tools/build-runtime.mjs';
import { compileWasm, coreSources } from '../../gameplay/th128/wasm.mjs';

// Keep raw observations out of the shipped core. Its public exports and peers
// still come from the same build manifest as the module used by the page.
const dir = process.argv[2];
if (!dir) throw Error('Supply a new output directory for the replay test component');
mkdirSync(dir);
const { compilerFlags } = describeCoreInputs();
const exports = compilerFlags.filter((flag) => /^-s(EXPORTED_|(?:INITIAL|MAXIMUM)_MEMORY=)/.test(flag));
compileWasm(
  [resolve(import.meta.dirname, 'component.cpp'), ...coreSources('src/runtime/WorldExports.cpp')],
  [
    '-fexceptions',
    '-sDISABLE_EXCEPTION_CATCHING=0',
    '--no-entry',
    '-sMODULARIZE=1',
    '-sEXPORT_ES6=1',
    '-sALLOW_MEMORY_GROWTH=1',
    '-sEXIT_RUNTIME=0',
    ...exports,
  ],
  resolve(dir, 'component.mjs'),
);
