import {assets, compileWasm, coreSources, rawFiles, root, runWasm, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('actual WorldExports tick infinite-respawn boundary, default GameOver and taint/reset', () => {
  const output = compileWasm([path.join(import.meta.dirname, 'debug-world-tick.cpp'), ...coreSources('src/runtime/WorldExports.cpp')], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

  const directory = assets();
  const profile = path.join(root, 'local/runtime/bullet-profile-8.bin');
  const run = runWasm(output, [directory, profile]);
  assert.match(run, /PASS debug world tick/);
});
