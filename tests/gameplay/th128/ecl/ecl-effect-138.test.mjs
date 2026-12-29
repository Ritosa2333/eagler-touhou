import {assets, compileWasm, coreSources, rawFiles, root, runWasm, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('actual ECL263 routes standalone 138 through EnemyVisuals with exact child137/136 family',()=>{
  const output = compileWasm([path.join(import.meta.dirname, 'ecl-effect-138.cpp'), ...coreSources('src/runtime/WorldExports.cpp')], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

  const directory = assets();
  const run = runWasm(output, [path.join(directory,'raw/bullet.anm'), path.join(directory,'raw/enemy.anm'), path.join(directory,'raw/ascii.anm'), path.join(root,'local/runtime/bullet-profile-8.bin')]);
  assert.match(run,/PASS actual ECL263 138 routing/);
  assert.match(run,/retirementFrame=\d+/);
});
