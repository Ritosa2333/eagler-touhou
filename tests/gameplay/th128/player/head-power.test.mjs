import {compileWasm, runWasm, ubsan, warnings, bits, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('head percent matches original position, thresholds, style7 color and scale',()=>{
 const report=readReport('head-power-fixtures.json');
 assert.deepEqual(report.glyphCases.map(sample=>sample.sprite),[258,259,260,261,262,263,264,265,266,267,269]);

 const input=report.cases.map(({input})=>[input.power,input.held,input.x,input.y].join(' ')).join('\n')+'\n';
 const expected=report.cases.map(({after})=>[after.percent,after.color,bits(after.scale),bits(after.x),bits(after.y)].join(' '));
 const output = compileWasm([path.join(import.meta.dirname, 'head-power-vectors.cpp'), 'src/game/HeadPower.cpp'], [...warnings, ...ubsan]);
 const run = runWasm(output, [], input);
 assert.deepEqual(run.trim().split(/\r?\n/),expected);
});
