import {compileWasm, runWasm, ubsan, warnings, bits, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('ordinary item motion and exact player-contact bounds match original byte prefixes in WASM and UBSan',()=>{
    const report = readReport('item-fixtures.json', 'item_probe.py');
    assert.equal(report.executable.sha256,report.executable.sha256After);
    assert.equal(report.windowsGameProcessLaunched,false);

    const input=[],expected=[];
    for(const sample of report.tickCases){
        input.push(['M',...sample.position.map(bits),...sample.velocity.map(bits),sample.playerState,bits(sample.playerY)].join(' '));
        const image=Buffer.from(sample.memory.item.after,'hex');
        expected.push([sample.stop.address==='0x0042872c'?1:0,...Array.from({length:6},(_,index)=>image.readUInt32LE(0x9d4+index*4))].join(' '));
    }
    for(const sample of report.contactCases){
        input.push(['C',...sample.position.map(bits),Number(sample.focused)].join(' '));
        expected.push(sample.stop.address==='0x00428b52'?'1':sample.stop.address==='0x00428f92'?'2':'0');
    }
    for(const sample of report.pointCases){
        input.push(['P',sample.value,bits(sample.playerY),sample.state].join(' '));expected.push(String(sample.reward));
    }

    for(const sanitize of [false,true]){
        const output = compileWasm([path.join(import.meta.dirname, 'item-rules.cpp'), 'src/game/ItemRules.cpp'], [...warnings, '-fno-exceptions', ...(sanitize?ubsan:[])]);
        const run = runWasm(output, [], input.join('\n')+'\n');
        assert.deepEqual(run.trim().split(/\r?\n/),expected);
    }
});
