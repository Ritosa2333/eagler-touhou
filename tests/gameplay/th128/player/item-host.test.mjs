import {assets, compileWasm, rawFiles, runWasm, ubsan, warnings} from '../wasm.mjs';
import test from 'node:test';
import path from 'node:path';

test('ordinary native item pool constructs actual two-VM sprites and updates falling lifetimes',()=>{
  const output = compileWasm([path.join(import.meta.dirname, 'item-host.cpp'), 'src/game/ItemHost.cpp', 'src/game/ItemRules.cpp', 'src/game/PlayerShotMotion.cpp', 'src/game/EnemyRules.cpp', 'src/animation/AnmLogic.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

  const directory = assets();
  runWasm(output, [path.join(directory,'raw/bullet.anm')]);
});
