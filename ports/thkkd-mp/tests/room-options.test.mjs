import test from 'node:test';
import assert from 'node:assert/strict';
import {roomOptions} from '../web/room-options.mjs';
const base={netplayMode:'lan',netplayUrl:'ws://127.0.0.1:8175/?room=thkkdmp-test&run=1',netplayPlayerCount:2,netplayPlayer:0,
  netplaySpectator:false,netplaySeed:1,netplayDifficulty:1,netplayAdonisMode:0,netplayLoadouts:[{character:0,shot:0},{character:1,shot:1}]};
test('valid room options keep the existing contract',async()=>{
  const row=await roomOptions(base);assert.equal(row.count,2);assert.equal(row.local,0);assert.equal(row.delay,0);assert.equal(row.automatic,true);assert.deepEqual(row.selections,[0,4]);
});
test('room run, seat and loadout envelopes are enforced',async()=>{
  await assert.rejects(roomOptions({...base,netplayUrl:'ws://127.0.0.1:8175/?room=thkkdmp-test&run=0'}),/房间参数/);
  await assert.rejects(roomOptions({...base,netplayPlayer:2}),/房间参数/);
  await assert.rejects(roomOptions({...base,netplayLoadouts:[{character:0,shot:0}]}),/机体/);
  await assert.rejects(roomOptions({...base,netplayLoadouts:[{character:3,shot:0},{character:1,shot:1}]}),/机体/);
});
test('input timing and spectator identity are validated',async()=>{
  await assert.rejects(roomOptions({...base,netplayAdonisMode:1,netplayInputDelay:10}),/输入时序/);
  await assert.rejects(roomOptions({...base,netplayInputDelayAuto:'yes'}),/输入时序/);
  await assert.rejects(roomOptions({...base,netplayAllowWebsocketFallback:'yes'}),/输入时序/);
  await assert.rejects(roomOptions({...base,netplaySpectator:true,netplaySpectatorId:'short'}),/旁观身份/);
  const viewer=await roomOptions({...base,netplaySpectator:true,netplaySpectatorId:'viewer_12345678'});
  assert.equal(viewer.local,0);assert.equal(viewer.spectatorId,'viewer_12345678');
});
