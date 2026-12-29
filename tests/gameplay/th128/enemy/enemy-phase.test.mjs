import {compileWasm, runWasm, ubsan, warnings, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

const signed=value=>value|0;
test('414 registration and full phase health/time decisions match complete original instruction returns',()=>{
    const report = readReport('enemy-phase-fixtures.json', 'enemy_phase_probe.py');
    assert.equal(report.executable.sha256,report.executable.sha256After);

    const input=[],expected=[];
    for(const sample of report.registrationCases){input.push(['R',sample.input.slot,sample.input.threshold,sample.input.limit,
        ...sample.before.records.flatMap(record=>[signed(record[0]),signed(record[1]),record[2],record[3]])].join(' '));
        expected.push(sample.after.records.flat().join(' '));}
    for(const sample of report.queryCases){const before=sample.before,after=sample.after;
        input.push(['Q',before.life,before.remaining,before.threshold,signed(before.timer[0]),signed(before.timer[1]),...before.timer.slice(2),before.flags,
            ...before.records.flatMap(record=>[signed(record[0]),signed(record[1]),record[2],record[3]]),0xa5a5a5a5,0xa5a5a5a5,
            sample.input.spellFlags,30,0,1,9].join(' '));
        expected.push([sample.target,after.life,after.remaining,after.threshold,signed(after.timer[0]),signed(after.timer[1]),...after.timer.slice(2),after.flags,
            ...after.records.flat(),...sample.hudCountdown,sample.spellFlagsAfter,sample.spell80After,sample.managerWord18].join(' '));}

    for(const sanitize of [false,true]){
        const output = compileWasm([path.join(import.meta.dirname, 'enemy-phase.cpp'), 'src/game/EnemyPhaseRules.cpp'], [...warnings, ...(sanitize?ubsan:[])]);
        const run = runWasm(output, [], input.join('\n')+'\n');
        assert.deepEqual(run.trim().split(/\r?\n/),expected);
    }
});
