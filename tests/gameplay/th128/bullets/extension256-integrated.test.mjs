import {assets, compileWasm, rawFiles, root, runWasm, ubsan, warnings, bulletSources} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('actual 800000->256 chain drives native timer with next type16 and full lifetime',()=>{
  const output = compileWasm([path.join(import.meta.dirname, 'extension256-integrated.cpp'), ...bulletSources], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

  const directory = assets();
  const run = runWasm(output, [path.join(root,'local/runtime/bullet-profile-8.bin'), path.join(directory,'raw/bullet.anm')]);
  assert.match(run,/PASS actual 800000->256 chain/);
});
