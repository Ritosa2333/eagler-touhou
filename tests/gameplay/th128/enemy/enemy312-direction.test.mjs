import {compileWasm, runWasm, ubsan, warnings, bits, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('actual312 direction keeps area/player branch thresholds, near-vertical avoidance and exact2/3 RNG calls',()=>{
  const report = readReport('enemy-move312-fixtures.json', 'enemy_move312_probe.py');
  assert.equal(report.executable.sha256,report.executable.sha256After);assert.equal(report.apiReturnsAssigned,false);

  const input=report.initializationCases.map(({input})=>[input.seed,input.randomCalls,bits(input.position[0]),bits(input.position[1]),
    bits(input.playerX),...input.area.map(bits)].join(' ')).join('\n')+'\n';
  const expected=report.initializationCases.map(({after})=>[bits(after.angle),after.seed,after.randomCalls].join(' '));

  for(const sanitize of [false,true]){
    const output = compileWasm([path.join(import.meta.dirname, 'enemy312-direction-vectors.cpp'), 'src/game/EnemyRandomMovement.cpp', 'src/game/EnemyRules.cpp'], [...warnings, ...(sanitize?ubsan:[])]);
    const run = runWasm(output, [], input);
    assert.deepEqual(run.trim().split(/\r?\n/),expected);
  }
});
