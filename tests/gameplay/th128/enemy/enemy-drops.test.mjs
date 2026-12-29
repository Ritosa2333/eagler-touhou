import {compileWasm, runWasm, ubsan, warnings, bits, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('enemy drop 406/407/408 configuration matches original stores and preserves primary/spread fields',()=>{
    const report = readReport('enemy-drop-fixtures.json', 'enemy_drop_probe.py');
    assert.equal(report.executable.sha256,report.executable.sha256After);

    const input=[],expected=[];
    for(const sample of report.cases){
        input.push([sample.opcode,...sample.beforeWords,...(sample.opcode===408?sample.parameters.map(bits):sample.parameters)].join(' '));
        expected.push(sample.afterWords.join(' '));
    }
    const output = compileWasm([path.join(import.meta.dirname, 'enemy-drops.cpp'), 'src/game/EnemyDropRules.cpp'], [...warnings, '-fno-exceptions', ...ubsan]);
    const run = runWasm(output, [], input.join('\n')+'\n');
    assert.deepEqual(run.trim().split(/\r?\n/),expected);
});
