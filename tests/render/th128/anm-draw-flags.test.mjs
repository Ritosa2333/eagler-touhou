import {compileWasm, root, runWasm, ubsan, readReport} from '../../gameplay/th128/wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('TH12865 anchors and67 render modes use original20/22/24 flag shifts, not TH12 inherited19/21/23',()=>{
    const report=readReport('draw-pipeline-fixtures.json');
    assert.ok(report.flagCases?.length,'bounded original65/66/67 flag evidence is missing');
    const output = compileWasm([path.join(import.meta.dirname, 'anm-draw-flags.cpp'), 'src/animation/AnmLogic.cpp'], ['-fexceptions', ...ubsan, '-sNODERAWFS=1']);

    const samples=report.flagCases.filter(sample=>sample.stop.reason==='boundary');
    const input=samples.map(sample=>`${sample.opcode} ${sample.value}`).join('\n')+'\n';
    const catalog=JSON.parse(fs.readFileSync(path.join(root,'local/catalog.json')));
    const resource=path.join(root,'local',path.dirname(catalog.variants.ja.manifest),'raw/text.anm');
    const run = runWasm(output, [resource], input);

    const actual=run.trim().split(/\r?\n/).map(line=>line.split(/\s+/).map(Number));
    assert.deepEqual(actual,samples.map(sample=>[sample.flagsAfter,sample.anchorX,sample.anchorY,sample.mode,sample.blend]));
});
