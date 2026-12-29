import {assets, compileWasm, rawFiles, runWasm, temporary, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

const le32=(hex)=>Buffer.from(hex,'hex').readUInt32LE(0);
const families=[
  {root:193,children:[190,191,192],layers:[6,4,6],sprites:[472,473,473],modes:[0,1,1]},
  {root:201,children:[198,199,200],layers:[6,4,6],sprites:[472,473,473],modes:[0,1,1]},
  {root:205,children:[202,203,204],layers:[6,4,6],sprites:[472,473,473],modes:[0,1,1]},
  {root:213,children:[210,211,212],layers:[6,4,6],sprites:[472,473,473],modes:[0,1,1]},
  {root:217,children:[214,215,216],layers:[6,4,6],sprites:[472,473,473],modes:[0,1,1]},
];

test('boss child families 193/201/205/213/217 first-generation tick identity',()=>{
  const generation=assets('ja');
  const bulletPath=path.join(generation,'raw/bullet.anm');
  const metadata=JSON.parse(fs.readFileSync(path.join(generation,'animations/bullet.json')));
  const scripts=metadata.scripts;
  for(const family of families){
    const rootScript=scripts[family.root];
    const spawns=rootScript.commands.filter(c=>c.opcode===88);
    assert.deepEqual(spawns.map(c=>[c.time,le32(c.raw)]),[[0,family.children[0]],[3,family.children[1]],[4,family.children[2]]],`${family.root} authored t0/t3/t4`);
    assert.equal(spawns.length,3,`${family.root} one-layer spawn count`);
    for(let index=0;index<3;index++){
      const child=scripts[family.children[index]];
      assert.equal(child.commands.some(c=>c.opcode===88),false,`${family.children[index]} must not nest`);
      const sprite=child.commands.find(c=>c.opcode===3);
      const layer=child.commands.find(c=>c.opcode===68);
      const mode=child.commands.find(c=>c.opcode===67);
      assert.equal(le32(sprite.raw),family.sprites[index],`${family.children[index]} sprite`);
      assert.equal(le32(layer.raw),family.layers[index],`${family.children[index]} layer`);
      if(family.modes[index]===0) assert.equal(mode,undefined,`${family.children[index]} mode0`);
      else assert.equal(le32(mode.raw),family.modes[index],`${family.children[index]} mode`);
      assert.ok(child.commands.some(c=>c.time===30&&c.opcode===1),`${family.children[index]} authored retirement`);
    }
    const loop=rootScript.commands.find(c=>c.opcode===4);
    assert.ok(loop&&loop.time===6&&le32(loop.raw)===0x18,`${family.root} authored op4 loop`);
  }

  const bulletBytes=Buffer.from(fs.readFileSync(bulletPath));
  assert.equal(createHash('sha256').update(bulletBytes).digest('hex'),'9860822687f33e740f2a5e1fb25a4b05cf27b0fc6d15ed9626fb903986f7784c');
  const first=scripts[193].commands.find(c=>c.opcode===88&&c.time===0);
  const raw=Buffer.concat([Buffer.from('58000c0000000000','hex'),Buffer.from(first.raw,'hex')]);
  assert.equal(raw.length,12);
  assert.equal(raw.readUInt32LE(8),190);
  const at=bulletBytes.indexOf(raw,scripts[193].offset);
  assert.ok(at>=0,'root193 first spawn raw location');
  const mutated=Buffer.from(bulletBytes);
  mutated.writeUInt32LE(189,at+8);
  const mutatedPath=temporary('boss-child-family-matrix-unknown-193.anm');

  fs.writeFileSync(mutatedPath,mutated);
  const output = compileWasm([path.join(import.meta.dirname, 'boss-child-family-matrix.cpp'), 'src/game/EnemyVisuals.cpp', 'src/animation/AnmLogic.cpp'], [...warnings, '-fexceptions', ...ubsan, ...rawFiles]);
  const run = runWasm(output, [bulletPath, mutatedPath]);
  assert.match(run,/PASS boss child families 193\/201\/205\/213\/217 first-gen tick births, identity retirement, pose, layers\/sprites\/modes and removal/);
});
