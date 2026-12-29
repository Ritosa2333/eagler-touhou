import {assets, compileWasm, runWasm, iceMasks, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('owning ice host retains native lists, delayed contacts, cloned bullets, masks and shatter obligations',()=>{
 const output = compileWasm([path.join(import.meta.dirname, 'ice-host.cpp'), 'src/game/IceHost.cpp', 'src/game/IceBirthRules.cpp', 'src/game/IceMaskRules.cpp', 'src/game/IceContact.cpp', 'src/game/BulletVisuals.cpp', 'src/game/BulletRules.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp'], [...warnings, '-fexceptions', ...ubsan, '-sNODERAWFS=1', '-sINITIAL_MEMORY=33554432']);

 const directory = assets();
  const maskFile = iceMasks();
 const run = runWasm(output, [path.join(directory,'raw/ice.anm'), path.join(directory,'raw/bullet.anm'), maskFile]);
 assert.match(run,/native ice ownership and delayed propagation/);
});
