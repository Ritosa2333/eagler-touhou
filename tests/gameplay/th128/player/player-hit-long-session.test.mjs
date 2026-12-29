import {compileWasm, runWasm, warnings, ubsan, rawFiles, assets} from '../wasm.mjs';
import path from 'node:path';
import test from 'node:test';

test('The player hit timer advances past 65536 ticks without wrapping', () => {
  const output = compileWasm([path.join(import.meta.dirname, 'player-hit-long-session.cpp'), 'src/game/PlayerHitHost.cpp', 'src/game/PlayerHitRules.cpp', 'src/game/PlayerRules.cpp', 'src/game/PlayerDeathRules.cpp', 'src/game/PlayerRespawnRules.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp'],
    [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);
  runWasm(output, [path.join(assets(), 'raw/pl00.anm')]);
});
