import {compileWasm, runWasm, warnings, ubsan, rawFiles, assets} from '../wasm.mjs';
import path from 'node:path';
import test from 'node:test';

test('Extra spell art and ordinary spell art stay separate across stages', () => {
  const output = compileWasm([path.join(import.meta.dirname, 'extra-spell-material.cpp'), 'src/game/SpellVisuals.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp'],
    [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);
  runWasm(output, ['bullet', 'boss01', 'text', 'ascii', 'card', 'pl00', 'boss04'].map(name => path.join(assets(), 'raw', name + '.anm')));
});
