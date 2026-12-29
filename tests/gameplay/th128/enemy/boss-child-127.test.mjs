import {compileWasm, rawFiles, root, runWasm, temporary, ubsan, warnings, readReport} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

test('boss child127 one-layer topology matches real bullet.anm',()=>{
  const fixture=readReport('boss-child-127-fixtures.json');
  assert.equal(fixture.schema,'th128-boss-child-127-fixtures/1');
  const bullet=path.join(root,fixture.source.bullet);
  const ascii=path.join(root,fixture.source.ascii);
  assert.equal(createHash('sha256').update(fs.readFileSync(bullet)).digest('hex'),fixture.source.bulletSha256);
  assert.equal(createHash('sha256').update(fs.readFileSync(ascii)).digest('hex'),fixture.source.asciiSha256);
  const spawns=fixture.root127.script.commands.filter(c=>c.opcode===88);
  assert.deepEqual(spawns.map(c=>[c.time,Buffer.from(c.raw,'hex').readUInt32LE(0)]),[[0,126],[1,121]]);
  assert.equal(fixture.root127.script.commands.some(c=>c.opcode===88&&c.time>1),false);
  assert.equal(fixture.child126.script.commands.some(c=>c.opcode===88),false);
  assert.equal(fixture.child121.script.commands.some(c=>c.opcode===88),false);
  assert.equal(fixture.child126.layer,16);
  assert.equal(fixture.child126.sprite,313);
  assert.equal(fixture.child126.spriteBank,11);
  assert.equal(fixture.child121.sprite,452);
  assert.equal(fixture.child121.layer,16);
  assert.equal(fixture.source.child126Op88FileOffset,705524);
  const mutated=Buffer.from(fs.readFileSync(bullet));
  assert.equal(mutated.readUInt32LE(fixture.source.child126Op88FileOffset),126);
  mutated.writeUInt32LE(125,fixture.source.child126Op88FileOffset);
  const mutatedPath=temporary('boss-child-127-unknown-125.anm');

  fs.writeFileSync(mutatedPath,mutated);
  const output = compileWasm([path.join(import.meta.dirname, 'boss-child-127.cpp'), 'src/game/EnemyVisuals.cpp', 'src/animation/AnmLogic.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);
  const run = runWasm(output, [bullet, ascii, mutatedPath]);
  assert.match(run,/PASS boss child127 t0\/t1 births, ascii313, parent pose\/layer\/slot, reload\/retire and budget/);
});
