import {compileWasm, rawFiles, root, runWasm, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('native X phase120 rewrites player protection to 10 before whole-field freeze', () => {
    const output = compileWasm([path.join(import.meta.dirname, 'x-fidelity-native.cpp'), 'src/game/PerfectFreezeHost.cpp', 'src/game/FreezeRules.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp'], ['-Isrc/game', ...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

    const catalog = JSON.parse(fs.readFileSync(path.join(root, 'local/catalog.json'), 'utf8'));
    const ice = path.join(path.dirname(path.join(root, 'local', catalog.variants.ja.manifest)), 'raw/ice.anm');
    const run = runWasm(output, [ice]);
    assert.match(run, /PASS X phase120 native protection10-before-freeze/);
});
