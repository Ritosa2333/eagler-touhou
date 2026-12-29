import {assets, compileWasm, rawFiles, runWasm, ubsan} from '../../gameplay/th128/wasm.mjs';
import test from 'node:test';
import path from 'node:path';

test('spell graphics execute actual card/bullet/boss/ascii/text ANMs through original ownership and exit',()=>{
 const output = compileWasm([path.join(import.meta.dirname, 'spell-visuals.cpp'), 'src/game/SpellVisuals.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp'], ['-fexceptions', ...ubsan, ...rawFiles]);
 const directory = assets();runWasm(output, [...['bullet','boss01','text','ascii','card','pl00'].map(name=>path.join(directory,'raw',name+'.anm'))]);
});
