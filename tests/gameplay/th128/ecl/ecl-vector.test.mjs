import {compileWasm, runWasm, ubsan, bits, readReport} from '../wasm.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

test('ECL81 polar and86 squared-distance preserve original normalization, local stores and float bits',()=>{
 const report = readReport('ecl-vector-fixtures.json', 'ecl_vector_probe.py');
 const output = compileWasm([path.join(import.meta.dirname, 'ecl-vector.cpp'), 'src/ecl/EclVm.cpp', 'src/ecl/EclProgram.cpp'], ['-fexceptions', ...ubsan]);

 const run = runWasm(output, [], report.cases.map(sample=>[sample.opcode,...sample.input.map(bits)].join(' ')).join('\n')+'\n');assert.deepEqual(run.trim().split(/\r?\n/),report.cases.map(sample=>sample.outputBits.join(' ')));
});
