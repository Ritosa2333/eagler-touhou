import {compileWasm, runWasm, ubsan, warnings, bits, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('damage field birth, pool cursor, growth, circle queries and scoring match original bytes in WASM and UBSan',()=>{
    const report = readReport('damage-field-fixtures.json', 'damage_field_probe.py');
    assert.equal(report.executable.sha256,report.executable.sha256After);
    assert.equal(report.windowsGameProcessLaunched,false);

    const input=[],expected=[];
    for(const sample of report.birthCases){input.push(`B ${sample.duration}`);expected.push(sample.memory.slot.after);}
    for(const sample of report.tailCases){input.push(`T ${sample.memory.slot.before}`);expected.push(sample.memory.slot.after);}
    for(const sample of report.motionCases){input.push(`M ${sample.memory.slot.before}`);expected.push(sample.memory.slot.after);}
    for(const sample of report.queryCases){
        input.push(`Q ${sample.sourceBefore} ${sample.position.map(bits).join(' ')} ${sample.memory.score.beforeI32}`);
        expected.push(`${sample.damage} ${sample.outFlagAfter} ${sample.scoreAfter} ${sample.sourceAfter}`);
    }
    for(const sample of report.poolBirthCases){
        input.push(`P ${sample.cursorBefore} ${Number(sample.full)} ${sample.occupied.length} ${sample.occupied.join(' ')}`);
        expected.push(`${sample.selectedSlot} ${sample.cursorAfter} ${sample.selectedAfter}`);
    }
    for(const [shots,sources,score,damage,next] of [[260,0,0,160,2],[260,150,0,310,4],[260,2500,0,2000,21],
        [0,0,100,0,100],[1,0,0,1,1],[26,0,0,26,1],[160,1900,999999998,2000,999999999]]){
        input.push(`F ${shots} ${sources} ${score}`);expected.push(`${damage} ${next}`);
    }

    for(const sanitize of [false,true]){
        const output = compileWasm([path.join(import.meta.dirname, 'damage-field.cpp'), 'src/game/DamageFieldPool.cpp'], [...warnings, '-fno-exceptions', ...(sanitize?ubsan:[])]);
        const run = runWasm(output, [], input.join('\n')+'\n');
        assert.deepEqual(run.trim().split(/\r?\n/),expected);
    }
});
