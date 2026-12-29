import {compileWasm, runWasm, ubsan, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('original mask-area bonus and bounded raw score match native conversion/branches',()=>{
 const report=readReport('freeze-bonus-fixtures.json');
 const output = compileWasm([path.join(import.meta.dirname, 'freeze-accounting.cpp'), 'src/game/FreezeAccounting.cpp'], [...ubsan]);

 const input=report.cases.map(sample=>[sample.input.pixels,sample.input.score].join(' ')).join('\n')+'\n';
 const run = runWasm(output, [], input);
 const actual=run.trim().split(/\r?\n/).map(line=>line.split(' ').map(Number));
 assert.equal(actual.length,report.cases.length);actual.forEach(([percent,bonus,score],index)=>{
  assert.equal(percent,report.cases[index].percent);assert.equal(bonus,report.cases[index].bonus);assert.equal(score,report.cases[index].score);
 });
});
