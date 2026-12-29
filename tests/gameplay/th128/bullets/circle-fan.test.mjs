import {compileWasm, runWasm, ubsan, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('original CPU circle fan vertices, center/edge colors and authored104/105 mode bits match native instructions',()=>{
 const report=readReport('circle-fan-fixtures.json');assert.deepEqual(report.modeCases.map(sample=>sample.mode),[16,17]);assert.equal(report.negativeSprite.sprite,313);
 const output = compileWasm([path.join(import.meta.dirname, 'circle-fan.cpp'), 'src/game/CircleFan.cpp'], [...ubsan]);
 const input=report.cases.map(sample=>sample.input.join(' ')).join('\n')+'\n';
 const run = runWasm(output, [], input);
 assert.deepEqual(run.trim().split(/\r?\n/),report.cases.map(sample=>sample.vertices.flat().join(' ')));
});
