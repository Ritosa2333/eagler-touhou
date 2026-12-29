import {compileWasm, runWasm, ubsan, readReport} from '../wasm.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

test('native freeze eligibility reads independent profile118 rather than large-ball appearance10c',()=>{
 const report = readReport('large-freeze-fixtures.json', 'large_freeze_probe.py');

 assert.equal(report.apiReturnsAssigned,false);for(const type of [18,20])assert.equal(report.profiles.find(profile=>profile.type===type).freezePolicy,0);
 const output = compileWasm([path.join(import.meta.dirname, 'freeze-eligibility.cpp'), 'src/game/IceContact.cpp'], [...ubsan]);
 const run = runWasm(output, [], report.cases.map(sample=>[sample.policy,sample.age,Number(sample.override)].join(' ')).join('\n')+'\n');assert.deepEqual(run.trim().split(/\r?\n/),report.cases.map(sample=>String(Number(sample.eligible))));
});
