import assert from 'node:assert/strict';
import {test} from 'node:test';
import {pc98SelectionPacket,readPc98Selection,PC98_SELECTION_INTRO} from '../../../common/contracts/pc98-selection.mjs';
import {createRoomSelection} from '../web/native-room-selection.mjs';
import {createSelectionInputGate} from '../web/native-selection-input-gate.mjs';

function player(gap){
 const native=[];
 const selection=createRoomSelection({_th03_classic_selection(...args){native[args[0]]=args;}},1234,Array(10).fill(gap));
 const gate=createSelectionInputGate(selection);
 let tick=0;
 return {selection,native,step:(a=0,b=0,scene=3)=>gate.apply(scene,[a,b],tick++)};
}

test('Random stays hidden until both lock; language has no effect on character IDs or timing',()=>{
 const results=[];
 for(const gap of [0,36]){
  const {step,native,selection}=player(gap);
  step();step(1,1);step(512);step();
  assert.equal(selection.seats[0].result,undefined);
  step(0,32);
  for(let i=0;i<24;i++)step();
  assert(native.every(s=>s[1]>=0&&s[1]<9&&!s[4]));
  results.push(native.map(s=>s[1]));
  for(let i=0;i<56;i++)step();
  assert(!native[0][7]);
  step();assert(native[0][7]);
 }
 assert.deepEqual(results[0],results[1]);
});

test('Rematch blocks held rapid and enter, manual mirror uses distinct palettes without reveal delay',()=>{
 const {step,native}=player(0);
 step(0,0,9);step(512,256);step(512,256);
 assert(native.every(s=>!s[2]));
 step();step(32,32);step();
 assert(native.every(s=>s[7]));
 assert.notEqual(native[0][3],native[1][3]);
});

test('spectator keeps Random hidden, reveals the confirmed roll and waits for the host intro',()=>{
 const host=player(0),viewer=player(30);
 host.step();host.step(1,1);host.step(512);
 const receive=()=>readPc98Selection(pc98SelectionPacket(host.selection.snapshot()).subarray(1));
 viewer.selection.preview(receive());
 assert(viewer.native.every(s=>s[4]&&!s[7]));
 host.step(0,32);
 const state=receive();
 viewer.selection.preview(state);
 for(let n=0;n<81;n++)viewer.selection.preview(state,true);
 assert.deepEqual(viewer.native.map(s=>s[1]),host.selection.seats.map(s=>s.result));
 assert(viewer.native.every(s=>!s[4]&&!s[7]));
 viewer.selection.preview(state|PC98_SELECTION_INTRO);
 assert(viewer.native.every(s=>s[7]));
});
