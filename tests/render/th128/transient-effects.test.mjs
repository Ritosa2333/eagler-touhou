import {compileWasm, rawFiles, root, runWasm, warnings} from '../../gameplay/th128/wasm.mjs';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('actual graze effect ANM consumes the required game RNG and authored lifetime',()=>{
  const output = compileWasm([path.join(import.meta.dirname, 'transient-effects.cpp'), 'src/game/TransientEffects.cpp', 'src/animation/AnmLogic.cpp'], [...warnings, '-fexceptions', ...rawFiles]);

  const catalog=JSON.parse(fs.readFileSync(path.join(root,'local/catalog.json'),'utf8'));
  const animation=path.join(path.dirname(path.join(root,'local',catalog.variants.ja.manifest)),'raw/bullet.anm');
  runWasm(output, [animation]);
});
