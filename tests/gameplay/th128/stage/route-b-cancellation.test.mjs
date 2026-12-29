import {assets, compileWasm, rawFiles, root, runWasm, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('type20 color4 original cancellation owns script377/child376, unknown379 stays strict', () => {
  const output = compileWasm([path.join(import.meta.dirname, 'route-b-cancellation.cpp'), 'src/game/CancellationEffects.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

  const bullet = path.join(assets('zh'),'raw/bullet.anm');
  const profile = path.join(root, 'local/runtime/bullet-profile-20.bin');
  const run = runWasm(output, [bullet, profile]);
  assert.match(run, /PASS type20 color4 cancellation 377\/376/);
});
