import {assets, compileWasm, rawFiles, root, runWasm, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('actual front82 stage-clear ownership, score table and required owner chains', () => {
    const fixture = path.join(root, 'local/research/stage-settlement-fixtures.json');
    const front = path.join(assets(),'raw/front.anm');
    assert.ok(fs.existsSync(fixture));
    assert.ok(fs.existsSync(front));
    const output = compileWasm([path.join(import.meta.dirname, 'stage-settlement-host.cpp'), 'src/game/StageSettlementHost.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);
    runWasm(output, [front, fixture]);
});
