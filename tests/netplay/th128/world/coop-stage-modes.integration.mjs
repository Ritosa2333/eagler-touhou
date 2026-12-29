import assert from 'node:assert/strict';
import {loadWorldInput} from './world-input.mjs';
import {prepareCoopStage} from '../../../../ports/th128-mp/runtime/preview-world.mjs';
import {makeCoopRules} from '../../../../ports/th128-mp/runtime/coop-rules.mjs';

const {resources, factory} = await loadWorldInput();
const seen=[];
for(const route of ['A','B','C','EX'])for(const players of [2,3])for(const difficulty of route==='EX'?[4]:[0,1,2,3]){
 const rules=makeCoopRules({schema:'th128-coop/1',mode:'same-stage-coop',matchId:'modes-offline',epoch:1,route,players,difficulty,challengeMode:false,seed:5314,inputDelay:0,rollbackWindow:0,...resources.build});
 let starts=0;
 const prepared=await prepareCoopStage({rules,resources,factory,onFactory(){},onWorldStart(){starts++},onTick(){}});
 const game=await prepared.openCoopStage(rules);try{
  assert.equal(starts,1);for(let frame=0;frame<360;frame++)game.step({frame,inputs:Array.from({length:players},(_,i)=>({player:i,held:512}))});
  const state=game.state();assert.deepEqual([state.ecl,state.rank,state.frame,state.seats.length],[rules.ecl,difficulty,360,players]);
  assert.ok(game.draws().filter(x=>x.drawPass==='player'&&x.id%10===0).length>=players);
  assert.ok(state.spawns>0,'native authored ECL must run');seen.push([players,route,difficulty,state.spawns]);
 }finally{game.close();}
}
console.log(JSON.stringify({actualStageOpening:seen,sharedWorlds:seen.length,ticks:360*seen.length,coreSHA256:resources.build.coreSHA256}));
