import assert from 'node:assert/strict';
import test from 'node:test';
import {bootPlay} from '../../runtime/th128/play.mjs';

async function runtime(gameplayInputMask=()=>761){
  const calls=[],ticks=[],drains=[];
  let backgroundTicks=0;
  const initial={
    worldMode:true,paused:false,pressed:new Set(['KeyZ']),worldSnapshot:null,
    background:{tick(){++backgroundTicks;}},
    module:{
      _th128_world_input(holding,pressed,released){calls.push([holding,pressed,released]);return 1;},
      _th128_world_tick(){ticks.push(ticks.length);return 1;},
      _th128_world_error(){return '';},
      _th128_world_state(){return JSON.stringify({flow:{},ticks:ticks.length});},
      UTF8ToString(value){return value;},
    },
  };
  const api=await bootPlay({expose:['clock'],replace:{drainWorld:()=>drains.push(drains.length),gameplayInputMask}});
  const {state,clock}=api;
  Object.assign(state,initial);
  clock.resetCount=0;
  clock.reset=function(){++this.resetCount;};
  return {
    state,clock,calls,ticks,drains,
    get backgroundTicks(){return backgroundTicks;},
    replay:api.window.th128Debug.replayWorldInputs,
  };
}

function assertNoInputMutation(run){
  assert.deepEqual(run.calls,[]);
  assert.deepEqual(run.ticks,[]);
  assert.deepEqual(run.drains,[]);
  assert.equal(run.backgroundTicks,0);
  assert.equal(run.state.paused,false);
  assert.equal(run.clock.resetCount,0);
  assert.equal(run.state.worldSnapshot,null);
}

test('default replay keeps the legacy press/hold/release sequence',async()=>{
  const rows=[[2,1,0],[3,1,0]];
  const run=await runtime();
  const result=run.replay(rows);
  assert.deepEqual(run.calls,[[1,1,0],[1,0,0],[0,0,1]]);
  assert.equal(run.ticks.length,5);
  assert.equal(run.backgroundTicks,5);
  assert.equal(run.drains.length,5);
  assert.equal(result.lastHolding,0);
  assert.equal(run.state.paused,true);
  assert.equal(run.clock.resetCount,1);
  assert.equal(run.state.pressed.size,0);
  assert.deepEqual(result.snapshot,{flow:{},ticks:5});
  assert.equal(result.error,'');

  const explicit=await runtime();
  const explicitResult=explicit.replay(rows,{initialHolding:0,releaseAtEnd:true});
  assert.deepEqual(explicit.calls,run.calls);
  assert.deepEqual(explicit.ticks,run.ticks);
  assert.equal(explicitResult.lastHolding,result.lastHolding);
});

test('chunked contiguous input is equivalent to one batch and creates no boundary edge',async()=>{
  const rows=[[2,1,0],[3,1,0],[1,1,0]];
  const single=await runtime();
  single.replay(rows,{initialHolding:0,releaseAtEnd:true});

  const chunked=await runtime();
  const first=chunked.replay(rows.slice(0,2),{initialHolding:0,releaseAtEnd:false});
  assert.deepEqual(chunked.calls,[[1,1,0],[1,0,0]]);
  assert.equal(first.lastHolding,1);
  const second=chunked.replay(rows.slice(2),{initialHolding:first.lastHolding,releaseAtEnd:true});
  assert.equal(second.lastHolding,0);

  assert.deepEqual(chunked.calls,single.calls);
  assert.deepEqual(chunked.ticks,single.ticks);
  assert.equal(chunked.backgroundTicks,single.backgroundTicks);
  assert.equal(chunked.drains.length,single.drains.length);
  assert.deepEqual(chunked.calls,[[1,1,0],[1,0,0],[1,0,0],[0,0,1]]);
});

test('a real row release is preserved and an active continuation has no fake keyup',async()=>{
  const released=await runtime();
  const releaseResult=released.replay([[1,1,0],[1,0,0]],{initialHolding:0,releaseAtEnd:false});
  assert.deepEqual(released.calls,[[1,1,0],[0,0,1]]);
  assert.equal(releaseResult.lastHolding,0);
  assert.equal(released.ticks.length,2);

  const continued=await runtime();
  const continuedResult=continued.replay([[1,1,0]],{initialHolding:1,releaseAtEnd:false});
  assert.deepEqual(continued.calls,[[1,0,0]]);
  assert.equal(continuedResult.lastHolding,1);
  assert.equal(continued.ticks.length,1);
});

test('releaseAtEnd with an initial prefix releases once at the end',async()=>{
  const run=await runtime();
  const result=run.replay([],{initialHolding:1,releaseAtEnd:true});
  assert.deepEqual(run.calls,[[0,0,1]]);
  assert.equal(result.lastHolding,0);
  assert.equal(run.ticks.length,0);
});

test('invalid options and rows reject before pausing or touching world input',async()=>{
  for(const options of [null,[],{initialHolding:-1},{initialHolding:762},{initialHolding:256},{initialHolding:2},
      {initialHolding:1.5},{initialHolding:NaN},{releaseAtEnd:0},{releaseAtEnd:'true'}]){
    const run=await runtime();
    assert.throws(()=>run.replay([[1,1,0]],options),/Invalid replay/i);
    assertNoInputMutation(run);
    assert.equal(run.state.pressed.has('KeyZ'),true);
  }
  const run=await runtime();
  assert.throws(()=>run.replay([[1,1,2]]),/Invalid recorded diagnostic input range/);
  assertNoInputMutation(run);
  assert.equal(run.state.pressed.has('KeyZ'),true);
});

test('capability-gated diagnostic mask accepts X bit2 and rejects unknown bits',async()=>{
  const run=await runtime(()=>763);
  const result=run.replay([[1,2,0]],{initialHolding:2,releaseAtEnd:false});
  assert.deepEqual(run.calls,[[2,0,0]]);
  assert.equal(result.lastHolding,2);
  assert.deepEqual(run.ticks,[0]);

  const unknown=await runtime(()=>763);
  assert.throws(()=>unknown.replay([[1,764,0]]),/Invalid recorded diagnostic input range/);
  assertNoInputMutation(unknown);
  assert.throws(()=>unknown.replay([],{initialHolding:764}),/Invalid replay initial holding/);
  assertNoInputMutation(unknown);
});
