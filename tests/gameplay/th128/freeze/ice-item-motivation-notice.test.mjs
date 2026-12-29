import {compileWasm, runWasm, warnings, ubsan, rawFiles, assets, root, coreSources} from '../wasm.mjs';
import path from 'node:path';
import test from 'node:test';

test('Ice items grant a single motivation notice at the threshold and keep sound order', () => {
  const output = compileWasm([path.join(import.meta.dirname, 'ice-item-motivation-notice.cpp'), ...coreSources('src/runtime/WorldExports.cpp')],
    [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);
  runWasm(output, [
    ...['front.anm', 'bullet.anm', 'enemy.anm'].map(name => path.join(assets(), 'raw', name)),
    path.join(root, 'local/runtime/bullet-profile-8.bin'),
  ]);
});
