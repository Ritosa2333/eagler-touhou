import {compileWasm, runWasm, ubsan, warnings, stageSources, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('original420 query checks only actual first-three owning boss words',()=>{
  const report = readReport('boss-wait-fixtures.json', 'boss_wait_probe.py');
  assert.equal(report.executable.sha256,report.executable.sha256After);assert.equal(report.hostCallExecutedInCoreTail,false);

  const input=report.handlerCases.map(sample=>sample.owners.join(' ')).join('\n')+'\n';
  const expected=report.handlerCases.map(sample=>String(Number(sample.result===-1)));
  for(const sanitize of [false,true]){
    const output = compileWasm([path.join(import.meta.dirname, 'boss-wait-vectors.cpp'), 'src/game/EnemyRules.cpp'], [...warnings, ...(sanitize?ubsan:[])]);
    const run = runWasm(output, [], input);
    assert.deepEqual(run.trim().split(/\r?\n/),expected);
  }
});
test('real412-driven boss wait holds root only and resumes after owner cancellation',()=>{
  const output = compileWasm([path.join(import.meta.dirname, 'boss-wait-world.cpp'), ...stageSources], ['-fexceptions', ...ubsan, '-sALLOW_MEMORY_GROWTH=1']);
  const run = runWasm(output);
  assert.match(run,/actual412 boss ownership gates420/);
});
