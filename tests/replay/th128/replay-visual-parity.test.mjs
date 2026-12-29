import test from 'node:test';
import assert from 'node:assert/strict';
import {StageCamera} from '../../../ports/th128/site/runtime/renderer-owned-ending-v2.mjs';
import {splitOriginalMenuDraws} from '../../../ports/th128/site/runtime/draw.mjs';

test('replay settlement draws the closing dialog and suppresses the head power digits',()=>{
  const actor={id:15000009,layer:23};
  const effect={id:16000009,layer:23};
  const headPower={id:12000000,layer:23};
  const item={id:47000000,layer:0};
  const records=[actor,effect,headPower,item];
  assert.deepEqual(splitOriginalMenuDraws(records,{replayFinished:true,replaySettling:true}),
    {battle:[],menu:[item],dialogue:[actor],hud:[]});
  assert.deepEqual(splitOriginalMenuDraws(records,{replayFinished:true}),
    {battle:[],menu:[item],dialogue:[],hud:[]});
  assert.deepEqual(splitOriginalMenuDraws(records).battle,[headPower]);
});

test('the replay end menu draws head power above its backdrop instead of capturing it in the shaded field',()=>{
  const headPower={id:12000000,layer:23};
  const item={id:47000000,layer:0};
  for(const replaySettling of [true,false]){
    const draws=splitOriginalMenuDraws([headPower,item],{replayFinished:true,replaySettling,replaySettlementFrame:50340});
    assert.deepEqual(draws.battle,[]);
    assert.deepEqual(draws.hud,[headPower]);
  }
});
test('Extra STD camera follows the original lateral and depth oscillation',()=>{
  const camera=new StageCamera({commands:[{offset:0,time:0,opcode:12,integers:[2],floats:[]}]});
  for(let i=1;i<=256;i++)camera.tick();
  const eased=camera.snapshot();
  assert.equal(eased.effect.current,256);
  assert.ok(Math.abs(eased.view.position[0]-35.35534)<0.0001);
  assert.ok(Math.abs(eased.view.position[2]+350)<0.0001);
  assert.ok(Math.abs(eased.view.up[0]+0.03535534)<0.000001);
  assert.equal(eased.view.direction[0],-eased.view.position[0]);
  assert.equal(eased.view.direction[2],-49);
  for(let i=257;i<=2048;i++)camera.tick();
  assert.ok(Math.abs(camera.cameraView().position[0])<0.0001);
  assert.ok(Math.abs(camera.cameraView().position[2]+400)<0.0001);
});
