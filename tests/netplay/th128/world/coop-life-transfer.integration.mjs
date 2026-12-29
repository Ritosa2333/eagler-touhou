import assert from 'node:assert/strict';
import {a13Fixture} from './world-input.mjs';

const {open} = await a13Fixture();
const g=await open(2);
let frame=0;const tick=(a,b)=>{g.step({frame:frame++,inputs:[a,b].map((held,player)=>({player,held}))});return g.state();};
try{
 for(let i=0;i<4;i++)tick(128,64);let st=g.state();assert.ok(Math.abs(st.seats[1].rawX-st.seats[0].rawX)<=20*128);
 for(let i=0;i<3;i++){tick(8,0);st=tick(0,0);}assert.equal(st.seats[0].transferTaps,3,'five Shift taps with fire released must be owned by the donor');
 assert.ok(g.draws().some(r=>r.id===0x39000000&&r.sprite===76-32),"third Shift tap renders authored L 3/5 next to the donor");
 for(let i=0;i<25;i++)st=tick(0,0);assert.equal(st.seats[0].transferTaps,0,'timed-out tap chains must be forgotten');
 for(let i=0;i<4;i++){tick(8,0);st=tick(0,0);}assert.equal(st.seats[0].transferTaps,4);
 const snap=g.checkpoint(),before=st;const predicted=tick(512|8,0);assert.equal(predicted.seats[0].motivation,before.seats[0].motivation);g.restore(snap);frame--;g.release(snap);
 st=tick(8,0);assert.equal(st.seats[0].motivation,before.seats[0].motivation-10000);assert.equal(st.seats[1].motivation,before.seats[1].motivation);assert.equal(st.lifeGifts,1);assert.equal(st.seats[0].transfers,1);
 for(let i=0;i<20;i++)st=tick(8,0);assert.equal(st.seats[1].motivation,before.seats[1].motivation+10000);assert.equal(st.lifeGifts,0);assert.equal(st.seats[0].transfers,1,'held Shift is not another press');
 console.log(JSON.stringify({frames:frame,motivation:st.seats.map(s=>s.motivation),transfers:st.seats.map(s=>s.transfers),rollBackNoGift:true}));
}finally{g.close();}
