import {compileWasm, rawFiles, root, runWasm, ubsan, warnings, bits, readReport} from '../../gameplay/th128/wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

test('enemy appearance bounds are proved from the complete constant-size ANM subset, not guessed hitboxes',()=>{
  for(const sanitize of [false,true]){
  const output = compileWasm([path.join(import.meta.dirname, 'appearance-bounds.cpp'), 'src/game/AppearanceBounds.cpp', 'src/animation/AnmLogic.cpp'], [...warnings, ...(sanitize?ubsan:[]), ...rawFiles]);

  const catalog=JSON.parse(fs.readFileSync(path.join(root,'local/catalog.json'),'utf8'));
  const asset=path.join(path.dirname(path.join(root,'local',catalog.variants.ja.manifest)),'raw/enemy.anm');
  runWasm(output, [asset, path.join(path.dirname(asset),'boss01.anm')]);

  const report = readReport('enemy-appearance-fixtures.json', 'enemy_appearance_probe.py');
  assert.equal(report.executable.sha256,report.executable.sha256After);

  const input=[],expected=[];
  for(const sample of report.cases){
    input.push([sample.width,sample.height,sample.scaleX,sample.scaleY].map(bits).join(' '));
    const raw=Buffer.from(sample.memory.bounds.after,'hex');expected.push(`${raw.readUInt32LE()} ${raw.readUInt32LE(4)}`);
  }
  input.push([NaN,32,1,1].map(bits).join(' '));expected.push('none');
  input.push([32,32,10000,1].map(bits).join(' '));expected.push('none');
  input.push([32,32,256,1].map(bits).join(' '));expected.push('none');
  const samples = runWasm(output, [], input.join('\n')+'\n');
  assert.deepEqual(samples.stdout.trim().split(/\r?\n/),expected);
  }
});
