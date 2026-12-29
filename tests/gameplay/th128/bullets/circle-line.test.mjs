import {compileWasm, runWasm, ubsan, readReport} from '../wasm.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

test('original mode17 level-up line vertices match original CPU buffers bit for bit',()=>{
 const report=readReport('circle-line-fixtures.json');
 const output = compileWasm([path.join(import.meta.dirname, 'circle-line.cpp'), 'src/game/CircleFan.cpp'], [...ubsan]);const run = runWasm(output, [], report.cases.map(sample=>sample.input.join(' ')).join('\n')+'\n');assert.deepEqual(run.trim().split(/\r?\n/),report.cases.map(sample=>sample.vertices.flat().join(' ')));
});
