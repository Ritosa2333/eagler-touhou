import {loadGame} from '../port.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as flush} from 'node:timers/promises';
const {multiplayerHeldInput, createMultiplayerRuntime} = await loadGame('src/multiplayer.mjs');
const {inspectMultiplayerReplay} = await loadGame('src/multiplayer-replay.mjs');

test('multiplayer keyboard, mapped gamepad and touch preserve Retry, Enter and movement for native ownership',()=>{
 for(const retry of [0x2000,0x200000]){
  assert.equal(multiplayerHeldInput({held:retry,ui:retry}),0x2000);
  assert.equal(multiplayerHeldInput({},retry),0x2000);
  assert.equal(multiplayerHeldInput({},0,retry),0x2000);
  assert.equal(multiplayerHeldInput({held:retry|64,ui:0x80000}),0x3040);
 }
 assert.equal(multiplayerHeldInput({},0x80000|32),0x1020);
 assert.equal(multiplayerHeldInput({},0,0x80000|16),0x1010);
});

test('replays using the former pause/retry or partial challenge rules require their original runtime',()=>{
 const bytes=new Uint8Array(200),view=new DataView(bytes.buffer),u32=(offset,value)=>view.setUint32(offset,value,true);
 bytes.set(new TextEncoder().encode('EAGLRPY1'));bytes[20]=2;
 for(const [offset,value] of [[8,1],[12,12],[24,128],[28,1],[32,1],[40,0x4d323154],[44,1],[48,8],[80,6],[84,2],[136,1],[168,1]])u32(offset,value);
 assert.equal(inspectMultiplayerReplay(bytes,{validate:()=>true}).playerCount,2);
 for(const version of [6,7]){u32(48,version);assert.throws(()=>inspectMultiplayerReplay(bytes,{validate:()=>true}),/录像版本/);}
});

async function harness(t,world) {
 const calls=[],errors=[],events=[],calibration=[],HEAPU8=new Uint8Array(8192);
 const status=new Uint32Array(HEAPU8.buffer,0,24);
 status[3]=5100;status[12]=1;status[13]=1;
 HEAPU8.set(new TextEncoder().encode(JSON.stringify(world)),1024);
 const saving=Promise.withResolvers(),loading=Promise.withResolvers();
 const core={
  HEAPU8,_malloc:()=>4096,_free(){},_th12_mp_status:()=>0,_th12_mp_state:()=>1024,
  _th12_mp_rollback_status:()=>128,_th12_mp_calibration_status:()=>{calibration.push(status[12]);return 256;},
  _th12_mp_configure:()=>1,_th12_mp_connect:()=>1,_th12_mp_start:()=>1,_th12_mp_stop(){},
  _th12_mp_step:()=>{calls.push('step');return 1;},_th12_mp_stage_needed:()=>0,
  _th12_mp_sounds_count:()=>0,_th12_mp_sounds:()=>512,_th12_mp_sounds_clear(){},
  _th12_mp_replay_encode:()=>{calls.push('save');return 1;},_th12_mp_replay_data:()=>512,
  _th12_mp_pump:()=>{calls.push('pump');return 1;},
  _th12_mp_restart:()=>{calls.push('restart');status[12]++;return 1;},
 };
 let started=false;
 const runtime=createMultiplayerRuntime({
  core,manifest:{game:'th12',product:'th12mp',variant:'multiplayer',profile:'multiplayer',
   features:{multiplayer:true},execution:{sha256:'a'.repeat(64)}},
  getOptions:()=>({netplayMode:'lan',netplayUrl:'ws://localhost:8765/?room=test&run=1',
   netplayPlayerCount:2,netplayPlayer:0,netplaySeed:123,netplayDifficulty:3,
   netplayLoadouts:[{character:0,shot:0},{character:1,shot:1}],netplayAdonisMode:1,netplayPredictionLimit:0}),
  emit:event=>events.push(event),store:()=>({write:()=>saving.promise,async sync(){}}),
  loadStage:async stage=>{if(started){calls.push(['load',stage]);await loading.promise;}},
  onError:error=>errors.push(error),onExit:async()=>calls.push('exit'),
 });
 t.after(()=>runtime.stop());await runtime.launch();started=true;calls.length=0;
 return {runtime,calibration,calls,errors,events,status,completeSave:saving.resolve,completeLoad:loading.resolve};
}

test('unconfirmed restart cannot load stage 1, even if a terminal flag is set',async t=>{
 for(const world of [
  {restart:1,finished:1,paused:0,menuConfirm:0,menuAction:0,menuSelection:0},
  {restart:1,finished:1,paused:1,menuConfirm:1,menuAction:3,menuSelection:1},
  {restart:1,finished:1,paused:1,menuConfirm:1,menuAction:1,menuSelection:0},
 ]){
  const h=await harness(t,{...world,stage:6,players:[]});h.runtime.tick();h.completeSave();await flush();
  assert.deepEqual(h.calls,['step','save']);assert.equal(h.errors.length,1);assert.match(h.errors[0].message,/未确认/);
  h.runtime.tick();assert.deepEqual(h.calls,['step','save','pump'],'a retired run only pumps transport while its exit is pending');
 }
});

test('confirmed retry saves and loads once, freezes simulation and retains restart provenance',async t=>{
 const h=await harness(t,{restart:1,finished:1,paused:1,menuConfirm:1,menuAction:3,menuSelection:0,stage:6,players:[{seat:0,held:0},{seat:1,held:1}]});
 h.runtime.tick();h.runtime.tick();assert.deepEqual(h.calls,['step','save','pump']);
 h.completeSave();await flush();assert.deepEqual(h.calls,['step','save','pump',['load',1]]);
 h.runtime.tick();assert.equal(h.calls.at(-1),'pump');assert(!h.calls.includes('restart'));
 h.completeLoad();await flush();assert.equal(h.calls.at(-1),'restart');assert.equal(h.calibration.at(-1),2);assert.equal(h.status[12],2);
 const retry=h.events.findLast(event=>event.multiplayer?.lastRestart)?.multiplayer.lastRestart;
 assert.equal(retry.stage,6);assert.equal(retry.fromGeneration,1);assert.equal(retry.frame,5100);
 assert.deepEqual(retry.confirmHeldSeats,[1]);
 h.status[13]=0;h.runtime.tick();assert.equal(h.calls.at(-1),'step');
 assert.equal(h.errors.length,0);
});
