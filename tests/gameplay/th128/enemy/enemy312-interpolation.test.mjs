import {compileWasm, runWasm, ubsan, warnings, bits, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('original312 pair setup does not prematurely change polar values, mode4 easing retains exact float stores',()=>{
  const report=readReport('enemy-move312-fixtures.json'),input=[],expected=[];
  for(const sample of report.initializationCases){
    const value=sample.after,track=value.trackWords;
    input.push(['I',sample.input.duration,sample.input.mode,0,bits(value.angle),bits(sample.input.speed)].join(' '));
    expected.push([track[0],track[1],track[2],track[3],track[8]|0,track[9],track[10],track[13],track[14],value.modeFlags,bits(.5),bits(1)].join(' '));
  }
  for(const sample of report.stepCases){
    const value=sample.after,track=value.trackWords;
    input.push(['T',sample.input.duration,sample.input.mode,sample.input.elapsed,bits(sample.input.angle),bits(sample.input.speed)].join(' '));
    expected.push([value.angleBits,value.speedBits,track[8]|0,track[9],track[10],track[13],track[14]].join(' '));
  }

  for(const sanitize of [false,true]){
    const output = compileWasm([path.join(import.meta.dirname, 'enemy312-interpolation-vectors.cpp'), 'src/game/EnemyRandomMovement.cpp', 'src/game/EnemyRules.cpp'], [...warnings, ...(sanitize?ubsan:[])]);
    const run = runWasm(output, [], input.join('\n')+'\n');
    assert.deepEqual(run.trim().split(/\r?\n/),expected);
  }
});
