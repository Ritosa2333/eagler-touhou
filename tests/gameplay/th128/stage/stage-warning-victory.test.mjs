import {compileWasm, runWasm, warnings, ubsan, rawFiles, assets} from '../wasm.mjs';
import path from 'node:path';
import test from 'node:test';

test('Warnings retire and spell result times survive replay playback', () => {
  const output = compileWasm([path.join(import.meta.dirname, 'stage-warning-victory.cpp'), 'src/game/PerfectHud.cpp', 'src/game/StageIntroLogos.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp'],
    [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);
  runWasm(output, ['front', 'ascii', 'logo_a1_2', 'logo_a1_3'].map(name => path.join(assets('zh'), 'raw', name + '.anm')));
});
