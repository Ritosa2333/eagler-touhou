import assert from 'node:assert/strict';
import {a13Fixture} from './world-input.mjs';

const {open} = await a13Fixture();
for(const players of [2,3]){
 const game=await open(players, {challengeMode:true});try{
  const max=3000,visits=Array.from({length:players},()=>new Set());let last;
  for(let frame=0;frame<max;frame++){
   game.step({frame,inputs:Array.from({length:players},(_,player)=>({player,held:(frame%2?2:0)|(player===players-1&&frame>=190&&frame<250?1:0)}))});
   last=game.state();assert.equal(last.frame,frame+1);assert.equal(last.challengeMode,true);
   for(const seat of last.seats){assert.equal(seat.charge,0,'challenge has no spendable or accruing X');assert.equal(seat.lifeDisplay,seat.deaths);visits[seat.seat].add(seat.state);}
   if(frame>500&&last.seats.every(s=>s.respawns>0)&&visits.every(v=>[4,2,0,1].every(x=>v.has(x))))break;
  }
  assert.ok(last.seats.every(s=>s.deaths>0&&s.respawns>0),'Every seat must really be hit and respawn in challenge: '+JSON.stringify(last));
  assert.ok(last.seats[players-1].freezeCount>0,'challenge must preserve ordinary Z');console.log(JSON.stringify({players,challenge:last,visits:visits.map(v=>[...v])}));
 }finally{game.close();}
}
