import {compileWasm, rawFiles, root, runWasm, ubsan, warnings} from '../../gameplay/th128/wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

test('native title pages 0/1/2 bind original roots and use real IRQ selection',()=>{
  const catalog=JSON.parse(fs.readFileSync(path.join(root,'local/catalog.json')));
  const raw=path.join(path.dirname(path.join(root,'local',catalog.variants.ja.manifest)),'raw');
  const title=path.join(raw,'title.anm');
  const version=path.join(raw,'title_v.anm');
  assert.equal(createHash('sha256').update(fs.readFileSync(title)).digest('hex'),
    '96e6a62d282b4f181db0548e3364d200d4633c3e8416ca3a0a9e02862de41ffd');
  const output = compileWasm([path.join(import.meta.dirname, 'native-title-menu.cpp'), 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp', 'src/game/FreezeRules.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);
  const run = runWasm(output, [title, version]);
  assert.match(run,/PASS native title pages 0\/1\/2 roots, IRQ selection, transition and return/);
});
