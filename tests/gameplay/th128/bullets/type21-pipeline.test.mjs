import {assets, compileWasm, coreSources, rawFiles, runWasm, temporary, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('type21 actual profile drives Manager, script75 visual, update host, collision/freeze/cancellation', () => {
  const output = compileWasm([path.join(import.meta.dirname, 'type21-pipeline.cpp'), ...coreSources()], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

  const base = path.dirname(assets());
  const profiles = ['ja', 'zh'].map(variant => JSON.parse(fs.readFileSync(
    path.join(base, variant, 'animations/bullet-type21-profile.json'), 'utf8')));
  for (const profile of profiles) {
    const bytes = Buffer.from(profile.hex, 'hex');
    assert.equal(bytes.length, 288);
    assert.equal(profile.sha256, '785afc6af751f17007ce0c8bc620f4fa0082e1320cfa36ba7769bef6ff87ccd5');
  }
  assert.deepEqual(profiles[0].hex, profiles[1].hex);
  const profilePath = temporary('type21-profile.bin');
  fs.writeFileSync(profilePath, Buffer.from(profiles[0].hex, 'hex'));
  const run = runWasm(output, [profilePath, path.join(base, 'zh/raw/bullet.anm')]);
  assert.match(run, /PASS type21 full Manager\/Visual\/Update\/collision\/freeze\/cancellation pipeline/);
});
