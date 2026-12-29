import {assets, compileWasm, rawFiles, root, runWasm, ubsan, bulletSources, readReport} from '../wasm.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

test('original high-bit ETEX delay expires before same-tick next acceleration and preserves one final motion step',()=>{
 const report=readReport('bullet-delay-fixtures.json');
 const output = compileWasm([path.join(import.meta.dirname, 'bullet-delay.cpp'), ...bulletSources], [...ubsan, ...rawFiles]);
 const directory = assets();const run = runWasm(output, [path.join(root,'local/runtime/bullet-profile-8.bin'), path.join(directory,'raw/bullet.anm')], report.cases.map(sample=>sample.input.join(' ')).join('\n')+'\n');assert.deepEqual(run.trim().split(/\r?\n/),report.cases.map(sample=>sample.expected.join(' ')));
});
