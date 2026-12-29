import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {Pc98RollbackCore} from '../../common/families/pc98/rollback-client.mjs';

const module=await WebAssembly.compile(await readFile(new URL('../../common/families/pc98/rollback-core.wasm',import.meta.url)));
const input=buttons=>({buttons,mode:0,x:0,y:0,flags:0});
const create=()=>new Pc98RollbackCore(module,{players:2,slot:0,limit:8,held:15,directions:3,directionFrames:6});

test('strict submission rejects a changed decision, skipped frame and duplicate commit',()=>{
  const core=create();
  try {
    assert.equal(core.prepare(0),null);
    core.submit(0,0,input(4));
    core.submit(0,1,input(8));
    assert.equal(core.prepare(1),null);
    assert.equal(core.prepare(0)[1].buttons,0);
    core.submit(1,0,input(2));
    assert.throws(()=>core.commit(0));
    assert.equal(core.settled,0);
    assert.equal(core.prepare(0)[1].buttons,2);
    core.commit(0);
    assert.equal(core.settled,1);
    assert.throws(()=>core.commit(0));
    assert.throws(()=>core.rewind(0));
  } finally {core.close();}
});

test('an in-flight worker decision is repaired before the confirmed prefix advances',()=>{
  const core=create();
  try {
    for(let i=0;i<4;++i) {
      core.submit(0,i,input(8));
      assert.equal(core.prepare(i)[1].buttons,0);
      if(i===3)core.submit(1,0,input(4));
      core.commitDispatched(i);
    }
    assert.equal(core.dirty,0);
    assert.equal(core.settled,0);
    assert.equal(core.prepare(4),null);
    core.rewind(0);
    assert.equal(core.prepare(2),null);
    assert.equal(core.prepare(2,true)[1].buttons,4);
    assert.throws(()=>core.commitDispatched(2));
    assert.equal(core.prepare(4,true),null);
    for(let i=0;i<4;++i){
      const row=core.prepare(i);
      core.commit(i);
      assert.equal(row[1].buttons,4);
      assert.equal(core.settled,1);
    }
    assert.equal(core.prepare(1,true),null);
    core.submit(1,1,input(4));
    assert.equal(core.settled,2);
    core.submit(0,4,input(4));
    assert.equal(core.prepare(4)[1].buttons,4);
    core.commit(4);
  } finally {core.close();}
});
