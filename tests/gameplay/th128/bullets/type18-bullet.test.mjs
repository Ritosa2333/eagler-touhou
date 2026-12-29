import {assets, compileWasm, rawFiles, research, root, runWasm, temporary, ubsan, warnings, bits, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

for(const selectedType of [18,20])test(`typed${selectedType} profile, native spawn/update and actual animation lifecycles preserve original resources`,()=>{
    const report=JSON.parse(fs.readFileSync(path.join(root,`local/research/type${selectedType}-bullet-fixtures.json`)));
    const mode=readReport('mode2-emission-fixtures.json');
    assert.equal(report.executable.sha256,report.executable.sha256After);
    const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
    assert.equal(hash(fs.readFileSync(path.join(research,'type18_bullet_probe.py'))),report.generatorSha256);
    const selectedProfile=selectedType===20?report.profile:mode.profile;
    const profile=Buffer.from(selectedProfile.bytes,'hex');assert.equal(hash(profile),selectedProfile.sha256);
    const profilePath=temporary(`type${selectedType}-profile.bin`);fs.writeFileSync(profilePath,profile);
    const input=[],expected=[],categories=['NeedsAnimation','NeedsCollision','NeedsExtension','Removed'];
    for(const sample of report.spawnCases){
        input.push(`S ${sample.color} ${sample.extension} ${sample.flagsBefore}`);const state=sample.state;
        expected.push([state.flags,state.motionState,state.animationInterrupt,state.extensionIndex,state.profileValue,
            ...state.sizeBits.slice(0,1),state.sizeBits[2],...state.positionBits,...state.velocityBits].join(' '));
    }
    for(const sample of report.tickCases){
        const state=sample.input,next=sample.next;
        input.push(['T',state.type,state.motionState,state.age,state.lifeClock,bits(state.lifeTime),state.integer0,state.flags,
            state.activeExtensions,state.grace,state.cooldown,Number(state.hasSprite),bits(state.spriteWidth),bits(state.spriteHeight),
            bits(state.clock),Number(state.extensionListEmpty),...state.positionBits,...state.velocityBits].join(' '));
        expected.push([categories.indexOf(sample.continuation),sample.boundary,sample.previousLifeClock,next.motionState,next.lifeClock,
            bits(next.lifeTime),next.flags,next.grace,next.cooldown,...next.positionBits,...next.velocityBits].join(' '));
    }
    const output = compileWasm([path.join(import.meta.dirname, 'type18-bullet.cpp'), 'src/game/BulletManager.cpp', 'src/game/BulletRules.cpp', 'src/game/BulletTickRules.cpp', 'src/game/BulletVisuals.cpp', 'src/game/CancellationEffects.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

    const raw = assets();
    const run = runWasm(output, [profilePath, path.join(raw,'raw/bullet.anm'), ...(selectedType===20?['20']:[])], input.join('\n')+'\n');
    assert.deepEqual(run.trim().split(/\r?\n/),expected);
});
