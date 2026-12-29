// Original ec_0907 spawns two persistent Dragon emitters. Their ECL89 turn
// must point toward the boss; reversing it sends both offscreen after one pass.
import assert from 'node:assert/strict';
import {parseEcl} from '../../ports/th143/web/stage-data.mjs';
import {loadSceneTest} from './scene-test-runtime.mjs';

const {m,archive}=await loadSceneTest(8,6,{seed:12345});
const turn=parseEcl(archive.read('ec_0907.ecl')).find(s=>s.name==='Dragon').code.find(i=>i.op===89);
assert.deepEqual(turn.args,[4,-9958,0],'exercise the original current-heading to target-heading turn');
const samples=[];let previousEmissions=0;
for(let frame=1;frame<=5400;frame++){
 m._boot_step(0);const state=m._stage_state()/4;
 assert.equal(m.HEAP32[state+9],0,`ECL execution at frame ${frame}`);
 if(frame%600)continue;
 const count=m._boot_commands(),p=m._boot_draw_buffer()/4;let visible=0;
 for(let k=0;k<count;k++){
  const row=m.HEAPF32.subarray(p+k*16,p+(k+1)*16);
  assert(row.every(Number.isFinite),`finite draw geometry at frame ${frame}`);
  if(row[0]>=9000&&row[0]<10000&&row[10]>0&&row[5]>=128&&row[5]<=512&&row[6]>=16&&row[6]<=464)visible++;
 }
 const emissions=m.HEAP32[state+7];
 assert(emissions>previousEmissions,`persistent Dragon emission at frame ${frame}`);
 assert(visible>0,`Dragon bullets return to the playfield at frame ${frame}`);
 samples.push({frame,emissions,visible});previousEmissions=emissions;
}
console.log(JSON.stringify({pass:true,scene:'09-07',frames:5400,samples}));
