import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHostedTouch} from '../../../ports/th02/web/hosted-touch.mjs';
import {packTouch,unpackTouch} from '../../../ports/th02/web/touch-input.js';

function harness(mode='touch'){
  let scene=0,now=0;
  const options={touchEnabled:true,touchMovementMode:mode,touchSensitivity:150,touchFocusMode:'two-finger',doubleTapBombEnabled:true};
  const panel=[];
  const touch=createHostedTouch({options:()=>options,scene:(x,y)=>typeof scene==='function'?scene(x,y):scene,
    panelPointer:p=>panel.push(p),now:()=>now});
  const point=(type,id,x=100,y=200)=>touch.pointer({type,id,x,y});
  const controls=state=>touch.controls({fireEnabled:false,focusEnabled:false,bombSerial:0,escapeSerial:0,joystickX:0,joystickY:0,...state});
  return {touch,options,panel,point,controls,scene:value=>{scene=value;},clock:value=>{now=value;}};
}

test('direct touch confirms, navigates and backs out of native menus',()=>{
  const h=harness();
  h.point('down',1);h.point('up',1);
  assert.equal(h.touch.sample(),32);
  h.point('down',1);h.point('move',1,100,235);h.point('up',1);
  assert.equal(h.touch.sample(),2);
  h.point('down',1);h.point('down',2);h.point('up',1);h.point('up',2);
  assert.equal(h.touch.sample(),128);
  h.scene(2);
  h.point('down',1);h.point('move',1,120,200);h.point('up',1);
  assert.deepEqual(h.panel.map(p=>p.type),['down','move','up']);
  assert.equal(h.touch.sample(),0);
});

test('direct touch packs each move once, accepts two-finger focus and releases on cancel',()=>{
  const h=harness('touch-unlimited');h.scene(1);
  h.point('down',1);h.point('move',1,115,190);h.point('down',2);
  assert.equal(h.touch.sample(),64);
  assert.deepEqual(unpackTouch(packTouch(0,h.touch.motion())),{active:true,unlimited:true,begin:true,x:360,y:-240});
  assert.deepEqual(unpackTouch(packTouch(0,h.touch.motion())),{active:true,unlimited:true,x:0,y:0});
  h.touch.cancel();
  assert.equal(h.touch.sample(),0);
  assert.equal(packTouch(0,h.touch.motion()),0);
});

test('cancelling a focus finger or panel leaves the movement finger active',()=>{
  const h=harness('touch-unlimited');
  h.scene(x=>x>400?2:1);
  h.point('down',1);h.point('move',1,110);h.point('down',2);
  assert.equal(h.touch.sample(),64);
  h.touch.cancel(2);
  assert.equal(h.touch.sample(),0);
  assert.equal(h.touch.motion().x,240);
  h.point('down',3,500);h.touch.cancel(2);
  assert.deepEqual(h.panel.map(p=>p.type),['down']);
  h.point('move',1,130);h.touch.cancel(3);
  assert.deepEqual(h.panel.map(p=>p.type),['down','cancel']);
  assert.equal(h.touch.motion().x,480);
  h.touch.cancel(1);
  assert.equal(h.touch.motion().active,false);
});

test('an interrupted two-finger menu tap neither confirms nor backs out',()=>{
  for(const id of [1,2]){
    const h=harness();
    h.point('down',1);h.point('down',2);
    h.touch.cancel(id);h.point('up',3-id);
    assert.equal(h.touch.sample(),0);
    h.point('down',3);h.point('up',3);
    assert.equal(h.touch.sample(),32);
  }
});

test('a selection swipe advances once even when moves span separate frames',()=>{
  const h=harness();
  h.point('down',1);h.point('move',1,100,240);
  assert.equal(h.touch.sample(),2);
  h.point('move',1,100,320);h.point('move',1,100,390);h.point('up',1,100,390);
  assert.equal(h.touch.sample(),0);
  h.point('down',1);h.point('up',1,145,200); // Coalesced final move is also a swipe.
  assert.equal(h.touch.sample(),8);
  h.scene(4);
  h.point('down',1);h.point('move',1,100,240);
  assert.equal(h.touch.sample(),2);
  h.point('move',1,100,320);h.point('up',1,100,320);
  assert.equal(h.touch.sample(),2,'In-game non-menu input still retriggers');
  h.options.touchMovementMode='joystick';
  h.controls({fireEnabled:false});h.controls({fireEnabled:true});
  assert.equal(h.touch.sample(),32,'Joystick fire can still confirm dialogue');
});

