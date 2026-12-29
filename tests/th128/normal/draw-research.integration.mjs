import assert from 'node:assert/strict';
import test from 'node:test';
import * as draws from '../../../ports/th128/site/runtime/draw.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

const root=path.resolve(import.meta.dirname,'../../../ports/th128');

test('original draw and player priorities agree with the recorded research fixtures',()=>{
    const passes=JSON.parse(fs.readFileSync(path.join(process.env.TH128_RESEARCH_FIXTURES??path.join(root,'local/research'),'player-render-fixtures.json')));
    assert.equal(typeof draws.nativeRecordPriority,'function');
    for(const pass of passes.passes)assert.equal(draws.nativeRecordPriority({layer:0,drawPass:pass.name}),pass.priority);
    const report=JSON.parse(fs.readFileSync(path.join(process.env.TH128_RESEARCH_FIXTURES??path.join(root,'local/research'),'draw-pipeline-fixtures.json')));
    assert.equal(report.executable.sha256,report.executable.sha256After);
    assert.equal(createHash('sha256').update(fs.readFileSync(path.join(root,'tools/research/draw_pipeline_probe.py'))).digest('hex'),report.generatorSha256);
    for(const sample of report.layers)assert.equal(draws.nativeDrawPriority(sample.layer),sample.priority);
});

test('recorded player shot group uses layer 12',()=>{
    const fixture = JSON.parse(fs.readFileSync(
        path.join(process.env.TH128_RESEARCH_FIXTURES??path.join(root,'local/research'), 'player-shot-groups-fixtures.json'), 'utf8'));
    assert.equal(fixture.selection.layer, 12);
});
