import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseStd,StageCamera,StageBackground} from '../site/runtime/renderer-owned-ending-v2.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const expected=[
  {frame:0,offset:-0.0000013113416343912832,nextPhase:1},
  {frame:1,offset:0.18407228589057922,nextPhase:2},
  {frame:20,offset:3.6447012424468994,nextPhase:21},
  {frame:60,offset:10.073383331298828,nextPhase:61},
  {frame:512,offset:0.0000013113416343912832,nextPhase:513},
  {frame:1023,offset:-0.18407323956489563,nextPhase:0},
  {frame:1024,offset:-0.0000013113416343912832,nextPhase:1},
];

function stageData(){
  const catalog=JSON.parse(fs.readFileSync(path.join(root,'local/catalog.json'),'utf8'));
  const manifest=path.resolve(root,'local',catalog.variants.ja.manifest);
  return parseStd(fs.readFileSync(path.join(path.dirname(manifest),'raw/stage_b2.std')));
}

test('stage_b2 STD mode6 advances native phase and is consumed by cameraView',()=>{
  const data=stageData();
  const command=data.commands.find(item=>item.opcode===12);
  assert.deepEqual({offset:command.offset,time:command.time,integers:command.integers},
    {offset:80,time:0,integers:[6]});
  const camera=new StageCamera(data);
  for(const expectedFrame of expected){
    while(camera.frame<expectedFrame.frame)camera.tick();
    const snapshot=camera.snapshot();
    assert.equal(snapshot.effect.mode,6);
    assert.ok(Math.abs(snapshot.effect.offset[0]-expectedFrame.offset)<0.000001,
      `camera X at frame ${expectedFrame.frame}: ${snapshot.effect.offset[0]}`);
    assert.equal(snapshot.effect.time,expectedFrame.nextPhase);
    assert.equal(snapshot.view.position[0],Math.fround(snapshot.position[0]+expectedFrame.offset));
    assert.equal(snapshot.view.direction[0],Math.fround(snapshot.direction[0]-expectedFrame.offset));
    assert.deepEqual(snapshot.view.up,snapshot.up);
    assert.ok(snapshot.effect.offset.every(Number.isFinite));
    assert.ok([...snapshot.view.position,...snapshot.view.direction,...snapshot.view.up].every(Number.isFinite));
  }
  const module={_th128_bind:()=>true,_th128_tick:()=>true,UTF8ToString:()=>''};
  const background=new StageBackground(data,module),view=background.snapshot().camera.view;
  assert.deepEqual(view,background.camera.cameraView());

  const reset=new StageCamera({commands:[
    {offset:0,time:0,opcode:12,integers:[0],floats:[]},
  ]}).snapshot();
  assert.deepEqual(reset.effect,{mode:0,current:-1,frame:0,time:0,offset:[0,0,0],upX:0});

  const noop=new StageCamera({commands:[
    {offset:0,time:0,opcode:12,integers:[2],floats:[]},
  ]}).snapshot();
  assert.equal(noop.effect.mode,2);

  for(const mode of [1,4,5,7])
    assert.throws(()=>new StageCamera({commands:[
      {offset:0,time:0,opcode:12,integers:[mode],floats:[]},
    ]}),new RegExp(`STD12 mode${mode} consumer pending`));
  assert.throws(()=>new StageCamera({commands:[
    {offset:0,time:0,opcode:12,integers:[256],floats:[]},
  ]}),/Invalid original STD effect mode/);
});
