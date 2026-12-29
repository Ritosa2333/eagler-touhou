import {compileWasm, rawFiles, root, runWasm, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

test('bounded production bullet manager allocates real births and preserves explicit unsupported paths', () => {
  const profile = path.join(root, 'local/runtime/bullet-profile-8.bin');
  const raw = fs.readFileSync(profile);
  assert.equal(raw.length, 288);
  const provenance = JSON.parse(fs.readFileSync(path.join(root, 'local/runtime/bullet-profile-8.json'), 'utf8'));
  assert.equal(provenance.sha256, createHash('sha256').update(raw).digest('hex'));
  assert.equal(provenance.exeSha256, 'ba515750ece845b56640fe440592fc39ebb7bdd1ed87c541b67a19b148e767d4');

  for (const sanitized of [false, true]) {
    const flags = sanitized ? ubsan : [];
    const output = compileWasm([path.join(import.meta.dirname, 'bullet-manager.cpp'), 'src/game/BulletManager.cpp', 'src/game/BulletRules.cpp'], [...warnings, ...flags, ...rawFiles]);
    runWasm(output, [profile]);

  }
});
