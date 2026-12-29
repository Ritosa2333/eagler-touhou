import {compileWasm, rawFiles, root, runWasm, stageSources} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('world reaches original first birth through linked ECL and stops unimplemented behavior',()=>{
  const output = compileWasm([path.join(import.meta.dirname, 'stage-world.cpp'), ...stageSources], ['-fexceptions', ...rawFiles]);

  const local=path.join(root,'local');
  const catalog=JSON.parse(fs.readFileSync(path.join(local,'catalog.json'),'utf8'));
  const manifestPath=path.join(local,catalog.variants.ja.manifest);
  const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
  const files=manifest.ecl.map(item=>path.join(path.dirname(manifestPath),'raw',item.name));
  const result = runWasm(output, [...files]);

  assert.match(result,/actual script-driven birth/);
  console.log(result);
});
