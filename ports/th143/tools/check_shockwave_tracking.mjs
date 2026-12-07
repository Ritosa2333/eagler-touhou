// Real ec_1003.ecl: move the player after the stream starts and verify that
// successive shockwaves turn towards the new position, across two volleys.
import assert from 'node:assert/strict';
import {loadSceneTest} from './scene-test-runtime.mjs';
const {m}=await loadSceneTest(9,2,{seed:143,parity:true});
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a)),seen=new Set(),births=[];
for(let frame=1;frame<=1600;frame++){
 m._stage_input(frame>=320&&frame<350?32:frame>=820&&frame<860?16:0);
 m._boot_step(0);
 const sp=m._stage_state()/4;assert.equal(m.HEAP32[sp+9],0,`ECL errors at ${frame}`);
 const p=m._stage_parity_entities()/4,count=m.HEAP32[p],entities=[];
 for(let k=0;k<count;k++){const i=p+1+k*9;entities.push({id:m.HEAP32[i],hp:m.HEAP32[i+1],x:m.HEAPF32[i+3],y:m.HEAPF32[i+4]});}
 const boss=entities.find(e=>e.id===2);if(!boss)continue;
 for(const e of entities)if(e.hp===1&&!seen.has(e.id)){seen.add(e.id);births.push({frame,id:e.id,angle:Math.atan2(e.y-boss.y,e.x-boss.x),target:Math.atan2(m.HEAPF32[sp+13]-boss.y,m.HEAPF32[sp+12]-boss.x)});}
}
const groups=[];for(const b of births){let group=groups.at(-1);if(!group||b.frame-group.at(-1).frame>2)groups.push(group=[]);group.push(b);}
const results=groups.slice(0,2).map(group=>{
 assert.equal(group.length,240,'Original stream emits a new shockwave for 240 consecutive frames');
 const turning=group.filter(b=>b.frame>=360&&b.frame<=450||b.frame>=870&&b.frame<=960);
 assert(turning.length>=60,'Need a complete stationary-target tail after moving');
 const first=turning[0],last=turning.at(-1),before=Math.abs(wrap(first.target-first.angle)),after=Math.abs(wrap(last.target-last.angle));
 assert(after<before*.55,`Shockwave stream must converge on player: ${before} -> ${after}`);
 return {first:group[0].frame,last:group.at(-1).frame,count:group.length,errorBefore:before,errorAfter:after};
});
assert.equal(results.length,2,'Must complete two independent volleys');
console.log(JSON.stringify({pass:true,scene:'10-3',movingTarget:true,volleys:results}));
