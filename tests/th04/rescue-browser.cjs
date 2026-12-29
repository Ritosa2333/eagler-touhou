const {runWorker}=require('./worker.cjs');
const assert=require('node:assert/strict');

const inject=`sync.qa=function(action,arg){
 const h=emulator.module.HEAPU8,v=new DataView(h.buffer),m=mailbox,cb=m-patch.mailbox_cs_offset,d=gameDataBase();
 if(action==='init'){globalThis.q={tick:0};return sync.snapshot();}
 if(action==='advance'){const log=[];for(let i=0;i<arg;i++){let n=q.tick++;
  if(n===50){h[cb+0x95bb]=1;h[m+609+16+4]=1;h[m+609+4]=5;}
  if(n>=55){for(let at of [0x464e,0x4652])v.setUint16(d+at,240*16,true);for(let at of [0x4650,0x4654])v.setUint16(d+at,320*16,true);v.setUint16(d+0x4662,255,true);}
  step([n>=70&&n<140&&Math.floor((n-70)/6)%2===0?64:0,0,0],{frame:n});confirm(n+1);if(n%5===0)log.push({n,progress:Array.from(h.slice(cb+0x9e6b,cb+0x9e75)),out:h[cb+0x95bb],target:h[cb+0x9e71],p1:Array.from(h.slice(m+609,m+625)),p2:Array.from(h.slice(m+625,m+641)),p3:Array.from(h.slice(m+641,m+657)),op:Array.from(h.slice(cb+0xa004,cb+0xa00a)),state:sync.snapshot()});
 }return log;}
};\n`;

runWorker(inject,false,async command=>{
 await command('init');
 const t=await command('advance',230);
 const before=t.find(row=>row.n===110),after=t.find(row=>row.n===120);
 assert.equal(before.target,1);
 assert.equal(before.out,1);
 assert.equal(after.out,0);
 assert.equal(after.p1[4],2);
 assert.equal(after.p2[4],2);
 console.log('TH04 nearby ghost rescued instead of closer living player');
}).catch(error=>{console.error(error);process.exitCode=1;});
