import {assets, compileWasm, rawFiles, root, runWasm, ubsan, warnings, bulletSources, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('original extension queue waits, overlaps on control and chains completion before one final movement',()=>{
    const report = readReport('bullet-extension-queue-fixtures.json', 'bullet_extension_queue_probe.py');
    assert.equal(report.apiReturnsAssigned,false);

    const output = compileWasm([path.join(import.meta.dirname, 'bullet-extension-queue.cpp'), ...bulletSources], [...warnings, ...ubsan, ...rawFiles]);

    const directory = assets();
    const run = runWasm(output, [path.join(root,'local/runtime/bullet-profile-8.bin'), path.join(directory,'raw/bullet.anm')], report.cases.map(sample=>sample.input.join(' ')).join('\n')+'\n');

    assert.deepEqual(run.trim().split(/\r?\n/),report.cases.map(sample=>sample.expected.join(' ')));
});
