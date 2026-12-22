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

test('Z draws nine distinct characters per seat per cycle; X and manual picks leave the bags alone',()=>{
 const host=player(0),peer=player(36);
 const rolls=[[],[]],pure=[];
 for(let n=0;n<90;n++){
  const keys=[n%2?16:512,n%5===1?512:16];
  const rows=[1,n%5===3?0:1];
  for(const client of [host,peer]){
   client.step(0,0,9);client.step();client.step(...rows);client.step(...keys);
  }
  assert.equal(host.selection.snapshot(),peer.selection.snapshot());
  host.selection.seats.forEach((s,i)=>{
   if(!rows[i])assert.equal(s.result,0);
   else if(keys[i]===512)rolls[i].push(s.result);
   else if(i===0)pure.push(s.result);
  });
 }
 assert(pure.some((id,i)=>id===pure[i-1]),'X can immediately repeat');
 for(const bag of rolls){
  assert(bag.length>=18);
  for(let i=0;i<bag.length;i+=9)assert.equal(new Set(bag.slice(i,i+9)).size,9);
 }
});

test('spectator sees the chosen Random color even when a mirror switches the P2 palette',()=>{
 for(const button of [512,16]){
  const host=player(0),viewer=player(30);
  let mirror=false;
  for(let n=0;n<150&&!mirror;n++){
   host.step(0,0,9);host.step();host.step(1,1);host.step(0,button);
   const receive=()=>viewer.selection.preview(readPc98Selection(pc98SelectionPacket(host.selection.snapshot()).subarray(1)));
   receive();
   assert.equal(viewer.selection.seats[1].pure,button===16);
   assert.equal(viewer.selection.seats[1].result,undefined);
   host.step(button);receive();
   const [a,b]=host.selection.seats;
   mirror=a.result===b.result;
   assert.equal(viewer.selection.seats[1].pure,button===16);
   assert.equal(viewer.selection.snapshot(true),host.selection.snapshot(true));
   if(mirror)assert.notEqual(a.alternate,b.alternate);
  }
  assert(mirror);
 }
});

test('Random and the intro survive a relay restricted to the original 13 bits',()=>{
 for(const [a,b] of [[1,1],[1,0],[0,1]])for(const key of [16,512]){
  const host=player(0),viewer=player(30);
  const send=(intro=0)=>{
   const state=host.selection.spectatorSnapshot()|intro;
   const packet=pc98SelectionPacket(state);
   assert(packet[7]<=0x1f);
   const received=readPc98Selection(packet.subarray(1));
   assert.equal(received,state);
   viewer.selection.preview(received);
   return received;
  };
  host.step();host.step(a,b);send();
  assert.deepEqual(viewer.native.map(s=>s[4]),[!!a,!!b]);
  host.step(key);send();
  assert.equal(viewer.selection.seats[0].pure,!!a&&key===16);
  host.step(0,key);const hidden=send();
  assert.equal(viewer.selection.seats[1].pure,!!b&&key===16);
  for(let i=0;i<60;i++)viewer.selection.preview(hidden,true);
  assert.deepEqual(viewer.native.map(s=>s[4]),[!!a,!!b],'delayed roll never shows a placeholder');
  for(let i=0;i<24;i++)host.step();
  const roll=send();
  for(let i=0;i<14;i++)viewer.selection.preview(roll,true);
  assert.deepEqual(viewer.native.map(s=>s.slice(1,5)),host.native.map(s=>s.slice(1,5)));
  const intro=send(PC98_SELECTION_INTRO);
  const late=player(0);
  late.selection.preview(intro);
  for(const client of [viewer,late]){
   assert(client.native.every(s=>s[7]));
   assert.deepEqual(client.native.map(s=>s.slice(1,5)),host.native.map(s=>s.slice(1,5)));
  }
 }
});
