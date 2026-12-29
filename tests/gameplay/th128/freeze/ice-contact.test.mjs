import {compileWasm, runWasm, ubsan, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('original ice contact lifetime/delay and inclusive radius boundary match complete helper',()=>{
 const report=readReport('ice-contact-fixtures.json');
 // Original C1 Easy chain at the inclusive boundary. The x87 gameplay mode
 // rounds each operation to float32 and obtains exactly 400 for the distance squared.
 const chainBoundary='100 0 -1.907501220703125 19.908828735351562 16 4';
 const input=report.cases.map(({input})=>[input.lifetime,input.delay,input.x,input.y,input.iceRadius,input.bulletRadius].join(' ')).concat(chainBoundary).join('\n')+'\n';
 const output = compileWasm([path.join(import.meta.dirname, 'ice-contact-vectors.cpp'), 'src/game/IceContact.cpp'], [...ubsan]);
 const run = runWasm(output, [], input);
 assert.deepEqual(run.trim().split(/\r?\n/),report.cases.map(sample=>String(Number(sample.selected))).concat('1'));
});
