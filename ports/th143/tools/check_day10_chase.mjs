// Exercise the original Day10/9 NearAttack cancellation and repeated chase.
import assert from 'node:assert/strict';
import {loadSceneTest} from './scene-test-runtime.mjs';

const {m,data}=await loadSceneTest(9,8);
const read=()=>{const p=m._stage_state()/4;return {frame:m.HEAP32[p+1],phase:m.HEAP32[p+2],errors:m.HEAP32[p+9],x:m.HEAPF32[p+14],y:m.HEAPF32[p+15]};};
let freeze=null;
// Standing still lets the first chase enter NearAttack (<96 pixels).
for(let k=0;k<600;k++){
 m._boot_step(0);const s=read();assert.equal(s.errors,0);
 if(k>220&&Math.hypot(s.x,s.y-400)<96){freeze=s;break;}
}
assert(freeze,'original NearAttack must be reached');
// Move the target to the opposite arena edge after NearAttack. The same
// original main ECL must acquire it again rather than retain a fixed point.
const moves=[];
for(let k=0;k<720;k++){
 const p=m._stage_state()/4;m.HEAPF32[p+12]=160;m.HEAPF32[p+13]=80;
 m._boot_step(0);const s=read();assert.equal(s.errors,0);assert.equal(s.phase,1);
 if(k%60===0)moves.push(s);
}
assert(moves.some(s=>Math.hypot(s.x-freeze.x,s.y-freeze.y)>80),'boss must resume chasing after its first NearAttack');
assert(moves.slice(3).some(s=>Math.hypot(s.x-160,s.y-80)<150),'later chase must approach the new player position');
console.log(JSON.stringify({pass:true,scene:data.key,nearAttack:freeze,samples:moves}));
