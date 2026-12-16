import test from 'node:test';
import assert from 'node:assert/strict';
import {TouchInput} from '../../site/runtime/upstream-touch-input.mjs';

test('one pause edge across stage handoffs, cancellation, duplicate snapshots and new player generations',()=>{
  const input=new TouchInput();
  input.configure({touchEnabled:true,touchMovementMode:'touch',touchSensitivity:100,touchFocusMode:'two-finger',doubleTapBombEnabled:true});
  const state={kind:'game',key:'stage1',instance:1,gestureScope:1,ready:true,x:0,y:51200,fast:576,slow:256};
  const snapshot={fireEnabled:false,focusEnabled:false,bombSerial:0,escapeSerial:0,joystickX:0,joystickY:0};
  const sample=()=>{input.controls(snapshot,state);return input.sample(state).held;};
  assert.equal(sample(),0);
  snapshot.escapeSerial++;
  assert.equal(sample(),256);
  assert.equal(sample(),0);
  for(const stage of [2,3]){
    input.cancel();
    Object.assign(state,{key:`stage${stage}`,instance:stage,gestureScope:stage});
    assert.equal(sample(),0);
    assert.equal(sample(),0);
  }
  snapshot.escapeSerial++;
  assert.equal(sample(),256);
  assert.equal(sample(),0);
});

test('unequal drag components and short swipes keep direction, cancelled touches never confirm',()=>{
  const input=new TouchInput();
  const state={kind:'game',key:'stage1',instance:1,gestureScope:1,ready:true,x:0,y:51200,fast:576,slow:256};
  input.configure({touchEnabled:true,touchMovementMode:'touch',touchSensitivity:100,touchFocusMode:'two-finger',doubleTapBombEnabled:true});
  const touch=(type,id,x,y,t)=>input.pointer({type,id,x,y},state,t);
  touch('down',1,100,100,0);touch('move',1,127,91,10);touch('up',1,127,91,11);
  assert.deepEqual(input.sample(state).motion,{mode:1,x:3456,y:50048});
  assert.equal(input.sample(state).motion,null);
  touch('down',1,100,100,50);touch('down',2,250,100,55);
  assert.equal(input.sample(state).held,8);
  input.cancel();
  touch('down',1,100,100,100);touch('up',1,100,100,120);touch('down',1,100,100,205);
  assert.equal(input.sample(state).pressed,2);
  assert.equal(input.sample(state).pressed,0);
  Object.assign(state,{kind:'menu',key:'menu',ready:false});
  touch('down',1,100,100,260);touch('cancel',1,100,100,265);touch('up',1,100,100,270);
  assert.equal(input.sample(state).held,0);
});
