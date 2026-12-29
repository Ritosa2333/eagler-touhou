import {compileWasm, runWasm, warnings, ubsan, rawFiles, assets, root, profileBytes, bulletSources} from '../wasm.mjs';
import path from 'node:path';
import test from 'node:test';

test('Type25 keeps the source cancellation effect after a single live conversion', () => {
  const files = [
    path.join(root, 'local/runtime/bullet-profile-8.bin'), profileBytes(25), path.join(assets(), 'raw/bullet.anm'),
  ];
  const output = compileWasm([path.join(import.meta.dirname, 'type25-conversion.cpp'), ...bulletSources],
    [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);
  runWasm(output, files);
});
