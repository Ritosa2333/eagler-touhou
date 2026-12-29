import test from 'node:test';
import assert from 'node:assert/strict';
import {SpectatorTape} from '../../sdl-runtime/spectator-tape.mjs';
import {SharedNetplay} from '../../sdl-runtime/shared-netplay.mjs';

const packet=(length,frame)=>{const p=new Uint8Array(length);new DataView(p.buffer).setUint32(8,frame,true);return p;};
test('explicit live jump discards older queued matches, preserving newest input and receive validation',()=>{
  const tape=new SpectatorTape();tape.frame=301;tape.ended=false;
  for(const [n,f] of [[46,1],[24,2],[74,100],[46,100],[24,101],[74,300],[46,300]])tape.append(packet(n,f));
  assert.equal(tape.advanceToLatestBegin(),true);
  assert.equal(new DataView(tape.peek().buffer).getUint32(8,true),300);
  assert.equal(tape.begins,1);assert.equal(tape.bytes,120);assert.equal(tape.frame,301);
  tape.shift();assert.equal(tape.advanceToLatestBegin(),false);assert.equal(tape.peek().length,46);
  tape.shift();assert.equal(tape.bytes,0);assert.equal(tape.advanceToLatestBegin(),false);
});
test('go-live restarts newest queued match even when paused in an older match',()=>{
  const buffer=new ArrayBuffer(4096),calls=[];
  let played=10;
  const core={HEAPU8:new Uint8Array(buffer),HEAPU32:new Uint32Array(buffer),
    _th09_spectator_begin_buffer:()=>1024,
    _th09_spectator_frame:()=>played,
    _th09_spectator_restart:(frame,size)=>{played=frame;calls.push(['restart',frame,size]);return 1;},
    _th09_spectator_control:(...args)=>{calls.push(['control',...args]);return 1;},
    _th09_spectator_feed:(frame)=>{calls.push(['feed',frame]);return 1;}};
  const n=new SharedNetplay(core,{});n.connected=true;n.spectator=true;n.timelineExperiment=true;
  n.spectatorFrame=10;n.spectatorEnded=true;
  n.spectatorTape=new SpectatorTape();
  n.timeline={resetMatch:frame=>calls.push(['timeline',frame]),refresh:()=>{}};
  for(const [size,frame] of [[74,100],[46,100],[24,101],[74,300],[46,300]])n.spectatorTape.append(packet(size,frame));
  n.spectatorTape.frame=301;
  n.goLive();
  assert.deepEqual(calls.filter(c=>c[0]==='restart'),[['restart',300,50]]);
  assert.deepEqual(calls.filter(c=>c[0]==='control').at(-1),['control',2,301]);
  assert.deepEqual(calls.filter(c=>c[0]==='feed'),[['feed',300]]);
  assert.equal(n.spectatorFrame,301);assert.equal(n.spectatorEnded,false);
  assert.equal(n.spectatorTape.bytes,0);
  n.goLive();assert.equal(calls.filter(c=>c[0]==='restart').length,1);
});

test('go-live carries the complete changed-character initializer after an old queued match',()=>{
  const memory=new ArrayBuffer(4096),calls=[];
  let played=10;
  const core={HEAPU8:new Uint8Array(memory),HEAPU32:new Uint32Array(memory),
    _th09_spectator_begin_buffer:()=>1024,_th09_spectator_frame:()=>played,
    _th09_spectator_restart:(frame,size)=>{played=frame;calls.push([frame,size]);return 1;},
    _th09_spectator_control:()=>1,_th09_spectator_feed:frame=>{assert.equal(frame,played);return 1;}};
  const n=new SharedNetplay(core,{});n.connected=n.spectator=n.timelineExperiment=true;n.spectatorFrame=10;n.spectatorEnded=true;
  n.spectatorTape=new SpectatorTape();n.timeline={resetMatch(){},refresh(){}};
  n.spectatorTape.append(packet(74,100));const next=packet(102,300);next[76]=13;next[77]=15;
  n.spectatorTape.append(next);n.spectatorTape.append(packet(46,300));n.goLive();
  assert.deepEqual(calls,[[300,78]]);assert.deepEqual(Array.from(core.HEAPU8.subarray(1024,1102)),Array.from(next.subarray(24)));
  assert.equal(n.spectatorTape.begins,0);assert.equal(n.spectatorFrame,301);
});
