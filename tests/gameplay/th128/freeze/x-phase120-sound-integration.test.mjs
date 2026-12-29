import {assets, compileWasm, coreSources, rawFiles, root, runWasm, iceMasks, profileBytes, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';

test('production phase120 journal emits 47/69/51 once, phase121 adds none, budget fails before freeze',()=>{
  const output = compileWasm([path.join(import.meta.dirname, 'x-phase120-sound-integration.cpp'), ...coreSources('src/runtime/WorldExports.cpp')], ['-Isrc/runtime', ...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

  const directory = assets();
  const maskFile = iceMasks();
  const type13File = profileBytes(13);
  const type25File = profileBytes(25);
  const profile8=path.join(root,'local/runtime/bullet-profile-8.bin');
  const run = runWasm(output, [directory, profile8, maskFile, type13File, type25File, path.join(directory,'raw/enemy.anm')]);

  console.log(run);
  assert.match(run,/PASS phase120\/121 sound journal 47,69,51/);
});
