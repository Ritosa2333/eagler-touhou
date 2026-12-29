import assert from 'node:assert/strict';
import {a13Fixture} from './world-input.mjs';

const {open} = await a13Fixture();
const g=await open(2);let n=0,restored=false;
try{for(let f=0;f<240;f++){const row={frame:f,inputs:[{player:0,held:0},{player:1,held:512}]},snap=restored?null:g.checkpoint();const effect=g.step(row),sounds=effect?.sounds??[];
 if(sounds.length){assert.ok(sounds.every(r=>Number.isInteger(r.id)&&[0,1,2].includes(r.op)&&Number.isFinite(r.x)));n+=sounds.length;if(snap){g.restore(snap);assert.deepEqual(g.step(row)?.sounds,sounds);restored=true;}}
 if(snap)g.release(snap);assert.equal(g.stageState().soundRequests,0,'drained inside the speculative snapshot, not accumulated for the entire game');
}assert.ok(n>0&&restored,'actual original firing/ECL audio was retained for the confirmed frame, not discarded');console.log(JSON.stringify({originalSoundRequests:n,rewind:true,frames:240}));}finally{g.close();}
