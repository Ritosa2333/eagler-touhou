import assert from 'node:assert/strict';
import {a13Fixture} from './world-input.mjs';

const {open} = await a13Fixture();
for(const players of [2,3]){
 const g=await open(players);const row=f=>({frame:f,inputs:Array.from({length:players},(_,player)=>({player,held:0}))});
 let ended=false,firstGhost=0,allGhosts=0;try{for(let f=0;f<30000;f++){const result=g.step(row(f)),st=g.state();const ghosts=st.seats.filter(s=>s.retired);if(ghosts.length&&!firstGhost)firstGhost=st.frame;
  if(ghosts.length===players&&!allGhosts)allGhosts=st.frame;if(st.wipeFrames>=180){assert.equal(result?.teamOver,true,'native terminal must propagate under confirmed input');assert.equal(st.frame-allGhosts,179);
   const cens=st.frame;const snap=g.checkpoint();assert.equal(g.step(row(f+1)).teamOver,true);assert.equal(g.state().frame,cens);g.restore(snap);g.release(snap);
   console.log(JSON.stringify({players,firstGhost,allGhosts,teamEnd:st.frame,counts:st.seats.map(s=>s.deaths)}));ended=true;break;}
 }assert.ok(ended,'team did not finish');assert.ok(firstGhost<allGhosts,'individual death must not end the team');}finally{g.close();}
}
