import assert from 'node:assert/strict';
import {a13Fixture} from './world-input.mjs';

const {open} = await a13Fixture();
for(const players of [2,3]){
 const game=await open(players), trigger=players-1;
 try{
  const step=(frame,held)=>game.step({frame,inputs:Array.from({length:players},(_,player)=>({player,held:player===trigger?held:0}))});
  let last,peak=0,firstAward=null;
  for(let frame=0;frame<560;frame++){
    const held=frame<32?16:frame>=190&&frame<250?1:0;
    if(frame===250){const snap=game.checkpoint();step(frame,1);game.restore(snap);game.release(snap);}
    step(frame,held);last=game.state();peak=Math.max(peak,last.seats[trigger].iceObjects);if(!firstAward&&last.teamPixels>0)firstAward=last;
  }
  assert.ok(peak>0);assert.ok(firstAward,'the participant released Z and the original ice mask completed');const source=firstAward.seats[trigger];
  assert.ok(firstAward.teamPixels>0);assert.equal(firstAward.teamPixels,source.lastPixels);assert.equal(source.freezeCount,1);assert.equal(firstAward.seats[0].freezeCount,0);
  const expected=firstAward.teamPixels*(players===2?80:75)/172032;assert.ok(Math.abs(expected-firstAward.firepower)<1e-5);const award=source.lastChargeReward;
  assert.ok(award>0);assert.equal(source.charge,award);assert.equal(firstAward.seats[0].charge,firstAward.teamPixels*20>=172032?award:0);
  console.log(JSON.stringify({players,trigger,peak,awarded:firstAward,ended:last}));
 }finally{game.close();}
}
