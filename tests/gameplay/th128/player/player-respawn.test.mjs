import {compileWasm, runWasm, ubsan, warnings, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('respawn entry and post-field pending control interrupts match original instruction fixtures',()=>{
    const report = readReport('player-respawn-fixtures.json', 'player_respawn_probe.py');
    assert.equal(report.executable.sha256,report.executable.sha256After);

    const input=[],expected=[];
    for(const sample of report.entryCases){
        const radius=report.radiusCases.find(value=>value.elapsed===sample.elapsed)?.radiusBits;
        if(sample.elapsed<30&&!Number.isInteger(radius))continue;
        input.push(`E ${sample.elapsed}`);
        expected.push(`${sample.rawVertical} ${Buffer.from(sample.memory.pixelVertical.after,'hex').readUInt32LE()} ${sample.elapsed<30?radius:0}`);
    }
    for(const sample of report.controlCases){input.push(`C ${sample.selector} ${sample.value}`);expected.push(`2 ${sample.pendingInterrupts.join(' ')}`);}
    input.push('X');expected.push('boundary');
    const output = compileWasm([path.join(import.meta.dirname, 'player-respawn.cpp'), 'src/game/PlayerRespawnRules.cpp'], [...warnings, '-fno-exceptions', ...ubsan]);
    const run = runWasm(output, [], input.join('\n')+'\n');
    assert.deepEqual(run.trim().split(/\r?\n/),expected);
});
