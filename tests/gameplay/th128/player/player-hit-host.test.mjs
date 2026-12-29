import {compileWasm, rawFiles, root, runWasm, temporary, ubsan, warnings} from '../wasm.mjs';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('confirmed player overlap requires all authored effects, ordered sounds and real player ANM reset',()=>{
  const output = compileWasm([path.join(import.meta.dirname, 'player-hit-host.cpp'), 'src/game/PlayerHitHost.cpp', 'src/game/PlayerHitRules.cpp', 'src/game/PlayerRules.cpp', 'src/game/PlayerDeathRules.cpp', 'src/game/PlayerRespawnRules.cpp', 'src/animation/AnmLogic.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

  const catalog=JSON.parse(fs.readFileSync(path.join(root,'local/catalog.json'),'utf8'));
  const animation=path.join(path.dirname(path.join(root,'local',catalog.variants.ja.manifest)),'raw/pl00.anm');
  const metadata=JSON.parse(fs.readFileSync(path.join(path.dirname(animation),'../animations/pl00.json'),'utf8'));
  const mutant=fs.readFileSync(animation),offset=metadata.scripts[0].offset;
  mutant.writeInt16LE(7,offset);mutant.writeUInt16LE(16,offset+2);mutant.writeInt16LE(0,offset+4);mutant.writeUInt16LE(3,offset+6);
  mutant.writeFloatLE(10004,offset+8);mutant.writeFloatLE(10016,offset+12);
  mutant.fill(0,offset+16,offset+24);mutant.writeInt16LE(-1,offset+16);mutant.writeUInt16LE(8,offset+18);
  const mutantPath=temporary('player-camera-mutant.anm');fs.writeFileSync(mutantPath,mutant);
  runWasm(output, [animation, mutantPath]);
});
