import assert from 'node:assert/strict';
import {a13Fixture,balanceInput,row} from './world-input.mjs';
// Uses the same locally imported original DAT for each test seat count. No hits
// before the observation; the authored registers must be unchanged.
const {open} = await a13Fixture(await balanceInput());
for(const players of [2,3]){
 const game=await open(players,{challengeMode:true});
 try{
  let observed=null;
  for(let frame=0;frame<5400;++frame){
   const text=frame%4===0?game.stageState().message:null;
   game.step(row(frame,Array.from({length:players},(_,i)=>i===0&&text?.active?1:0)));
   if(frame%4)continue;
   const stage=game.stageState(),boss=stage.entities.find(e=>e.active&&(e.flags&0x1000000)&&e.phase0?.threshold===1900);
   if(!boss)continue;
   const expected=1900+Math.ceil((19900-1900)*(players+1)/2);
   assert.equal(boss.life,expected,`${players}P boss gets a true native HP extension, not another damage cut`);
   assert.equal(boss.phase0.threshold,1900);
   const token=game.checkpoint();
   try{
    const next=row(frame+1,Array(players).fill(0));game.step(next);
    const after=game.stageState(),draws=game.draws();
    game.restore(token);game.step(next);
    assert.deepEqual(game.stageState(),after,'the phase HP survives rollback identically');
    assert.deepEqual(game.draws(),draws,'Boss gauge rendering survives rollback identically');
   }finally{game.release(token);}
   observed={players,frame,life:boss.life,floor:boss.phase0.threshold,limit:boss.phase0.limit};
   let transitioned=false;
   for(let follow=frame+2;follow<frame+boss.phase0.limit+1200;follow++){
    const prior=follow%8===0?game.stageState():null;
    game.step(row(follow,Array.from({length:players},(_,i)=>i===0&&prior?.message?.active?1:0)));
    if(!prior)continue;
    const event=prior.phaseTransitions.find(p=>p.frame>frame&&p.entity===boss.id);
    if(event){assert.equal(event.life,1900,'the timeout jumps to the authored floor');assert.ok(event.timedOut);observed.transition=event;transitioned=true;break;}
   }
   assert.ok(transitioned,'the authored Boss timeout and phase transition must still happen');break;
  }
  assert.ok(observed,'authored Normal phase was not reached');console.log(JSON.stringify(observed));
 }finally{game.close();}
}
