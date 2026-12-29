import {assets, compileWasm, rawFiles, runWasm, temporary, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

const le32=(hex)=>Buffer.from(hex,'hex').readUInt32LE(0);

test('boss child197 one-layer topology matches real bullet.anm',()=>{
  const generation=assets('ja');
  const bullet=path.join(generation,'raw/bullet.anm');
  const metadata=JSON.parse(fs.readFileSync(path.join(generation,'animations/bullet.json')));
  const scripts=metadata.scripts;
  const spawns=scripts[197].commands.filter(c=>c.opcode===88);
  assert.deepEqual(spawns.map(c=>[c.time,le32(c.raw)]),[[0,194],[3,195],[4,196]]);
  assert.equal(scripts[197].commands.filter(c=>c.opcode===88).length,3);
  assert.equal(scripts[194].commands.some(c=>c.opcode===88),false);
  assert.equal(scripts[195].commands.some(c=>c.opcode===88),false);
  assert.equal(scripts[196].commands.some(c=>c.opcode===88),false);
  const op3=(index)=>scripts[index].commands.find(c=>c.opcode===3);
  const layer=(index)=>scripts[index].commands.find(c=>c.opcode===68);
  const mode=(index)=>scripts[index].commands.find(c=>c.opcode===67);
  assert.equal(le32(op3(194).raw),472);
  assert.equal(le32(layer(194).raw),6);
  assert.equal(mode(194),undefined);
  assert.equal(le32(op3(195).raw),473);
  assert.equal(le32(layer(195).raw),4);
  assert.equal(le32(mode(195).raw),1);
  assert.equal(le32(op3(196).raw),473);
  assert.equal(le32(layer(196).raw),6);
  assert.equal(le32(mode(196).raw),1);
  for(const index of [194,195,196]) assert.ok(scripts[index].commands.some(c=>c.time===30&&c.opcode===1));
  const loop=scripts[197].commands.find(c=>c.opcode===4);
  assert.ok(loop&&loop.time===6&&le32(loop.raw)===0x18,'actual S197 op4 loop target');

  const bulletBytes=Buffer.from(fs.readFileSync(bullet));
  const scriptOffset=scripts[197].offset;
  const firstSpawn=Buffer.from('58000c0000000000c2000000','hex');
  const at=bulletBytes.indexOf(firstSpawn,scriptOffset);
  assert.ok(at>=0,'S197 t0 op88 child194 raw location');
  assert.equal(bulletBytes.readUInt32LE(at+8),194);
  const mutated=Buffer.from(bulletBytes);
  mutated.writeUInt32LE(193,at+8);
  assert.equal(createHash('sha256').update(bulletBytes).digest('hex'),'9860822687f33e740f2a5e1fb25a4b05cf27b0fc6d15ed9626fb903986f7784c');
  const mutatedPath=temporary('boss-child-197-unknown-193.anm');

  fs.writeFileSync(mutatedPath,mutated);
  const output = compileWasm([path.join(import.meta.dirname, 'boss-child-197.cpp'), 'src/game/EnemyVisuals.cpp', 'src/animation/AnmLogic.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);
  const run = runWasm(output, [bullet, mutatedPath]);
  assert.match(run,/PASS boss child197 t0\/t3\/t4 births, layers\/sprites, parent pose, lifecycle\/retire and unknown reject/);
});
