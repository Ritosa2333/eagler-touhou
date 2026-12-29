import {compileWasm, runWasm, ubsan, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('ordinary hit-slowed shots at nonzero X keep real native tiny lateral velocity without a false unsupported stop',()=>{
 const report=readReport('shot-motion-edge-fixtures.json');
 const output = compileWasm([path.join(import.meta.dirname, 'shot-motion-edges.cpp'), 'src/game/PlayerShotTickRules.cpp'], [...ubsan]);

 const input=report.cases.map(sample=>{const bytes=Buffer.from(sample.next,'hex');return [sample.before,...[0x20,0x24,0x28].map(offset=>bytes.readUInt32LE(offset))].join(' ');}).join('\n')+'\n';
 const run = runWasm(output, [], input);
 assert.deepEqual(run.trim().split(/\r?\n/),report.cases.map(sample=>[0x14,0x18,0x1c].map(offset=>Buffer.from(sample.next,'hex').readUInt32LE(offset)).join(' ')));
});
