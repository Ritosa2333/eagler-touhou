import {assets, compileWasm, rawFiles, runWasm, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

test('actual cancellation roots 377 and 369/373/379/383 accept native drift',()=>{
  const bullet=path.join(assets('ja'),'raw/bullet.anm');
  assert.equal(createHash('sha256').update(fs.readFileSync(bullet)).digest('hex'),
    '9860822687f33e740f2a5e1fb25a4b05cf27b0fc6d15ed9626fb903986f7784c');
  const output = compileWasm([path.join(import.meta.dirname, 'cancellation-sibling-drift.cpp'), 'src/game/CancellationEffects.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);
  const run = runWasm(output, [bullet]);
  assert.match(run,/PASS cancellation drift 377\/376 and sibling 369\/373\/379\/383 native clock1 interpolation\/RNG\/cleanup/);
});
