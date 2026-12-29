import {compileWasm, runWasm, ubsan, readReport} from '../wasm.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

test('original503/523/525 and501 combine authored offsets/absolute positions before real emission',()=>{
 const report=readReport('emitter-origin-fixtures.json');
 const output = compileWasm([path.join(import.meta.dirname, 'emitter-origin.cpp'), 'src/game/BulletRules.cpp'], [...ubsan]);
 const samples=[...report.cases.map(sample=>({line:[sample.opcode,...sample.input].join(' '),bits:sample.resultBits})),...report.origins.map(sample=>({line:`0 ${Number(sample.absolute)} 0`,bits:sample.resultBits}))];
 const run = runWasm(output, [], samples.map(sample=>sample.line).join('\n')+'\n');assert.deepEqual(run.trim().split(/\r?\n/),samples.map(sample=>sample.bits.join(' ')));
});
