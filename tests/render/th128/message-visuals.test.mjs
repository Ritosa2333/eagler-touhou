import {assets, compileWasm, rawFiles, runWasm, ubsan, warnings} from '../../gameplay/th128/wasm.mjs';
import test from 'node:test';
import path from 'node:path';

test('actual message portrait trees and expression tables execute original ANM assets',()=>{
 const output = compileWasm([path.join(import.meta.dirname, 'message-visuals.cpp'), 'src/game/MessageVisuals.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);
 const directory = assets();
 runWasm(output, [...['text','pl00','boss01'].map(name=>path.join(directory,`raw/${name}.anm`))]);
});
