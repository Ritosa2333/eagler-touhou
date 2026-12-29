import {assets, compileWasm, rawFiles, runWasm, ubsan, warnings} from '../../gameplay/th128/wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('actual front0/47 and native charge-child draw flags satisfy required Perfect Freeze HUD work',()=>{
    const output = compileWasm([path.join(import.meta.dirname, 'perfect-hud.cpp'), 'src/game/PerfectHud.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

    const directory = assets();
    const run = runWasm(output, [path.join(directory,'raw/front.anm')]);
    assert.match(run,/actual front0\/47 lifecycle/);
});
