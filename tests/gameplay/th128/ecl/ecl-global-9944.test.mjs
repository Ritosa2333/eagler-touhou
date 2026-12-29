import {compileWasm, rawFiles, runWasm, ubsan, warnings, stageSources} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('actual ECL 44 -9944 expression reaches 523 with native player-distance vector',()=>{
  const output = compileWasm([path.join(import.meta.dirname, 'ecl-global-9944.cpp'), ...stageSources], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);
  const run = runWasm(output, ['local/runtime/bullet-profile-8.bin']);
  assert.match(run,/PASS actual ECL44 -9944 expression\/523\/int\/cold\/reset/);
});
