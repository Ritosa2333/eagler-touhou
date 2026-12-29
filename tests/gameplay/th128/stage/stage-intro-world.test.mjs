import {assets, compileWasm, coreSources, rawFiles, runWasm, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('actual WorldExports stage intro title/hint/caption/reset/restart through native world ticks',()=>{
  const output = compileWasm([path.join(import.meta.dirname, 'stage-intro-world.cpp'), ...coreSources()], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

  const base=assets('zh');
  const logo=path.join(base,'raw/logo_a1_1.anm');
  const run = runWasm(output, [logo]);
  assert.match(run,/PASS actual WorldExports stage intro tick\/draw\/status\/caption\/reset\/restart/);
});
