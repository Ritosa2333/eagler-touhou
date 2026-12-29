import {assets, compileWasm, rawFiles, runWasm, iceMasks, profileBytes, ubsan, warnings, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('perfect ice freeze batch clones source, consumes once, uses selector1 and retires without deferred completion',()=>{
  const fixture=readReport('perfect-bullet-integration-fixtures.json');
  assert.equal(fixture.schema,'th128-perfect-bullet-integration/1');
  assert.equal(fixture.freezeBody.motionStateField,'Birth.state.motionState (+0xa2a)');
  assert.equal(fixture.freezeBody.retireMappedToManagerConsume,true);
  assert.equal(fixture.code.bullet_reset.endExclusive,'0x408055');
  assert.ok(fixture.acceptanceCases.some(value=>value.id==='perfect-source-retires-via-consume-once'));
  const output = compileWasm([path.join(import.meta.dirname, 'perfect-ice-freeze.cpp'), 'src/game/IceHost.cpp', 'src/game/IceBirthRules.cpp', 'src/game/IceMaskRules.cpp', 'src/game/IceContact.cpp', 'src/game/BulletManager.cpp', 'src/game/BulletVisuals.cpp', 'src/game/BulletRules.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles, '-sINITIAL_MEMORY=67108864']);

  const directory = assets();
  const maskFile = iceMasks();
  const type13File = profileBytes(13);
  const type25File = profileBytes(25);
  const run = runWasm(output, [path.join(directory,'raw/ice.anm'), path.join(directory,'raw/bullet.anm'), maskFile, type25File, type13File]);
  assert.match(run,/perfect ice freeze: type25 override, type13 freeze/);
});
