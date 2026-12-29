import {compileWasm, rawFiles, root, runWasm, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('real PerfectFreezeHost/PlayerHitHost X protection200/10 lifecycle', () => {
    const output = compileWasm([path.join(import.meta.dirname, 'x-protection-integration.cpp'), 'src/game/PerfectFreezeHost.cpp', 'src/game/FreezeRules.cpp', 'src/animation/AnmScene.cpp', 'src/animation/AnmLogic.cpp', 'src/game/PlayerHitHost.cpp', 'src/game/PlayerHitRules.cpp', 'src/game/PlayerRules.cpp', 'src/game/PlayerDeathRules.cpp', 'src/game/PlayerRespawnRules.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

    const catalog = JSON.parse(fs.readFileSync(path.join(root, 'local/catalog.json'), 'utf8'));
    const raw = path.join(path.dirname(path.join(root, 'local', catalog.variants.ja.manifest)), 'raw');
    const run = runWasm(output, [path.join(raw, 'ice.anm'), path.join(raw, 'pl00.anm')]);
    assert.match(run, /PASS real PlayerHitHost X protection200\/10/);
});
