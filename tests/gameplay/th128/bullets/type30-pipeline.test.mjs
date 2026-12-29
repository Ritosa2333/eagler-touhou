import {assets, compileWasm, coreSources, rawFiles, runWasm, temporary, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const generation=path.dirname(assets());
test('type30 original profile agrees across ja and zh',async()=>{
  const profile=JSON.parse(fs.readFileSync(path.join(generation,'ja/animations/bullet-type30-profile.json'),'utf8'));
  const zh=JSON.parse(fs.readFileSync(path.join(generation,'zh/animations/bullet-type30-profile.json'),'utf8'));
  assert.deepEqual(zh,profile);
  assert.equal(profile.schema,'th128-original-typed-bullet-profile/1');
  assert.equal(profile.type,30);
  assert.equal(profile.bytes,288);
  assert.equal(profile.sha256,'4950c5e4d6027c3d401708d3ca097ec0a337c642a1068b8287926423460ba5a3');
  assert.equal(profile.script,285);
  assert.equal(profile.secondaryScript,286);
  assert.equal(profile.freezePolicy,1);
  assert.equal(profile.identitySpriteRemap,true);
  assert.deepEqual(profile.colorRemaps[0],[-1,-1,0,373]);
  assert.deepEqual(profile.cancellationScripts,[381]);
  assert.deepEqual(profile.supportedTypes,[30]);
  assert.equal(crypto.createHash('sha256').update(Buffer.from(profile.hex,'hex')).digest('hex'),profile.sha256);
});

test('production canonical Manager tick and cached381 cancellation family',()=>{
  const executable = compileWasm([path.join(import.meta.dirname, 'type30-pipeline.cpp'), ...coreSources()], ['-Isrc/game', ...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

  const profile=JSON.parse(fs.readFileSync(path.join(generation,'ja/animations/bullet-type30-profile.json'),'utf8'));
  const profilePath=temporary('type30-profile.bin');
  fs.writeFileSync(profilePath,Buffer.from(profile.hex,'hex'));
  const run = runWasm(executable, [profilePath, path.join(generation,'ja/raw/bullet.anm')]);
  assert.match(run,/PASS type30 canonical production Manager\/constructor\/visual\/UpdateHost\/cancel381 rng=24 retirement=40/);
});
