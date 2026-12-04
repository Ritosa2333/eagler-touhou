import assert from 'node:assert/strict';
import test from 'node:test';
import {nativeFrameClock,TH03_TICK_MS} from '../web/native-frame-clock.mjs';

test('sampling before paint retains the native tick rate at different display rates',()=>{
  for(const hz of [50,60,120,144]){
    let steps=0;
    const paint=nativeFrameClock(()=>steps++,0);
    for(let frame=1;frame<=hz*60;frame++)paint(frame*1000/hz);
    assert.equal(steps,Math.floor(60000/TH03_TICK_MS),`${hz} Hz`);
  }
});

test('resume advances at most two ticks and does not repeat in the same paint',()=>{
  let steps=0;
  const paint=nativeFrameClock(()=>steps++,0);
  paint(1000);
  paint(1000);
  assert.equal(steps,2);
  paint(1000+TH03_TICK_MS);
  assert.equal(steps,3);
});
