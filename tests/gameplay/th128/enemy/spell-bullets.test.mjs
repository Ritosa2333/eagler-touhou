import {assets, compileWasm, rawFiles, runWasm, temporary, ubsan, readReport} from '../wasm.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('original23/29 spell bullet tables, birth fields, motion dispatch and real ANMs are not substituted',()=>{
 const report=readReport('spell-bullet-fixtures.json');
 const output = compileWasm([path.join(import.meta.dirname, 'spell-bullets.cpp'), 'src/game/BulletManager.cpp', 'src/game/BulletVisuals.cpp', 'src/game/BulletRules.cpp', 'src/game/BulletTickRules.cpp', 'src/animation/AnmLogic.cpp'], [...ubsan, ...rawFiles]);
 const directory = assets();const categories=['NeedsAnimation','NeedsCollision','NeedsExtension','Removed'];
 for(const entry of report.types){const file=temporary(`profile-spell-${entry.type}.bin`);fs.writeFileSync(file,Buffer.from(entry.profile.hex,'hex'));const state=entry.spawn.state,expected=[[state.flags,state.motionState,state.animationInterrupt,state.extensionIndex,state.profileValue,state.sizeBits[0],state.sizeBits[2],...state.positionBits,...state.velocityBits].join(' '),...entry.ticks.map(sample=>[categories.indexOf(sample.continuation),sample.next.motionState,sample.next.flags].join(' '))];
 const run = runWasm(output, [String(entry.type), file, path.join(directory,'raw/bullet.anm')], entry.ticks.map(sample=>[sample.input.motionState,sample.input.age,sample.input.flags].join(' ')).join('\n')+'\n');assert.deepEqual(run.trim().split(/\r?\n/),expected);}
});
