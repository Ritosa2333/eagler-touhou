import {assets, compileWasm, rawFiles, research, runWasm, ubsan, warnings, readReport} from '../../gameplay/th128/wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

test('TH128 original circular Boss HP, warning VM and exact phase countdown use original assets and CPU fixtures',()=>{
  const evidence=readReport('boss-hud-fixtures.json');
  assert.equal(evidence.apiReturnsAssigned,false);
  assert.equal(createHash('sha256').update(fs.readFileSync(path.join(research,'boss_hud_probe.py'))).digest('hex'),evidence.generatorSha256);
  const output = compileWasm([path.join(import.meta.dirname, 'boss-hud.cpp'), 'src/game/BossHud.cpp', 'src/game/RingGeometry.cpp', 'src/game/EnemyPhaseRules.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

  const directory = assets();
  const cases=[];const expected=[];
  for(const sample of evidence.fillCases){cases.push(`F ${sample.input.join(' ')}`);expected.push(`${sample.fillBits} ${sample.targetBits}`);}
  for(const sample of evidence.timerCases){cases.push(`T ${sample.input.map(value=>typeof value==='boolean'?Number(value):value).join(' ')}`);expected.push(`${sample.irq} ${sample.sound}`);}
  for(const sample of evidence.markerCases){cases.push(`M ${sample.angle}`);expected.push(sample.positionBits.join(' '));}
  for(const sample of evidence.ringCases){cases.push(`R ${sample.input.join(' ')}`);expected.push(sample.vertices.flat().join(' '));}
  const run = runWasm(output, [path.join(directory,'raw/front.anm')], cases.join('\n')+'\n');

  const lines=run.trim().split(/\r?\n/);assert.equal(lines.pop(),'original Boss HUD lifecycle and frame countdown passed');
  assert.deepEqual(lines,expected);
});
