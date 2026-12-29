import {testFile, artifact} from '../port.mjs';
import {compile} from '../compile.mjs';
import test from'node:test';import assert from'node:assert/strict';import fs from'node:fs';import path from'node:path';import{pathToFileURL}from'node:url';
const folder=artifact('laser-acceleration-tests');fs.mkdirSync(folder,{recursive:true});
const built=compile([testFile('fixtures/laser-acceleration.cpp'),'src/game/Laser.cpp','-std=c++20','-O2','-o',path.join(folder,'core.mjs'),'-sMODULARIZE=1','-sEXPORT_ES6=1','-sENVIRONMENT=node','-sEXPORTED_FUNCTIONS=["_begin","_tick","_snapshot"]','-sEXPORTED_RUNTIME_METHODS=["HEAPF32"]']);assert.equal(built.status,0,built.stderr||built.stdout);
const create=(await import(pathToFileURL(path.join(folder,'core.mjs')).href)).default,native=JSON.parse(fs.readFileSync(new URL('../fixtures/laser-acceleration-original.json',import.meta.url)));
test('native laser4/8 accelerations match240 callbacks, fractional timers, duration0 and Moving polar no-op',async()=>{
  for(const row of native.rows){const c=await create();c._begin(row.kind,row.extension,row.duration,row.a,row.b,row.rate);for(let i=1;i<row.frames.length;i++){c._tick();const values=[...c.HEAPF32.subarray(c._snapshot(row.extension)/4,c._snapshot(row.extension)/4+8)],f=row.frames[i],expected=[f.speed,f.angle,...f.velocity,f.active,...f.timer];values.forEach((v,j)=>assert.ok(Math.abs(v-expected[j])<.00001,`kind${row.kind} extension${row.extension} rate${row.rate} tick${i} field${j}: ${v} != ${expected[j]}`));}}
});
