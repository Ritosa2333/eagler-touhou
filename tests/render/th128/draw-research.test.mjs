import assert from 'node:assert/strict';
import test from 'node:test';
import {readReport} from '../../gameplay/th128/wasm.mjs';
import * as draws from '../../../ports/th128/site/runtime/draw.mjs';

test('player callback priorities match the independent native captures',()=>{
    const report=readReport('player-render-fixtures.json', undefined, process.env.TH128_RESEARCH_FIXTURES);
    assert.equal(typeof draws.nativeRecordPriority,'function');
    assert.ok(report.passes.length > 0);
    for(const pass of report.passes)assert.equal(draws.nativeRecordPriority({layer:0,drawPass:pass.name}),pass.priority);
});

test('world layer priorities match the independent native captures',()=>{
    assert.equal(typeof draws.nativeDrawPriority,'function','original TH128 draw priority mapping is missing');
    const report=readReport('draw-pipeline-fixtures.json', 'draw_pipeline_probe.py', process.env.TH128_RESEARCH_FIXTURES);
    assert.equal(report.executable.sha256,report.executable.sha256After);
    assert.ok(report.layers.length > 0);
    for(const sample of report.layers)assert.equal(draws.nativeDrawPriority(sample.layer),sample.priority);
});

test('recorded player shot group uses layer 12', () => {
    const report = readReport('player-shot-groups-fixtures.json', undefined, process.env.TH128_RESEARCH_FIXTURES);
    assert.equal(report.selection.layer, 12);
});
