import {compileWasm, runWasm, ubsan, warnings, stageSources, bits, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('complete original416030 combined quantization, velocity, clamp and absolute rebuild match every word',()=>{
  const report = readReport('enemy-clamp-fixtures.json', 'enemy_clamp_probe.py');
  assert.equal(report.executable.sha256,report.executable.sha256After);assert.equal(report.apiReturnsAssigned,false);

  const input=report.combineCases.map(({input})=>[input.flags,...input.absolute.map(bits),...input.relative.map(bits),...input.combined.map(bits),...input.area.map(bits)].join(' ')).join('\n')+'\n';
  const expected=report.combineCases.map(({after})=>[...after.combined,...after.velocity,...after.absolute].join(' '));
  for(const sanitize of [false,true]){
    const output = compileWasm([path.join(import.meta.dirname, 'enemy-clamp-vectors.cpp'), 'src/game/EnemyRules.cpp'], [...warnings, ...(sanitize?ubsan:[])]);
    const run = runWasm(output, [], input);
    assert.deepEqual(run.trim().split(/\r?\n/).map(line=>line.trim()),expected);
  }
});
test('authored404 clamps after real movement/combine, keeps constructor guard and does not bypass transform flags',()=>{
  const output = compileWasm([path.join(import.meta.dirname, 'enemy-clamp-world.cpp'), ...stageSources], ['-fexceptions', ...ubsan, '-sALLOW_MEMORY_GROWTH=1']);
  const run = runWasm(output);
  assert.match(run,/actual404 registration/);
});
