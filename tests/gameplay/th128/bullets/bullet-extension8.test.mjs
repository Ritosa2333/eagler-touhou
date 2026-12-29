import {compileWasm, runWasm, ubsan, readReport} from '../wasm.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

test('original ETEX8 speed/angular acceleration preserves exact period boundary, normalization and polar motion',()=>{
 const report=readReport('bullet-extension8-fixtures.json');
 const output = compileWasm([path.join(import.meta.dirname, 'bullet-extension8.cpp')], [...ubsan]);const run = runWasm(output, [], report.cases.map(sample=>sample.input.join(' ')).join('\n')+'\n');assert.deepEqual(run.trim().split(/\r?\n/),report.cases.map(sample=>sample.expected.join(' ')));
});
