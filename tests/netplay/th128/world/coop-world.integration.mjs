import assert from 'node:assert/strict';
import {a13Fixture} from './world-input.mjs';

const {open, counts, build} = await a13Fixture();
for(const players of [2,3]){
 const before={...counts},a=await open(players),b=await open(players);
 try{
  assert.equal(counts.starts-before.starts,2);assert.equal(counts.instances-before.instances,2);
  const row=(frame,...held)=>({frame,inputs:held.map((held,player)=>({player,held}))});const initial=a.state();assert.equal(initial.frame,0);assert.equal(initial.seats.length,players);assert.deepEqual(initial.seats.map(s=>[s.motivation,s.charge,s.icePower]),Array.from({length:players},()=>[20000,0,10000]),'co-op starts each real actor at original unassisted pl00 resources, not preview maximum');
  const step=(engine,...keys)=>engine.step(row(engine.state().frame,...keys.slice(0,players)));
  assert.throws(()=>a.step(row(0,64,128,...(players===3?[1024]:[0]))));assert.deepEqual(a.state(),initial);
  step(a,64,128,16);step(b,64,128,16);const first=a.state();assert.equal(first.frame,1);assert.deepEqual(first,b.state());
  assert.equal(first.seats[0].rawX,initial.seats[0].rawX-576);assert.equal(first.seats[1].rawX,initial.seats[1].rawX+576);if(players===3)assert.equal(first.seats[2].rawY,initial.seats[2].rawY-576);
  const draws=a.draws();for(let i=0;i<players;i++)assert.ok(draws.some(d=>d.id===4000000+i*10&&d.drawPass==='player'),'missing real player ANM '+i);
  const checkpoint=a.checkpoint();step(a,0,0,0);assert.deepEqual(a.state().seats.map(s=>s.rawY),first.seats.map(s=>s.rawY));a.restore(checkpoint);a.release(checkpoint);
  step(a,0,16,128);step(b,0,16,128);assert.deepEqual(a.state(),b.state());assert.deepEqual(a.draws(),b.draws());assert.equal(a.state().seats[0].rawX,first.seats[0].rawX);
  for(let i=0;i<360;i++){step(a,512,512,512);step(b,512,512,512);}
  const state=a.state();assert.equal(state.frame,362);assert.deepEqual(state,b.state());assert.deepEqual(a.draws(),b.draws());
  assert.ok(state.seats.every(s=>s.damage>0),'every seat actually damaged enemies in the original stage: '+JSON.stringify(state));
  assert.ok(state.commonTarget>0,'at least two seats hit the same native enemy');
  assert.equal(counts.ticks-before.ticks,725);console.log(JSON.stringify({players,instances:counts.instances-before.instances,worldStarts:counts.starts-before.starts,worldTicks:counts.ticks-before.ticks,state,drawCount:a.draws().length,coreSHA256:build.coreSHA256}));
 }finally{a.close();b.close();}
}