test('practice rows accept taps and swipes while sliders keep the whole drag',()=>{
  const h=harness();
  h.scene(x=>x===450?2:x===300?3:0);
  h.point('down',1,300);assert.deepEqual(h.panel,[]);
  h.point('up',1,300);
  assert.deepEqual(h.panel.splice(0).map(p=>p.type),['down','up']);
  assert.equal(h.touch.sample(),0);
  h.point('down',1,300);h.point('move',1,300,250);
  assert.equal(h.touch.sample(),2);
  h.point('move',1,300,320);h.point('up',1,300,320);
  assert.equal(h.touch.sample(),0);
  assert.deepEqual(h.panel,[]);
  h.point('down',1,450);h.point('move',1,500);h.point('up',1,520);
  assert.deepEqual(h.panel.splice(0).map(({type,x})=>[type,x]),[['down',450],['move',500],['up',520]]);
  h.point('down',1,300);h.point('down',2,320);h.point('up',1,300);h.point('up',2,320);
  assert.equal(h.touch.sample(),128);
  assert.deepEqual(h.panel,[]);
});

test('cancelling touch keeps the autofire toggle but drops transient controls',()=>{
  const h=harness('joystick-free');h.scene(1);
  h.controls({fireEnabled:true,focusEnabled:true,bombSerial:1,escapeSerial:1,joystickX:24000});
  assert.equal(h.touch.sample(),32|64|16|128);
  h.touch.cancel();
  assert.equal(h.touch.sample(),32);
  assert.equal(h.touch.motion(),undefined);
  h.controls({fireEnabled:true,bombSerial:1,escapeSerial:1});
  assert.equal(h.touch.sample(),32,'Previously consumed pulses do not repeat');
  h.controls({fireEnabled:false,bombSerial:1,escapeSerial:1});
  h.touch.cancel();
  assert.equal(h.touch.sample(),0,'An explicit off remains off');
});

test('limited drag sends radial deltas and drops the pending target on release',()=>{
  const h=harness();h.scene(1);
  h.point('down',1);h.point('move',1,116,203);
  assert.deepEqual(unpackTouch(packTouch(0,h.touch.motion())),{active:true,unlimited:false,radial:true,begin:true,x:384,y:72});
  h.point('up',1,116,203);
  assert.equal(packTouch(0,h.touch.motion()),0);
});

test('single-player dialogue distinguishes taps from a consumed 300 ms hold',()=>{
  const h=harness();h.scene(5);
  h.point('down',1);h.clock(299);
  assert.equal(h.touch.dialogueFastForward(),false);
  h.point('up',1);
  assert.equal(h.touch.sample(),32);

  h.point('down',1);h.clock(599);
  assert.equal(h.touch.dialogueFastForward(),true);
  assert.equal(h.touch.dialogueFastForward(),true,'Keeps advancing until release');
  h.point('up',1);
  assert.equal(h.touch.dialogueFastForward(),false);
  assert.equal(h.touch.sample(),0,'Release does not confirm again');

  h.options.touchMovementMode='joystick-free';
  h.controls({fireEnabled:false});h.controls({fireEnabled:true});
  assert.equal(h.touch.sample(),32,'Joystick fire still confirms single-player dialogue');
});

test('dialogue hold does not carry in from another scene or survive swipe, multitouch or cancellation',()=>{
  const h=harness();
  for(const scene of [0,1,4]){
    h.scene(scene);h.clock(0);h.point('down',1);h.clock(300);
    assert.equal(h.touch.dialogueFastForward(),false);
    h.scene(5);
    assert.equal(h.touch.dialogueFastForward(),false);
    h.touch.cancel();
  }
  for(const interrupt of [
    ()=>h.point('move',1,130),
    ()=>{h.point('down',2);h.point('up',2);},
    ()=>h.touch.cancel(),
  ]){
    h.clock(0);h.point('down',1);interrupt();h.clock(300);
    assert.equal(h.touch.dialogueFastForward(),false);
    h.touch.cancel();
  }
  h.point('down',1);h.clock(600);
  assert.equal(h.touch.dialogueFastForward(),true);
  h.scene(0);
  assert.equal(h.touch.dialogueFastForward(),false);
  h.point('up',1);assert.equal(h.touch.sample(),0);
});

test('joystick menus, Fire, Bomb and Esc share the regular touch controls',()=>{
  const h=harness('joystick-free');
  h.controls({joystickY:20000});
  assert.equal(h.touch.sample(),2);
  h.controls({fireEnabled:true});
  assert.equal(h.touch.sample(),32);
  h.scene(1);
  h.controls({fireEnabled:true,bombSerial:1,escapeSerial:1,joystickX:20000});
  assert.equal(h.touch.sample(),32|16|128);
  assert.equal(h.touch.sample(),32);
  assert.equal(unpackTouch(packTouch(0,h.touch.motion())).x,49);
  h.controls({fireEnabled:true,bombSerial:1,escapeSerial:1});
  assert.equal(h.touch.sample(),32);
  assert.equal(h.touch.motion(),undefined);
  h.point('down',1);h.point('up',1);h.touch.sample();h.clock(200);h.point('down',1);
  assert.equal(h.touch.sample(),32|16);
});
