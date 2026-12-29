import {compileWasm, runWasm, ubsan, warnings, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('portable actual-shot motion adapter matches every recorded native normalizer and FSINCOS result',()=>{
  const report=readReport('player-shot-birth-fixtures.json');
  const cases=report.motionCases;
  assert.equal(cases.length,114);
  const inputLines=cases.map(sample=>{
    const raw=Buffer.from(sample.rawRecord,'hex');return `${raw.readUInt32LE(0x14)} ${raw.readUInt32LE(0x18)}`;
  });
  const expected=cases.map(sample=>[sample.next.angleBits,...sample.next.velocityBits].join(' '));
  const bounds=readReport('player-shot-tick-fixtures.json');
  for(const sample of bounds.rotatedBoundsCases){
    inputLines.push(`${sample.rotationBits} 1065353216`);
    expected.push([sample.rotationBits,...sample.basisEvidence.cosineSineBits,0].join(' '));
  }
  const input=inputLines.join('\n')+'\n';
  const output = compileWasm([path.join(import.meta.dirname, 'player-shot-motion.cpp'), 'src/game/PlayerShotMotion.cpp', 'src/game/EnemyRules.cpp'], [...warnings, ...ubsan]);
  const run = runWasm(output, [], input);

  assert.deepEqual(run.trim().split(/\r?\n/),expected);
});
