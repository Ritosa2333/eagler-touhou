import {compileWasm, runWasm, ubsan, warnings, stageSources, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('421 overrides only the authored timeout target and schedules it through real phase reset',()=>{
 const report=readReport('phase-timeout-override-fixtures.json');
 for(const sample of report.cases){assert.equal(sample.records[sample.slot][3],sample.stringPointer);assert.ok(sample.records.every((words,index)=>words.every((value,word)=>value===(index===sample.slot&&word===3?sample.stringPointer:0xa5a5a5a5))));}
 const output = compileWasm([path.join(import.meta.dirname, 'phase-timeout-override.cpp'), ...stageSources], [...warnings, '-fexceptions', ...ubsan, '-sALLOW_MEMORY_GROWTH=1']);
 runWasm(output);
});
