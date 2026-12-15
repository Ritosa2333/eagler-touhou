import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeReplay,decodeReplay,packReplayFrame,unpackReplayFrame} from '../web/native-replay.mjs';
import {packTouch} from '../web/touch-input.js';
import {gzipSync} from 'node:zlib';

test('native replay retains both players and touch input and rejects corruption',async()=>{
 const rows=[[0,512],[packTouch(64,{active:true,begin:true,x:21,y:-16}),32]];
 const bytes=await encodeReplay(rows,true,Uint8Array.of(1,2,3));
 const parsed=await decodeReplay(bytes);assert.deepEqual(parsed.rows,rows);assert.deepEqual(parsed.native,[1,2,3]);
 const corrupt=bytes.slice();corrupt[10]^=1;
 await assert.rejects(decodeReplay(corrupt),/校验/);
 await assert.rejects(decodeReplay(bytes.subarray(0,bytes.length-1)),/校验/);
 await assert.rejects(decodeReplay(new TextEncoder().encode('{}')),/格式/);
});

test('legacy JSON recordings still decode with their checksum',async()=>{
 const rows=[[0,512],[32,0]],native=[1,2,3];
 const body=new TextEncoder().encode(JSON.stringify({schema:'eagler-th03-native/1',focus:true,rows,native}));
 const sha=Buffer.from(await crypto.subtle.digest('SHA-256',body)).toString('hex');
 const bytes=new TextEncoder().encode(JSON.stringify({sha,body:Array.from(body)}));
 const replay=await decodeReplay(bytes);assert.deepEqual(replay.rows,rows);assert.deepEqual(replay.native,native);
 const damaged=JSON.parse(new TextDecoder().decode(bytes));damaged.body[10]^=1;
 await assert.rejects(decodeReplay(new TextEncoder().encode(JSON.stringify(damaged))),/校验/);
});

test('one minute of held and changing keyboard input stays within a few KiB',async()=>{
 const rows=Array.from({length:3385},(_,i)=>[i%120<60?32:33,i%180<90?0:16]);
 const native=Uint8Array.from(rows.flatMap(row=>row));
 const bytes=await encodeReplay(rows,true,native);
 assert(bytes.length<4096,`one minute used ${bytes.length} bytes`);
 assert.deepEqual((await decodeReplay(bytes)).rows,rows);
});

test('touch coordinates and charge history survive compression exactly',async()=>{
 const rows=Array.from({length:3385},(_,i)=>[packTouch(32,{active:true,begin:i===0,x:i%640-320,y:i%400-200}),0,[i%17*16,i%12,-1,4],[0,0,-1,0]]);
 const bytes=await encodeReplay(rows,true,Uint8Array.of(1));
 assert.deepEqual((await decodeReplay(bytes)).rows,rows);
 assert(bytes.length<65536,`moving touch input used ${bytes.length} bytes`);
});

test('truncated headers, unknown versions and excessive inflated data are rejected',async()=>{
 const valid=await encodeReplay([[0,0]],true,Uint8Array.of(1));
 await assert.rejects(decodeReplay(valid.subarray(0,40)),/格式/);
 const unknown=valid.slice();unknown[7]=51;
 await assert.rejects(decodeReplay(unknown),/格式/);
 const oversized=new Uint8Array(40+gzipSync(Buffer.alloc(24*1024*1024+1)).length);
 oversized.set(valid.subarray(0,40));oversized.set(gzipSync(Buffer.alloc(24*1024*1024+1)),40);
 await assert.rejects(decodeReplay(oversized),/大小/);
});

test('solo replay validates input and initial files while preserving legacy multiplayer',async()=>{
 const rows=[[32,32,0,packTouch(0,{active:true,x:-10,y:4}),1],[0,0,0,0,0]];
 const files={'YUME.CFG':[1,2,3],'YUME.NEW.NEM':[7,8,9],'PODD.CFG':[4,5,6]},bytes=await encodeReplay(rows,true,Uint8Array.of(5),{mode:'solo',files});
 const replay=await decodeReplay(bytes);assert.equal(replay.mode,'solo');assert.deepEqual(replay.rows,rows);assert.deepEqual(replay.files,files);
 const invalid=await encodeReplay([[64,0,0,0,1]],true,Uint8Array.of(5),{mode:'solo',files});await assert.rejects(decodeReplay(invalid),/无效/);
 const badFile=await encodeReplay(rows,true,Uint8Array.of(5),{mode:'solo',files:{'../config':[1]}});await assert.rejects(decodeReplay(badFile),/无效/);
});

test('multiplayer replay preserves charge releases and rejects malformed samples',async()=>{
 const rows=[[0,512],[32,0,[512,2,-1,4],[0,0,1024,5]]];
 const bytes=await encodeReplay(rows,true,Uint8Array.of(7));
 assert.deepEqual((await decodeReplay(bytes)).rows,rows);
 const invalid=await encodeReplay([[0,0,[0,0,1024,4],[0,0,-1,0]]],true,Uint8Array.of(7));
 await assert.rejects(decodeReplay(invalid),/无效/);
});

test('multiplayer replay preserves and validates room difficulty and seed',async()=>{
 const rows=[[0,0]],native=Uint8Array.of(7);
 const replay=await decodeReplay(await encodeReplay(rows,true,native,{difficulty:3,seed:1234}));
 assert.equal(replay.difficulty,3);assert.equal(replay.seed,1234);
 await assert.rejects(decodeReplay(await encodeReplay(rows,true,native,{difficulty:4})),/无效/);
 await assert.rejects(decodeReplay(await encodeReplay(rows,true,native,{seed:-1})),/无效/);
});

test('standalone match retains exact native input, pause, surrender and per-seat charge',async()=>{
 const rows=[
  {inputs:[128,0],native:null,appliedInputs:[128,0],charge:undefined,surrender:undefined,round:0},
  {inputs:[512,0],native:[0,0,0,0],appliedInputs:[0,0],charge:[[0,0,-1,0],[0,0,-1,0]],surrender:[0,false],round:1},
 ];
 const options={inputFormat:'confirmed-match/1'};
 const replay=await decodeReplay(await encodeReplay(rows.map(packReplayFrame),true,Uint8Array.of(1),options));
 assert.deepEqual(replay.rows.map(unpackReplayFrame),rows);
 await assert.rejects(decodeReplay(await encodeReplay([[0,0]],true,Uint8Array.of(1),options)),/无效/);
 await assert.rejects(decodeReplay(await encodeReplay(rows.map(packReplayFrame),true,Uint8Array.of(1),{inputFormat:'confirmed-match/2'})),/无效/);
});
