import {assets, compileWasm, rawFiles, root, runWasm, ubsan, warnings, bulletSources, bits, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('type4 init and real vector acceleration/atan2/sqrt semantics match original complete helper returns',()=>{
    const report=readReport('bullet-extension4-fixtures.json', 'bullet_extension4_probe.py');
    assert.equal(report.executable.sha256,report.executable.sha256After);
    const input=[],expected=[];
    for(const sample of report.initializationCases){const state=sample.stateAfter;
        input.push(['I',bits(sample.acceleration),bits(sample.direction),sample.period].join(' '));
        expected.push([Number((state.active&4)!==0),state.timer[1],state.period,...state.accelerationBits,...state.vectorBits].join(' '));}
    for(const sample of report.tickCases){const state=sample.stateAfter;
        input.push(['T',sample.time,sample.period,bits(sample.acceleration),bits(sample.direction),bits(sample.speed),...sample.velocity.map(bits)].join(' '));
        expected.push([sample.helperReturn,Number((state.active&4)!==0),state.timer[0]|0,state.timer[1],state.timer[2],state.speedBits,state.angleBits,...state.velocityBits].join(' '));}

    for(const sanitize of [false,true]){
        const output = compileWasm([path.join(import.meta.dirname, 'bullet-extension4.cpp'), 'src/game/BulletExtension4.cpp', 'src/game/BulletRules.cpp'], [...warnings, ...(sanitize?ubsan:[])]);
        const run = runWasm(output, [], input.join('\n')+'\n');
        assert.deepEqual(run.trim().split(/\r?\n/),expected);
    }
});
test('whole original pre-ANM type4 acceleration and half/full movement match actual host composition',()=>{
    const report=readReport('bullet-extension4-fixtures.json', 'bullet_extension4_probe.py');
    const output = compileWasm([path.join(import.meta.dirname, 'extension16-integrated.cpp'), ...bulletSources], [...warnings, ...ubsan, ...rawFiles]);

    const directory = assets();
    const input=report.integratedCases.map(sample=>[Number(sample.half),Number(sample.initialActive),sample.initialTime,sample.cooldown].join(' '));
    const expected=report.integratedCases.map(sample=>[...sample.positionBits,...sample.stateAfter.velocityBits,sample.lifeClockAfter,
        sample.cooldownAfter,sample.graceAfter,sample.stateAfter.timer[1],sample.stateAfter.active].join(' '));
    const run = runWasm(output, [path.join(root,'local/runtime/bullet-profile-8.bin'), path.join(directory,'raw/bullet.anm'), '4'], input.join('\n')+'\n');
    assert.deepEqual(run.trim().split(/\r?\n/),expected);
});
