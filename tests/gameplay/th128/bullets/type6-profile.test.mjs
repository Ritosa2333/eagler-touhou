import {assets, compileWasm, rawFiles, runWasm, temporary, ubsan, warnings, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('type6 original profile loads and births/visualizes through promoted production owners',()=>{
  const profile=JSON.parse(fs.readFileSync(path.join(assets(),'animations/bullet-type6-profile.json'),'utf8'));
  assert.equal(profile.type,6);assert.equal(profile.bytes,288);assert.equal(profile.sourceAddress,'0x4b2b90');
  assert.equal(profile.sha256,'e26b6619e74337ad7e27614e55b095221b8555a8d8152f520e4c74d53c3a93f0');
  assert.equal(profile.sourceExeSha256,'ba515750ece845b56640fe440592fc39ebb7bdd1ed87c541b67a19b148e767d4');
  assert.equal(profile.script,41);assert.equal(profile.secondaryScript,0);
  assert.equal(profile.hitboxSize,4);assert.equal(profile.auxiliarySize,16);assert.equal(profile.appearance,3);
  assert.equal(profile.selector,6);assert.equal(profile.freezePolicy,0);assert.equal(profile.identitySpriteRemap,false);
  assert.deepEqual(profile.colorRemaps[0],[96,323,336,337]);
  assert.deepEqual(profile.cancellationScripts.slice(0,4),[337,339,341,343]);
  const fixture=readReport('type6-profile-fixtures.json');
  assert.equal(fixture.schema,'th128-type6-profile-fixtures/1');

  assert.equal(fixture.animation.script,41);assert.equal(fixture.animation.commands,39);
  const output = compileWasm([path.join(import.meta.dirname, 'type6-profile.cpp'), 'src/game/BulletManager.cpp', 'src/game/BulletVisuals.cpp', 'src/game/BulletRules.cpp', 'src/game/IceContact.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp'], ['-Isrc/game', ...warnings, '-fexceptions', ...ubsan, ...rawFiles, '-sINITIAL_MEMORY=67108864']);

  const profileFile=temporary('type6-profile.bin');
  fs.writeFileSync(profileFile,Buffer.from(profile.hex,'hex'));
  const directory = assets();
  const run = runWasm(output, [profileFile, path.join(directory,'raw/bullet.anm')]);
  assert.match(run,/type6 profile exact bytes/);
});
