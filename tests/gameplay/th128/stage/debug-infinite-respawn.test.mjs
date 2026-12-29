import {compileWasm, rawFiles, root, runWasm, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('debug respawn gate uses the real beginRespawn low/legal motivation branch', () => {
  const output = compileWasm([path.join(import.meta.dirname, 'debug-infinite-respawn.cpp'), 'src/game/PlayerHitHost.cpp', 'src/game/PlayerHitRules.cpp', 'src/game/PlayerRules.cpp', 'src/game/PlayerDeathRules.cpp', 'src/game/PlayerRespawnRules.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

  const catalog = JSON.parse(fs.readFileSync(path.join(root, 'local/catalog.json'), 'utf8'));
  const raw = path.join(path.dirname(path.join(root, 'local', catalog.variants.ja.manifest)), 'raw');
  const run = runWasm(output, [path.join(raw, 'pl00.anm')]);
  assert.match(run, /PASS debug respawn gate boundary/);
});
