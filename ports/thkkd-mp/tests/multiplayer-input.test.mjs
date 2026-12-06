import assert from 'node:assert/strict';
import {test} from 'node:test';
import {normalizeInput,packInput,unpackInput,equalInput} from '../web/multiplayer-input.mjs';
import {encodeMultiplayerReplay,decodeMultiplayerReplay,MULTIPLAYER_REPLAY_VERSION} from '../web/multiplayer-replay.mjs';
import {Input} from '../web/input.mjs';
const header={schema:'thkkd/multiplayer-replay/1',version:MULTIPLAYER_REPLAY_VERSION,session:{count:2,host:0,difficulty:1,seed:12345,selections:[0,4],challenge:false},initial:{players:[{lives:2,bombs:2,power:200},{lives:2,bombs:2,power:200}],oxygen:0,hydrogen:128,random:12345,digest:'2'.repeat(64)},ending:'stopped'};
test('数字按键与坐标通道按float32原字节往返',()=>{
  for(const input of [0,1023,{buttons:16,mode:1,x:.31,y:-.77},{buttons:64,mode:4,x:24.125,y:-300.75,unlimited:false},{buttons:32,mode:3,x:32768,y:-32768,unlimited:true,touchBomb:true}]){
    const normalized=normalizeInput(input);assert.deepEqual(unpackInput([...packInput(input)]),normalized);assert.ok(equalInput(input,normalized));
  }
});
test('边界拒绝非有限轴、未知模式、越界摇杆和未知标志',()=>{
  for(const input of [-1,1024,{buttons:0,mode:1,x:2,y:0},{buttons:0,mode:2,x:0,y:0},{buttons:0,mode:3,x:NaN,y:0},{buttons:0,mode:4,x:Infinity,y:0},{buttons:0,mode:3,x:32769,y:0},{buttons:0,mode:0,x:1,y:0}])assert.throws(()=>packInput(input));
  assert.throws(()=>unpackInput([1<<30,0,0]));assert.throws(()=>unpackInput([3<<16,0x7f800000,0]));
});
test('多人录像自动声明坐标编码并保留混合输入',async()=>{
  const inputs=[[16,16],[{buttons:16,mode:4,x:.1,y:40},16],[{buttons:16,mode:3,x:0,y:0,unlimited:true},{buttons:64,mode:1,x:-.5,y:.3}],[0,0]],bytes=await encodeMultiplayerReplay(header,inputs),record=await decodeMultiplayerReplay(bytes);
  assert.equal(record.header.inputEncoding,'frame-v1');assert.deepEqual(record.inputs,inputs.map(row=>row.map(normalizeInput)));assert.deepEqual(await encodeMultiplayerReplay(record.header,record.inputs),bytes);
  const altered=bytes.slice();altered[altered.length-40]^=1;await assert.rejects(decodeMultiplayerReplay(altered),/校验/);
});
test('纯按键录像继续使用原紧凑编码',async()=>{
  const bytes=await encodeMultiplayerReplay(header,[[1,2],[16,32]]),record=await decodeMultiplayerReplay(bytes);assert.equal(record.header.inputEncoding,undefined);assert.deepEqual(record.inputs,[[1,2],[16,32]]);assert.deepEqual(await encodeMultiplayerReplay({...header,inputEncoding:'frame-v1'},record.inputs),bytes);
});
test('联机版本不同时拒绝录像',async()=>{
  const bytes=await encodeMultiplayerReplay(header,[[1,2],[16,32]]),view=new DataView(bytes.buffer),size=view.getUint32(8,true),json=JSON.parse(new TextDecoder().decode(bytes.subarray(16,16+size)));
  json.version='0.99';const metadata=new TextEncoder().encode(JSON.stringify(json));assert.equal(metadata.length,size);bytes.set(metadata,16);
  await assert.rejects(decodeMultiplayerReplay(bytes),/多人录像联机版本不匹配/);
});
test('触点增量每个新输入帧消费一次，暂停清除残留设备移动',()=>{
  const input=Object.assign(Object.create(Input.prototype),{options:{touchEnabled:true,touchMovementMode:'touch'},pointers:new Map([[7,{}]]),mpDeltaX:31.5,mpDeltaY:-10,isGameplay:()=>true});
  assert.deepEqual(input.captureMultiplayer(16),{buttons:16,mode:4,x:31.5,y:-10,unlimited:false,touchUsed:true,touchBomb:false});
  assert.deepEqual(input.captureMultiplayer(16),{buttons:16,mode:3,x:0,y:0,unlimited:false,touchUsed:true,touchBomb:false});
  input.mpDeltaX=100;input.isGameplay=()=>false;assert.equal(input.captureMultiplayer(256),256);input.isGameplay=()=>true;assert.equal(input.captureMultiplayer(0).x,0);assert.equal(input.mpCaptureActive,true);
});
