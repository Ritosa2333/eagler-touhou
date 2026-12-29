import {compileWasm, rawFiles, root, runWasm, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('player stage-clear owns Player flags/counter and explicit 8x2 ANM handles', () => {
    const output = compileWasm([path.join(import.meta.dirname, 'player-stage-clear.cpp'), 'src/game/PlayerHitHost.cpp', 'src/game/PlayerStageClearSlots.cpp', 'src/game/PlayerHitRules.cpp', 'src/game/PlayerRules.cpp', 'src/game/PlayerDeathRules.cpp', 'src/game/PlayerRespawnRules.cpp', 'src/animation/AnmLogic.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

    const catalog = JSON.parse(fs.readFileSync(path.join(root, 'local/catalog.json'), 'utf8'));
    const animation = path.join(
        path.dirname(path.join(root, 'local', catalog.variants.ja.manifest)), 'raw/pl00.anm');
    assert.ok(fs.existsSync(animation));
    const run = runWasm(output, [animation]);
    assert.match(run, /player stage-clear flag\/counter/);
});
