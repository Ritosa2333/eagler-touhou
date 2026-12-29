import {compileWasm, rawFiles, root, runWasm, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('production Perfect Host ice36 children stay at native 320,240 across player poses', () => {
    const output = compileWasm([path.join(import.meta.dirname, 'x-effect-pose.cpp'), 'src/game/PerfectFreezeHost.cpp', 'src/game/FreezeRules.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp'], ['-Isrc/game', ...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

    const catalog = JSON.parse(fs.readFileSync(path.join(root, 'local/catalog.json'), 'utf8'));
    const ice = path.join(path.dirname(path.join(root, 'local', catalog.variants.ja.manifest)), 'raw/ice.anm');
    const run = runWasm(output, [ice]);
    assert.match(run, /PASS production Host ice36 effect pose 320,240/);
});
