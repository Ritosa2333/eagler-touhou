import {assets, compileWasm, rawFiles, runWasm, ubsan, warnings, bits, readReport} from '../../gameplay/th128/wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('ANM82 directional flag and draw-time half-pi normalization match original byte stores',()=>{
    const report = readReport('bullet-draw-rotation-fixtures.json', 'bullet_draw_rotation_probe.py');
    assert.equal(report.executable.sha256,report.executable.sha256After);

    const input=report.cases.map(sample=>[bits(sample.angle),bits(.25),sample.enabled?0x40000000:0].join(' '));
    const output = compileWasm([path.join(import.meta.dirname, 'bullet-draw-rotation.cpp'), 'src/game/BulletRules.cpp', 'src/animation/AnmLogic.cpp'], [...warnings, ...ubsan, ...rawFiles]);

    const directory = assets();
    const run = runWasm(output, [path.join(directory,'raw/bullet.anm')], input.join('\n')+'\n');
    assert.deepEqual(run.trim().split(/\r?\n/),report.cases.map(sample=>String(sample.rotationBits)));
});
