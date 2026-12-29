import {compileWasm, rawFiles, root, runWasm, stageSources} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('actual first-stage 501 constructs a bullet through the required host and stops before an unimplemented update', () => {
  const output = compileWasm([path.join(import.meta.dirname, 'world-emission.cpp'), ...stageSources], ['-Wall', '-Wextra', '-fexceptions', ...rawFiles]);

  const local = path.join(root, 'local');
  const catalog = JSON.parse(fs.readFileSync(path.join(local, 'catalog.json'), 'utf8'));
  const manifestPath = path.join(local, catalog.variants.ja.manifest);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const resources = manifest.ecl.map(item => path.join(path.dirname(manifestPath), 'raw', item.name));
  const run = runWasm(output, [...resources, path.join(local, 'runtime/bullet-profile-8.bin')]);
  assert.match(run, /ACTUAL first emission script=43 type=8 color=10/);
  console.log(run);
});
