import {testFile, artifact} from '../port.mjs';
import {compile} from '../compile.mjs';
import test from'node:test';import assert from'node:assert/strict';import fs from'node:fs';import path from'node:path';import{pathToFileURL}from'node:url';
const folder=artifact('bullet-gate-tests');fs.mkdirSync(folder,{recursive:true});
const built=compile([testFile('fixtures/bullet-gate.cpp'),'-std=c++20','-O2','-o',path.join(folder,'core.mjs'),'-sMODULARIZE=1','-sEXPORT_ES6=1','-sENVIRONMENT=node','-sEXPORTED_FUNCTIONS=["_reset","_tick"]','-sEXPORTED_RUNTIME_METHODS=["HEAPF32"]']);assert.equal(built.status,0,built.stderr||built.stdout);
const create=(await import(pathToFileURL(path.join(folder,'core.mjs')).href)).default,native=JSON.parse(fs.readFileSync(new URL('../fixtures/bullet-gate-original.json',import.meta.url)));
test('timer-only400 gates match636 native callbacks including decrement-before-complete and fractional rate',async()=>{for(const row of native.rows){const c=await create();c._reset(row.duration,row.rate);for(const frame of row.frames){const p=c._tick()/4;assert.deepEqual([...c.HEAPF32.subarray(p,p+4)],[frame.remaining,frame.value,frame.active,frame.completed],`duration${row.duration} rate${row.rate} frame${frame.tick}`);}}});
