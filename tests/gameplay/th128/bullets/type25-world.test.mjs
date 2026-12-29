import {compileWasm, runWasm, warnings, ubsan, rawFiles, assets, root, profileBytes, coreSources} from '../wasm.mjs';
import path from 'node:path';
import test from 'node:test';

test('Type25 ECL conversion renders a primary and a secondary draw in each session', () => {
  const raw = path.join(assets(), 'raw');
  const files = [
    path.join(root, 'local/runtime/bullet-profile-8.bin'), profileBytes(25), profileBytes(30),
    ...['bullet.anm', 'enemy.anm', 'logo_a1_3.anm', 'pl00a.sht'].map(name => path.join(raw, name)),
  ];
  const output = compileWasm([path.join(import.meta.dirname, 'type25-world.cpp'), ...coreSources()],
    [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);
  runWasm(output, files);
});
