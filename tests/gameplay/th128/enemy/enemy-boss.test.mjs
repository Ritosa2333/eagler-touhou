import {compileWasm, research, root, runWasm, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

test('boss412 slot ownership and411 signed life stores match complete original handler paths',()=>{
    const file=path.join(root,'local/research/enemy-boss-fixtures.json');
    assert.ok(fs.existsSync(file),'original boss binding/life fixture is missing');
    const report=JSON.parse(fs.readFileSync(file));
    assert.equal(report.executable.sha256,report.executable.sha256After);
    assert.equal(createHash('sha256').update(fs.readFileSync(path.join(research,'enemy_boss_probe.py'))).digest('hex'),report.generatorSha256);
    const input=[],expected=[];
    for(const sample of report.bindingCases){const before=sample.input,after=sample.after;
        input.push(['B',before.flags,before.retainedSlot,before.slot,before.managerFlags,...before.owners].join(' '));
        expected.push([after.flags,after.retainedSlot,after.managerFlags,...after.owners].join(' '));}
    for(const sample of report.lifeCases){const before=sample.input,after=sample.after;
        input.push(['L',before.flags,before.life,...before.lifeWords].join(' '));
        expected.push([after.flags,...after.lifeWords].join(' '));}

    for(const sanitize of [false,true]){
        const output = compileWasm([path.join(import.meta.dirname, 'enemy-boss.cpp'), 'src/game/EnemyRules.cpp'], [...warnings, ...(sanitize?ubsan:[])]);
        const run = runWasm(output, [], input.join('\n')+'\n');
        assert.deepEqual(run.trim().split(/\r?\n/),expected);
    }
});
