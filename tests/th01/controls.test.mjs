import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import test from 'node:test';
import {NativeSimulation as Reference} from '../../ports/th01/web/netplay/runtime-core.js';

const output=process.env.TH01_TEST_RUNTIME,program=process.env.TH01_TEST_NATIVE;
const mask=(frame,seat)=>{
  if(frame<100)return frame===0&&seat===1?128:frame===2&&seat===0?4:0;
  const word=Math.imul(frame+seat*3559,0x21f0aaad)>>>0;
  if(frame%591===0&&seat===1)return 128;
  if(frame%591===2&&seat===0)return 4;
  return ((word&15)|((word>>>8)&4096)|(frame%47===0?(word&0xffff8000):0))>>>0;
};

for(const count of [2,3])test('TH01 production controls agree with the standalone game for '+count+' seats', {
  skip:!output&&'Set TH01_TEST_RUNTIME to build-eagler',
},async()=>{
  const root=resolve(output);
  const {NativeSimulation,installControls}=await import(pathToFileURL(resolve(root,'netplay/runtime-core.js')));
  const controllers=await WebAssembly.compile(await readFile(resolve(root,'room-controls.wasm')));
  const module=await WebAssembly.compile(await readFile(resolve(root,'game.wasm')));
  // The production worker initializes default score tables before reset.
  const make=()=>{
    const core=new WebAssembly.Instance(module).exports;
    core.th_score_data();
    return core;
  };
  const settings={players:count,count:2,rank:1,lifeCompensation:false,initialSpares:2,initialBombs:2,startStage:'normal'};
  const expected=new Reference(make(),settings,0),actual=new NativeSimulation(make(),settings,0);
  installControls(actual,controllers);
  expected.reset();actual.reset();
  assert.deepEqual(actual.checksum(),expected.checksum());
  const rows=Array.from({length:1024},(_,i)=>Array.from({length:count},(_,seat)=>mask(i,seat)));
  const native=count===2&&program?execFileSync(program,[],{
    input:rows.map(row=>row.join(' ')).join('\n')+'\n',encoding:'utf8',
  }).trim().split('\n').map(Number):null;
  for(const [i,row] of rows.entries()) {
    if(i===100||i===512) {
      const heap=new Uint8Array(actual.core.memory.buffer),before=heap.slice();
      const controls=actual.controls.capture(),hash=actual.checksum();
      for(let n=0;n<6;n++)actual.step(rows[i+n]);
      heap.set(before);
      assert.throws(()=>actual.controls.restore(i+1,controls),/stale/);
      actual.controls.restore(i,controls);
      assert.deepEqual(actual.checksum(),hash);
    }
    assert.equal(actual.step(row),expected.step(row));
    const result=actual.checksum();
    assert.deepEqual(result,expected.checksum(),'Incorrect control state at '+i);
    if(native)assert.equal(parseInt(result.hash,16),native[i],'Native state diverged at '+i);
  }
});

test('TH01 solo controls hold actions through fades and wait for the result screen', {
  skip:!output&&'Set TH01_TEST_RUNTIME to build-eagler',
},async()=>{
  const {instance:{exports:api}}=await WebAssembly.instantiate(await readFile(resolve(output,'solo-controls.wasm')));
  api.begin(4);
  assert.equal(api.sample(1,0,4,4,1,0,0,0),-1);
  assert.equal(api.sample(1,0,4,0,0,0,0,10),-1);
  assert.equal(api.buttons(4),0);
  assert.equal(api.sample(1,0,0,0,0,0,0,20),-1);
  assert.equal(api.buttons(4),4);
  assert.equal(api.sample(0,2,0,0,0,0,0,50),-1);
  assert.equal(api.sample(0,2,4,0,0,0,0,499),-1);
  assert.equal(api.sample(0,2,64,0,0,0,0,500),-4);
});
