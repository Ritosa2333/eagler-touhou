import {compileWasm, research, root, runWasm, ubsan, warnings} from '../../gameplay/th128/wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

test('actual111 mode flags and original control/IRQ gate preserve paused VM state',()=>{
    const file=path.join(root,'local/research/anm-update-gate-fixtures.json');
    assert.ok(fs.existsSync(file),'original ANM111 control gate fixture is missing');
    const report=JSON.parse(fs.readFileSync(file));assert.equal(report.executable.sha256,report.executable.sha256After);
    assert.equal(createHash('sha256').update(fs.readFileSync(path.join(research,'anm_update_gate_probe.py'))).digest('hex'),report.generatorSha256);
    const input=[],expected=[];
    for(const sample of report.handlerCases){input.push(['H',sample.previous,sample.value].join(' '));expected.push(String(sample.after));}
    for(const sample of report.gateCases){input.push(['G',sample.flags2,sample.irq,Number(sample.present),sample.controlFlags].join(' '));expected.push(String(Number(sample.paused)));}

    for(const sanitize of [false,true]){
        const output = compileWasm([path.join(import.meta.dirname, 'anm-update-gate.cpp'), 'src/animation/AnmLogic.cpp'], [...warnings, ...(sanitize?ubsan:[])]);
        const run = runWasm(output, [], input.join('\n')+'\n');
        assert.deepEqual(run.trim().split(/\r?\n/),expected);
    }
});
