import test from 'node:test';
import assert from 'node:assert/strict';
import {targets} from '../../../tools/ports/inputs.mjs';

for (const {directory,variant} of targets({game:'th05',variant:process.env.EAGLER_PORT_CHECK_VARIANT})) {
 const {hostedPoint,createPointerRouter}=await import('../../../'+directory+'/web/pointer.mjs');
 const {createTouchInput}=await import('../../../'+directory+'/web/input.mjs');
 test(`th05/${variant} dialogue long press skips with Ctrl and releases without a menu back action`,()=>{
  let time=0,scene=13;const keys=[],moves=[];
  const touch=createTouchInput({send:(...key)=>keys.push(key),position:()=>({x:200,y:300}),options:()=>({touchEnabled:true,touchMovementMode:'touch',touchSensitivity:100}),move:(...point)=>moves.push(point),scene:()=>scene,clock:()=>time});
  touch.pointer({type:'down',id:1,x:100,y:100});touch.tick();assert.deepEqual(keys,[]);
  time=300;touch.tick();assert.deepEqual(keys,[['ControlLeft',true]]);assert.deepEqual(moves,[]);
  touch.pointer({type:'up',id:1,x:100,y:100});touch.tick();assert.deepEqual(keys,[['ControlLeft',true],['ControlLeft',false]]);
  touch.pointer({type:'down',id:2,x:100,y:100});scene=4;touch.pointer({type:'move',id:2,x:120,y:100});touch.tick();assert.equal(moves.at(-1)[0],20);
 });
 test(`th05/${variant} hosted touch fractions map through portrait and landscape letterboxing`,()=>{
  for(const [width,height] of [[390,844],[844,390],[640,480]]){
   const center=hostedPoint({id:-1,type:'down',x:.5,y:.5},width,height);assert.equal(center.x,320);assert.equal(center.y,240);
   const scale=Math.min(width/640,height/480),move=hostedPoint({id:-1,type:'move',x:.5+40*scale/width,y:.5-20*scale/height},width,height);
   assert.ok(Math.abs(move.x-360)<1e-8);assert.ok(Math.abs(move.y-220)<1e-8);
  }
 });
 test(`th05/${variant} menu gestures survive simulation ticks that skip drawing`,()=>{
  const keys=[],touch=createTouchInput({send:(...key)=>keys.push(key),position:()=>({x:200,y:300}),options:()=>({touchEnabled:true,touchMovementMode:'touch',touchSensitivity:100}),move(){},scene:()=>3});
  const point=(type,id)=>touch.pointer({type,id,x:100+id*20,y:200});
  for(const fingers of [1,2]){
   for(let id=1;id<=fingers;id++)point('down',id);
   for(let id=1;id<=fingers;id++)point('up',id);
   const before=keys.length;
   touch.tick(false);touch.tick(false);
   assert.equal(keys.length,before);
   touch.tick(true);touch.tick(false);
   assert.deepEqual(keys.slice(before),[[fingers===1?'KeyZ':'Escape',true]]);
   touch.tick(true);
   assert.deepEqual(keys.at(-1),[fingers===1?'KeyZ':'Escape',false]);
  }
 });
 test(`th05/${variant} native panels own touches; passive panel swipes replay their original down`,()=>{
  const events=[];let route=1,cancelled=0;
  const router=createPointerRouter({_th05_pointer:()=>route,_th05_pointer_cancel:()=>cancelled++},{pointer:event=>events.push(event)});
  const down={id:2,type:'down',x:100,y:100},move={id:2,type:'move',x:120,y:100},up={...move,type:'up'};
  for(const event of [down,move,up])router.pointer(event);assert.deepEqual(events,[]);
  route=2;router.pointer(down);route=3;router.pointer(move);route=0;router.pointer(up);assert.deepEqual(events,[down,move,up]);
  events.length=0;route=2;router.pointer(down);route=4;router.pointer(up);assert.deepEqual(events,[]);
  router.cancel();assert.equal(cancelled,1);
 });

 test(`th05/${variant} auto-fire leaves cold title and character confirmation edges available`,()=>{
  let scene=2;const keys=[];const input=createTouchInput({send:(...key)=>keys.push(key),position:()=>({x:200,y:300}),options:()=>({touchEnabled:true,touchMovementMode:'touch-unlimited',touchSensitivity:150}),move(){},scene:()=>scene});
  input.controls({fireEnabled:true,focusEnabled:false,joystickX:0,joystickY:0,bombSerial:0,escapeSerial:0});input.tick();assert.deepEqual(keys,[]);
  for(const active of [2,3]){scene=active;input.pointer({type:'down',id:1,x:200,y:200});input.pointer({type:'up',id:1,x:200,y:200});input.tick();input.tick();assert.deepEqual(keys.slice(-2),[['KeyZ',true],['KeyZ',false]]);}
  scene=4;input.tick();assert.deepEqual(keys.at(-1),['KeyZ',true]);scene=14;input.tick();assert.deepEqual(keys.at(-1),['KeyZ',false]);input.tick();assert.deepEqual(keys.at(-1),['KeyZ',false]);scene=2;input.tick();
 });
}
