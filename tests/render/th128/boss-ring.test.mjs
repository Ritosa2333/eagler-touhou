import {compileWasm, runWasm, ubsan, warnings, bits, readReport} from '../../gameplay/th128/wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('524 native radius feeds actual typed4 births and ETEX1 burst-speed lifecycle instead of an ignored emitter store',()=>{
 const report=readReport('boss-ring-fixtures.json');
 const output = compileWasm([path.join(import.meta.dirname, 'boss-ring.cpp'), 'src/game/BulletRules.cpp', 'src/game/BulletExtension1.cpp'], [...warnings, ...ubsan]);
 const input=[],expected=[];
 for(const sample of report.geometry){input.push(['G',bits(sample.angle),bits(sample.radius)].join(' '));expected.push([...sample.positionBits,...sample.velocityBits].join(' '));}
 for(const sample of report.extension1Steps){input.push(['T',sample.time,bits(sample.angle)].join(' '));const state=sample.after;
  expected.push([Number((state.active&1)!==0),state.timer[0]|0,state.timer[1]|0,state.timer[2],...state.velocityBits].join(' '));}
 const run = runWasm(output, [], input.join('\n')+'\n');assert.deepEqual(run.trim().split(/\r?\n/),expected);
});
