import {compileWasm, rawFiles, root, runWasm, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('perfect lifecycle uses real PlayerHitHost protection and known-empty phase ownership', () => {
    const output = compileWasm([path.join(import.meta.dirname, 'perfect-lifecycle-owner.cpp'), 'src/game/PerfectFreezeHost.cpp', 'src/game/FreezeRules.cpp', 'src/animation/AnmScene.cpp', 'src/animation/AnmLogic.cpp', 'src/game/PlayerHitHost.cpp', 'src/game/PlayerHitRules.cpp', 'src/game/PlayerRules.cpp', 'src/game/PlayerDeathRules.cpp', 'src/game/PlayerRespawnRules.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

    const catalog = JSON.parse(fs.readFileSync(path.join(root, 'local/catalog.json'), 'utf8'));
    const raw = path.join(path.dirname(path.join(root, 'local', catalog.variants.ja.manifest)), 'raw');
    const ice = path.join(raw, 'ice.anm');
    const pl00 = path.join(raw, 'pl00.anm');
    assert.ok(fs.existsSync(ice) && fs.existsSync(pl00));
    const run = runWasm(output, [ice, pl00]);
    assert.match(run, /PASS perfect lifecycle owner/);
});
