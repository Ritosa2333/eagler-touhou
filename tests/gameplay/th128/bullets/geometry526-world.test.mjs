import {compileWasm, rawFiles, root, runWasm, ubsan, stageSources} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('owning526 host executes authored ECL and geometry work without skipping missing-host boundaries',()=>{
    const output = compileWasm([path.join(import.meta.dirname, 'geometry526-world-integration.cpp'), ...stageSources, 'src/game/Geometry526.cpp', 'src/game/Geometry526Host.cpp'], ['-fexceptions', ...ubsan, ...rawFiles]);

    const catalog=JSON.parse(fs.readFileSync(path.join(root,'local/catalog.json')));
    const resource=path.join(root,'local',path.dirname(catalog.variants.ja.manifest),'raw/text.anm');
    const run = runWasm(output, [resource]);
    assert.match(run,/owning526 ECL/);
});
