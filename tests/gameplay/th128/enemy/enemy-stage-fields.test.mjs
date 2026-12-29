import {compileWasm, runWasm, warnings, stageSources, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('452 layer offset is consumer-wired and 529 stays a bounded original callback clear',()=>{
  const report = readReport('enemy-stage-fields-fixtures.json', 'enemy_stage_fields_probe.py');
  assert.equal(report.schema,'th128-enemy-stage-fields/1');
  assert.equal(report.executable.sha256,report.executable.sha256After);

  assert.deepEqual(report.dispatch['452'],{index:92,handler:'0x41894e'});
  assert.deepEqual(report.dispatch['529'],{index:128,handler:'0x41a286'});
  assert.equal(report.table4b1e54[0],0);
  assert.equal(report.table4b1e54[2],0x41e860);
  assert.equal(report.table4b1e54[3],0x41e9b0);
  assert.equal(report.collisionRadius4a6820,9216);
  const stored=Object.fromEntries(report.cases.map(item=>[`${item.opcode}:${item.argument}`,item]));
  assert.equal(stored['452:2'].field238,2);
  assert.equal(stored['452:-3'].field238,-3);
  for(const selector of [0,2,3,40,100])assert.notEqual(stored[`529:${selector}`].field3fa0,'0xa5a5a5a5');
  assert.equal(stored['529:0'].field3fa0,'0x00000000');
  assert.equal(stored['529:2'].field3fa0,'0x0041e860');
  assert.equal(stored['529:3'].field3fa0,'0x0041e9b0');
  assert.equal(stored['529:2'].field3fa4,0);
  assert.equal(stored['529:100'].field3fa0,'0x7fffffff');
  assert.ok(report.fieldScan['0x238'].some(item=>item[0]==='0x00418957'));
  assert.ok(report.fieldScan['0x238'].some(item=>item[0]==='0x00418de1'));
  assert.ok(report.fieldScan['0x3fa0'].some(item=>item[0]==='0x004164ee'));
  const output = compileWasm([path.join(import.meta.dirname, 'enemy-stage-fields.cpp'), ...stageSources], [...warnings, '-fexceptions', '-sALLOW_MEMORY_GROWTH=1']);
  const run = runWasm(output);
  assert.match(run,/PASS 452 layer offset consumer and bounded 529 clear selector/);
});
