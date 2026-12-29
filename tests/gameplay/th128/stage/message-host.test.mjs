import {assets, compileWasm, rawFiles, runWasm, ubsan, warnings} from '../wasm.mjs';
import test from 'node:test';
import path from 'node:path';

test('original MSG executes authored clock/wait/release rather than a fixed delay or fake ECL success',()=>{
 const output = compileWasm([path.join(import.meta.dirname, 'message-host.cpp'), 'src/game/MessageHost.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);
 const directory = assets();
 runWasm(output, [path.join(directory,'raw/st_a1.msg')]);
});
