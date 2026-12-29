import {compileWasm, rawFiles, root, runWasm, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('actual pl00a SHT player shot groups create real nonzero 8x2 Scene/VM ownership', () => {
    const output = compileWasm([path.join(import.meta.dirname, 'player-shot-groups.cpp'), 'src/game/PlayerShotGroups.cpp', 'src/game/PlayerShotBirthRules.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

    const catalog = JSON.parse(fs.readFileSync(path.join(root, 'local/catalog.json'), 'utf8'));
    const raw = path.join(path.dirname(path.join(root, 'local', catalog.variants.ja.manifest)), 'raw');
    const sht = path.join(raw, 'pl00a.sht');
    const animation = path.join(raw, 'pl00.anm');
    assert.ok(fs.existsSync(sht) && fs.existsSync(animation));
    const run = runWasm(output, [sht, animation]);
    assert.match(run, /actual pl00a SHT player shot groups/);
});
