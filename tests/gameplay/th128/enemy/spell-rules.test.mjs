import {compileWasm, runWasm, ubsan, readReport} from '../wasm.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

test('original first-stage spell start flags, bonus basis and300-frame decay match native prefixes',()=>{
 const report=readReport('spell-rules-fixtures.json');
 const output = compileWasm([path.join(import.meta.dirname, 'spell-rules.cpp')], [...ubsan]);
 const samples=[...report.starts.map(sample=>({line:`S ${sample.mode}`,expected:`${sample.flags} ${sample.age} ${sample.id}`})),...report.bonuses.map(sample=>({line:`B ${sample.difficulty}`,expected:String(sample.bonus)})),...report.ticks.map(sample=>({line:`T ${sample.input.join(' ')}`,expected:`${sample.ageAfter} ${sample.bonusAfter}`}))];const run = runWasm(output, [], samples.map(sample=>sample.line).join('\n')+'\n');assert.deepEqual(run.trim().split(/\r?\n/),samples.map(sample=>sample.expected));
});
