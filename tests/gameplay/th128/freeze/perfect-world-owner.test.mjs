import {assets, compileWasm, rawFiles, runWasm, iceMasks, profileBytes, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('Perfect world owner prepares real ice/pl00 protection and phase120 ownership', () => {
  const output = compileWasm([path.join(import.meta.dirname, 'perfect-world-owner.cpp'), 'src/game/PerfectFreezeHost.cpp', 'src/game/FreezeRules.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp', 'src/game/IceHost.cpp', 'src/game/IceBirthRules.cpp', 'src/game/IceMaskRules.cpp', 'src/game/IceContact.cpp', 'src/game/BulletManager.cpp', 'src/game/BulletVisuals.cpp', 'src/game/BulletRules.cpp', 'src/game/FreezeAccounting.cpp', 'src/game/PlayerHitHost.cpp', 'src/game/PlayerHitRules.cpp', 'src/game/PlayerRules.cpp', 'src/game/PlayerDeathRules.cpp', 'src/game/PlayerRespawnRules.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

  const directory = assets();
  const maskFile = iceMasks();
  const type13File = profileBytes(13);
  const type25File = profileBytes(25);
  const run = runWasm(output, [path.join(directory, 'raw/ice.anm'), path.join(directory, 'raw/bullet.anm'), maskFile, type25File, type13File, path.join(directory, 'raw/pl00.anm')]);
  assert.match(run, /PASS perfect world owner/);
});
