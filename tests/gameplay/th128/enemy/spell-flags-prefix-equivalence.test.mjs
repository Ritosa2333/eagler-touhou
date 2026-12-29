import {compileWasm, runWasm, warnings, ubsan} from '../wasm.mjs';
import path from 'node:path';
import test from 'node:test';

test('Ordinary and Extra spells preserve the expected flags for every low byte', () => {
  const output = compileWasm([path.join(import.meta.dirname, '../spell-stage-bonus/flags.cpp')],
    [...warnings, '-fexceptions', ...ubsan]);
  runWasm(output);
});
