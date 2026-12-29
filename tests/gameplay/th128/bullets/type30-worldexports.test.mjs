import {assets, compileWasm, coreSources, rawFiles, root, runWasm, temporary, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

const generation=assets('ja');
test('actual WorldExports type30 constructor 285/286, first world tick, draw, reset, colors0/6 and strict rejection',()=>{
  const output = compileWasm([path.join(import.meta.dirname, 'type30-worldexports.cpp'), ...coreSources('src/runtime/WorldExports.cpp')], ['-Isrc/game', ...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

  const profile=JSON.parse(fs.readFileSync(path.join(assets('ja'),'animations/bullet-type30-profile.json'),'utf8'));
  const profilePath=temporary('type30-profile.bin');
  fs.writeFileSync(profilePath,Buffer.from(profile.hex,'hex'));
  const run = runWasm(output, [profilePath, path.join(root,'local/runtime/bullet-profile-8.bin'), path.join(generation,'raw/bullet.anm'), path.join(generation,'raw/enemy.anm'), path.join(generation,'raw/pl00a.sht')]);
  assert.match(run,/PASS actual WorldExports type30 constructor285\/286 draw\/state\/life\/reset\/0\+6\/missing\/wrongpair/);
});
