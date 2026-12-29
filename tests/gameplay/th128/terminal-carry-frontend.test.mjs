import assert from 'node:assert/strict';
import test from 'node:test';
import {bootPlay} from '../../runtime/th128/play.mjs';

const {incomingCarryRoute,canRestoreCarryScalars}=await bootPlay({expose:['incomingCarryRoute','canRestoreCarryScalars']});
const ordinaryStages=[1,2,4,6,7,9,11,12,14];
const terminalStages=[3,5,8,10,13,15];

test('terminal gate is exact, token/capability-gated, and separate from ordinary transitions',()=>{
  for(const stage of terminalStages){
    assert.equal(incomingCarryRoute(stage,9,{terminalCarry:true}),'terminal');
    assert.equal(incomingCarryRoute(stage,0,{terminalCarry:true}),null);
    assert.equal(incomingCarryRoute(stage,9,{terminalCarry:false}),null);
    assert.equal(incomingCarryRoute(stage,9,{}),null);
    assert.equal(canRestoreCarryScalars('terminal',false),true);
    assert.equal(canRestoreCarryScalars('terminal',true),true);
  }
  for(const stage of ordinaryStages){
    assert.equal(incomingCarryRoute(stage,9,{terminalCarry:true}),'ordinary');
    assert.equal(incomingCarryRoute(stage,9,{}),'ordinary');
    assert.equal(canRestoreCarryScalars('ordinary',true),true);
    assert.equal(canRestoreCarryScalars('ordinary',false),false);
  }
  for(const stage of [0,16])assert.equal(incomingCarryRoute(stage,9,{terminalCarry:true}),null);
  assert.equal(canRestoreCarryScalars(null,true),false);
});
