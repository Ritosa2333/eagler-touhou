import {assets, compileWasm, coreSources, rawFiles, runWasm, temporary, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('type16 actual profile drives Manager, script51 visual, update host, collision/freeze/cancellation',()=>{
  const output = compileWasm([path.join(import.meta.dirname, 'type16-pipeline.cpp'), ...coreSources()], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

  const base=path.dirname(assets());
  const profiles=['ja','zh'].map(variant=>JSON.parse(fs.readFileSync(
    path.join(base,variant,'animations/bullet-type16-profile.json'),'utf8')));
  for(const profile of profiles){
    const bytes=Buffer.from(profile.hex,'hex');
    assert.equal(bytes.length,288);
    assert.equal(profile.sha256,'af31469c811a57df49b774a459e776d84b8f3185b9f48147226f382b8617eee5');
  }
  assert.deepEqual(profiles[0].hex,profiles[1].hex);
  const profilePath=temporary('type16-profile.bin');
  fs.writeFileSync(profilePath,Buffer.from(profiles[0].hex,'hex'));
  const run = runWasm(output, [profilePath, path.join(base,'zh/raw/bullet.anm')]);
  assert.match(run,/PASS type16 full Manager\/Visual\/Update\/collision\/freeze\/cancellation pipeline/);
});
