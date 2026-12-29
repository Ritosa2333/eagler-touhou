import {compileWasm, runWasm, warnings, ubsan, rawFiles, root, stageSources} from '../wasm.mjs';
import path from 'node:path';
import test from 'node:test';

for (const [file, name] of [
  ['ecl529-selector4', 'Selector 4 accelerates the active bullets inside the open radius'],
  ['ecl529-selector4-mutation', 'Selector 4 applies speed changes atomically and leaves selector 2 unchanged'],
]) {
  test(name, () => {
    const output = compileWasm([path.join(import.meta.dirname, file + '.cpp'), ...stageSources],
      [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);
    runWasm(output, [path.join(root, 'local/runtime/bullet-profile-8.bin')]);
  });
}
