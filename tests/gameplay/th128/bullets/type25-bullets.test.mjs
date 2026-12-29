import {assets, compileWasm, rawFiles, root, runWasm, temporary, ubsan, warnings, bulletSources, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

test('type25 original profile, generic birth, identity ANM, secondary tick, freeze and removal',()=>{
  const report=readReport('type25-bullet-fixtures.json');
  assert.equal(report.schema,'th128-original-type25-bullet/1');
  assert.equal(report.executable.sha256,'ba515750ece845b56640fe440592fc39ebb7bdd1ed87c541b67a19b148e767d4');
  assert.equal(report.executable.sha256,report.executable.sha256After);
  const profile=report.profile;
  assert.equal(profile.address,'0x004b40f0');
  assert.equal(profile.bytes,288);
  assert.equal(profile.script,102);
  assert.equal(profile.secondaryScript,103);
  assert.equal(profile.hitboxSize,6);
  assert.equal(profile.auxiliarySize,22);
  assert.equal(profile.appearance,2);
  assert.equal(profile.selector,8);
  assert.equal(profile.freezePolicy,1);
  assert.equal(profile.identitySpriteRemap,true);
  assert.equal(profile.sha256,createHash('sha256').update(Buffer.from(profile.hex,'hex')).digest('hex'));
  assert.ok(report.callbackCases.every(item=>item.source===item.eax&&item.stop.reason==='returned'));
  assert.ok(report.spawnCases.every(item=>item.state.cancellationScript===0x173&&
    item.state.profileValue===2&&item.state.type===25));
  assert.ok(report.tickCases.length>=4&&report.tickCases.every(item=>item.continuation));
  const code=report.code;
  assert.ok(code.dedicatedSpawn.some(item=>item[2].includes('0x4b40f0')));
  assert.ok(code.callback.some(item=>item[2].includes('0x4b24d4')));
  assert.ok(code.updateSecondaryOrder.some(item=>item[2].includes('0x4f0')));
  assert.ok(code.freezePolicy.some(item=>item[2].includes('0x118')));
  const catalog=JSON.parse(fs.readFileSync(path.join(root,'local/catalog.json')));
  for(const variant of ['ja','zh']){
    const base=path.dirname(path.join(root,'local',catalog.variants[variant].manifest));
    const asset=JSON.parse(fs.readFileSync(path.join(base,'animations/bullet-type25-profile.json')));
    assert.equal(asset.schema,'th128-original-typed-bullet-profile/1');
    assert.deepEqual(asset.supportedTypes,[25]);
    assert.equal(asset.type,25);
    assert.equal(asset.hex,profile.hex);
    assert.equal(asset.sha256,profile.sha256);
    assert.equal(asset.secondaryScript,103);
    assert.equal(asset.freezePolicy,1);
    assert.equal(asset.identitySpriteRemap,true);
  }

  const profilePath=temporary('type25-profile.bin');
  fs.writeFileSync(profilePath,Buffer.from(profile.hex,'hex'));
  const animation=path.join(assets(),'raw/bullet.anm');
  assert.equal(createHash('sha256').update(fs.readFileSync(animation)).digest('hex'),
    '9860822687f33e740f2a5e1fb25a4b05cf27b0fc6d15ed9626fb903986f7784c');
  const output = compileWasm([path.join(import.meta.dirname, 'type25-bullets.cpp'), ...bulletSources, 'src/game/IceContact.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);
  const run = runWasm(output, [profilePath, animation]);
  assert.match(run,/PASS type25 profile, generic birth, identity ANM, secondary tick, freeze and removal/);
});
