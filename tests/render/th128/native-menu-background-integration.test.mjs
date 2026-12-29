import {compileWasm, rawFiles, root, runWasm, ubsan, warnings} from '../../gameplay/th128/wasm.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

test('production menu background/header integration and transactional rejection', () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(root, 'local/catalog.json'), 'utf8'));
  const raw = path.join(path.dirname(path.join(root, 'local', catalog.variants.ja.manifest)), 'raw');
  const output = compileWasm([path.join(import.meta.dirname, 'menu-background-integration.cpp'), 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp', 'src/game/FreezeRules.cpp'], ['-Isrc/runtime', ...warnings, '-fexceptions', ...ubsan, ...rawFiles]);
  const run = runWasm(output, [path.join(raw, 'title.anm'), path.join(raw, 'title_v.anm')]);
  assert.match(run, /PASS production menu background retirement and authored headers/);
  assert.match(run, /PASS production rejection preserves state\/owners and reset clears header timers/);
});
