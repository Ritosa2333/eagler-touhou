import {compileWasm, rawFiles, root, runWasm, ubsan, warnings} from '../wasm.mjs';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('real SHT shot host creates authored records and ANMs only with explicit live callback bindings',()=>{
  const output = compileWasm([path.join(import.meta.dirname, 'player-shot-host.cpp'), 'src/game/PlayerShotHost.cpp', 'src/game/PlayerShotMotion.cpp', 'src/game/PlayerShotBirthRules.cpp', 'src/game/PlayerShotTickRules.cpp', 'src/game/ShotEnemyCollisionRules.cpp', 'src/game/EnemyRules.cpp', 'src/game/DamageFieldPool.cpp', 'src/animation/AnmLogic.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

  const catalog=JSON.parse(fs.readFileSync(path.join(root,'local/catalog.json'),'utf8')),
    raw=path.join(path.dirname(path.join(root,'local',catalog.variants.ja.manifest)),'raw');
  runWasm(output, [path.join(raw,'pl00a.sht'), path.join(raw,'pl00.anm')]);
});
