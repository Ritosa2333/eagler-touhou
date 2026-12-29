import {compileWasm, runWasm, ubsan, warnings, bits, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import {createHash} from 'node:crypto';

test('aim2/3 ring angles, separately rounded layers and velocities match original geometry prefixes',()=>{
    const report=readReport('mode2-emission-fixtures.json', 'mode2_emission_probe.py');
    assert.equal(report.executable.sha256,report.executable.sha256After);
    assert.equal(report.windowsGameProcessLaunched,false);
    const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
    for(const code of Object.values(report.code))assert.equal(hash(Buffer.from(code.bytes,'hex')),code.sha256);
    const input=[],expected=[];
    for(const sample of report.geometryCases){
        const emitter=sample.input.emitter;
        input.push([emitter.count,emitter.layers,emitter.aimMode,sample.input.bulletIndex,sample.input.layerIndex,
            ...[emitter.angle,emitter.spacing,emitter.speed,emitter.endSpeed,sample.input.aimAngle].map(bits)].join(' '));
        expected.push(['rawAngle','angle','speed','velocityX','velocityY'].map(name=>sample.geometryBits[name]).join(' '));
    }

    for(const sanitize of [false,true]){
        const output = compileWasm([path.join(import.meta.dirname, 'mode2-emission.cpp'), 'src/game/BulletRules.cpp'], [...warnings, '-fno-exceptions', ...(sanitize?ubsan:[])]);
        const run = runWasm(output, [], input.join('\n')+'\n');
        assert.deepEqual(run.trim().split(/\r?\n/).map(line=>line.trim()),expected);
    }
});
