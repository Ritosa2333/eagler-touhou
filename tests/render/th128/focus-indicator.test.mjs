import {assets, compileWasm, runWasm, ubsan, warnings} from '../../gameplay/th128/wasm.mjs';
import test from 'node:test';
import path from 'node:path';

test('original bullet80/79 focus indicator binds real child animation, follows player and exits on IRQ1',()=>{
 const output = compileWasm([path.join(import.meta.dirname, 'focus-indicator.cpp'), 'src/game/FocusIndicator.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp'], [...warnings, '-fexceptions', ...ubsan, '-sNODERAWFS=1']);

 const directory = assets();
 runWasm(output, [path.join(directory,'raw/bullet.anm')]);
});
