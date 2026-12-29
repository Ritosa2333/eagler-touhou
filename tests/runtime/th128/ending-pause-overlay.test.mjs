import test from 'node:test';
import assert from 'node:assert/strict';
import {bootPlay} from './play.mjs';

test('pausing an Ending leaves its picture visible while native pause and resume still run',async()=>{
 const inputs=[],module={},initial={module,endingTicket:4,paused:false,
  endingHost:{owner:{input:{release(){inputs.push('release');}},setPaused(value){inputs.push(value);}}},
  audio:{state:'running',async suspend(){this.state='suspended';},async resume(){this.state='running';}}};
 const api=await bootPlay({expose:['pauseOriginalEnding','resumeOriginalEnding'],
  replace:{error:problem=>{throw problem;}}});
 const node=api.document.querySelector("#runtime-overlay");
 const state=Object.assign(api.state,initial);
 api.pauseOriginalEnding();await state.endingPausePromise;
 assert.equal(state.paused,true);assert.equal(node.hidden,true);assert.deepEqual(inputs,['release',true]);
 await api.resumeOriginalEnding();assert.equal(state.paused,false);assert.equal(state.audio.state,'running');assert.deepEqual(inputs,['release',true,false]);
});
