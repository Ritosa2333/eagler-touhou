import {assets, compileWasm, rawFiles, runWasm, ubsan, warnings, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('actual MBoss189 child trees retain original tail/cached-next order and shared authored state',()=>{
    const report = readReport('enemy-child-fixtures.json', 'enemy_child_probe.py');
    assert.equal(report.executable.sha256,report.executable.sha256After);assert.equal(report.allocationExecuted,false);

    assert.equal(report.requestCases.length,3);assert.equal(report.linkCases.length,2);

    const directory = assets();
    for(const sanitize of [false,true]){
        const output = compileWasm([path.join(import.meta.dirname, 'enemy-children.cpp'), 'src/game/EnemyVisuals.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp'], [...warnings, '-fexceptions', '-sDISABLE_EXCEPTION_CATCHING=0', ...(sanitize?ubsan:[]), ...rawFiles]);
        const run = runWasm(output, [path.join(directory,'raw/bullet.anm'), path.join(directory,'raw/enemy.anm'), path.join(directory,'raw/ascii.anm')]);
        assert.match(run,/actual189 children match global Scene order/);
    }
});
