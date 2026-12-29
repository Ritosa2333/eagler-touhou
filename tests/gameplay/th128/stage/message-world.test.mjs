import {assets, compileWasm, rawFiles, runWasm, ubsan, warnings, stageSources} from '../wasm.mjs';
import test from 'node:test';
import path from 'node:path';

test('original418/419 use the live message gate and preserve the first Boss release before dialogue ends',()=>{
 const output = compileWasm([path.join(import.meta.dirname, 'message-world.cpp'), ...stageSources, 'src/game/MessageHost.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);
 const directory = assets();
 runWasm(output, [path.join(directory,'raw/st_a1.msg')]);
});
