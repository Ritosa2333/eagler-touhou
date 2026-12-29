import {assets, compileWasm, coreSources, rawFiles, root, runWasm, iceMasks, profileBytes, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('WorldExports tick preserves Perfect stock, activation phase0/200, next phase1/199 and reset', () => {
  const output = compileWasm([path.join(import.meta.dirname, 'perfect-world-tick.cpp'), ...coreSources()], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

  const directory = assets();
  const maskFile = iceMasks();
  const type13File = profileBytes(13);
  const type25File = profileBytes(25);
  const profile8 = path.join(root, 'local/runtime/bullet-profile-8.bin');
  const run = runWasm(output, [directory, profile8, maskFile, type13File, type25File, path.join(directory, 'raw/enemy.anm')]);
  assert.match(run, /PASS perfect world tick/);
});
