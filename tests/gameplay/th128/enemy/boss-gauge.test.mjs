import {compileWasm, research, root, runWasm, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

test('actual427 normalizes authored health into genuine per-boss gauge fields',()=>{
    const file=path.join(root,'local/research/boss-gauge-fixtures.json');assert.ok(fs.existsSync(file),'original427 evidence is missing');
    const report=JSON.parse(fs.readFileSync(file));assert.equal(report.executable.sha256,report.executable.sha256After);
    assert.equal(createHash('sha256').update(fs.readFileSync(path.join(research,'boss_gauge_probe.py'))).digest('hex'),report.generatorSha256);
    const input=report.cases.map(({input:value})=>[value.maximum,value.boss,value.slot,value.life,value.color>>>0].join(' '));
    const expected=report.cases.map(({after})=>[after.ratioBits,after.color].join(' '));

    for(const sanitize of [false,true]){
        const output = compileWasm([path.join(import.meta.dirname, 'boss-gauge.cpp'), 'src/game/EnemyRules.cpp'], [...warnings, ...(sanitize?ubsan:[])]);
        const run = runWasm(output, [], input.join('\n')+'\n');
        assert.deepEqual(run.trim().split(/\r?\n/),expected);
    }
});
