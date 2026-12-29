import {compileWasm, rawFiles, root, runWasm, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('actual ice PerfectFreezeHost X gate, stock, protection, freeze/damage/effect services', () => {
    const output = compileWasm([path.join(import.meta.dirname, 'perfect-freeze-host.cpp'), 'src/game/PerfectFreezeHost.cpp', 'src/game/FreezeRules.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

    const catalog = JSON.parse(fs.readFileSync(path.join(root, 'local/catalog.json'), 'utf8'));
    const raw = path.join(path.dirname(path.join(root, 'local', catalog.variants.ja.manifest)), 'raw');
    const ice = path.join(raw, 'ice.anm');
    assert.ok(fs.existsSync(ice));
    const run = runWasm(output, [ice]);
    assert.match(run, /actual ice PerfectFreezeHost/);
});
