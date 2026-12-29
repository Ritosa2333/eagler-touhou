import {compileWasm, runWasm, ubsan, warnings, bits, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('all18 extension records retain native537 words, legacy509 untouched fields and birth continuation',()=>{
    const report = readReport('emitter-extension-fixtures.json', 'emitter_extension_probe.py');
    assert.equal(report.executable.sha256,report.executable.sha256After);

    const input=report.cases.map(sample=>[sample.index,...sample.integers,...sample.floats.map(bits)].join(' '));
    const output = compileWasm([path.join(import.meta.dirname, 'emitter-extensions.cpp'), 'src/game/BulletRules.cpp'], [...warnings, ...ubsan]);
    const run = runWasm(output, [], input.join('\n')+'\n');
    assert.deepEqual(run.trim().split(/\r?\n/),report.cases.map(sample=>sample.recordAfter.join(' ')));
});
