import assert from 'node:assert/strict';
import test from 'node:test';
import {nativeFrameClock,nativePresentationClock,TH03_TICK_MS} from '../../ports/th03/web/native-frame-clock.mjs';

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

test('live battle repays a missed tick without ever skipping a presented game frame',()=>{
  let steps=0,blocked=false;
  const paint=nativePresentationClock(()=>{if(blocked)return false;steps++;},0);
  for(let frame=1;frame<=600;frame++){
    blocked=frame===120||frame===121;
    const before=steps;
    paint(frame*1000/60);
    assert.ok(steps-before<=1);
  }
  assert.equal(steps,Math.floor(10000/TH03_TICK_MS));
});
