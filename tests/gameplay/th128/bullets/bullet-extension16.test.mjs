import {assets, compileWasm, rawFiles, root, runWasm, ubsan, warnings, bulletSources, bits, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('type16 mode2 unit timer, deceleration, aimed restart and real sound boundary match original paths',()=>{
    const report=readReport('bullet-extension16-fixtures.json', 'bullet_extension16_probe.py');
    assert.equal(report.executable.sha256,report.executable.sha256After);
    const pack=state=>[Number((state.active&16)!==0),state.timer[0]|0,state.timer[1]|0,state.timer[2],state.period,state.limit,state.count,state.mode,state.angleMode,
        state.extensionSpeedBits,state.extensionAngleBits,state.speedBits,state.angleBits,...state.velocityBits].join(' ');
    const input=[],expected=[];
    for(const sample of report.initializationCases){input.push(['I',bits(sample.offset),bits(sample.speed),sample.period,sample.limit,sample.mode].join(' '));expected.push(pack(sample.stateAfter));}
    for(const sample of report.tickCases){input.push(['T',sample.time,sample.period,sample.limit,sample.count,bits(sample.speed),bits(sample.angle),bits(sample.offset),sample.sound].join(' '));expected.push(pack(sample.stateAfter));}
    const sound=report.updateSound;input.push(['T',sound.time,sound.period,sound.limit,sound.count,bits(sound.speed),bits(sound.angle),bits(sound.offset),sound.sound].join(' '));expected.push('sound 40');

    for(const sanitize of [false,true]){
        const output = compileWasm([path.join(import.meta.dirname, 'bullet-extension16.cpp'), 'src/game/BulletExtension16.cpp', 'src/game/BulletRules.cpp'], [...warnings, ...(sanitize?ubsan:[])]);
        const run = runWasm(output, [], input.join('\n')+'\n');
        assert.deepEqual(run.trim().split(/\r?\n/),expected);
    }
});
test('whole original pre-ANM update agrees with real host extension/motion ordering and both cooldown sites',()=>{
    const report=readReport('bullet-extension16-fixtures.json', 'bullet_extension16_probe.py');
    const output = compileWasm([path.join(import.meta.dirname, 'extension16-integrated.cpp'), ...bulletSources], [...warnings, ...ubsan, ...rawFiles]);

    const directory = assets();
    const input=report.integratedCases.map(sample=>[Number(sample.half),Number(sample.initialActive),sample.initialTime,sample.cooldown].join(' '));
    const expected=report.integratedCases.map(sample=>[...sample.positionBits,...sample.stateAfter.velocityBits,sample.lifeClockAfter,
        sample.cooldownAfter,sample.graceAfter,sample.stateAfter.timer[1],sample.stateAfter.active].join(' '));
    const run = runWasm(output, [path.join(root,'local/runtime/bullet-profile-8.bin'), path.join(directory,'raw/bullet.anm')], input.join('\n')+'\n');
    assert.deepEqual(run.trim().split(/\r?\n/),expected);
});
