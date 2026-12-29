const {runWorker}=require('./worker.cjs');
const assert=require('node:assert/strict');

const inject=`sync.qa=async function(action,arg){
 const h=emulator.module.HEAPU8,v=new DataView(h.buffer);
 if(action==='init'){
  const d=gameDataBase(),m=mailbox,base=guestBase(),load=d-patch.data_segment*16;
  const resident=residentAddress;globalThis.q={d,m,base,resident,tick:0,opens:[],history:[]};
  const open=emulator.module.FS.open;emulator.module.FS.open=function(...args){const s=open.apply(this,args);q.opens.push({tick:q.tick,path:s.path});return s;};
  h[resident+17]=arg==='extra'?6:5;h[resident+19]=48+h[resident+17];
  const entry=arg==='extra'?0xb80f:0xb7e4,at=load+0xacf7,segment=(load-base)/16+patch.code_segment;
  h[at]=0xea;v.setUint16(at+1,entry-patch.code_segment*16,true);v.setUint16(at+3,segment,true);emulator.module.thDirtyMark?.(base,0x100000);
  return {m,d,base,resident};
 }

 if(action==='advance'){
  for(let i=0;i<arg;i++){
   const n=q.tick++;const input=[q.opens.some(x=>/\\/OP\\.EXE$/i.test(x.path))?34:(n>=1500&&n%60<15?32:0),0,0];if(n===7702){capture(n);step(input,{frame:n});const expected=checksum();restore(n);step(input,{frame:n,replay:true});const actual=checksum();q.rollback={expected,actual};if(JSON.stringify(expected)!==JSON.stringify(actual))throw Error('title transition rollback differs');}else step(input,{frame:n});confirm(n+1);
   const program=emulator.module.UTF8ToString(emulator.module._emGetRunningProgram());
   const state=[program,h[q.resident+17],h[q.resident+19],h[q.resident+15],h[q.resident+48],mailbox];
   if(!q.last||state.some((a,i)=>a!==q.last[i])){q.history.push({tick:q.tick,state});q.last=state;}
  }
  return {tick:q.tick,history:q.history.slice(-20),opens:q.opens.filter(x=>/\\/(?:OP|MAIN|MAINE)\\.EXE$/i.test(x.path)),rollback:q.rollback,fault:sync.faultReport({cpu:false}).runtimeFailure};
 }
};\n`;

runWorker(inject,true,async command=>{
 await command('init','good');
 let v;
 for(let i=0;i<92;i++)v=await command('advance',100);
 assert(!v.fault,JSON.stringify(v.fault));assert(v.opens.some(x=>/\/MAINE\.EXE$/i.test(x.path)));assert(v.opens.some(x=>/\/OP\.EXE$/i.test(x.path)));
 assert(!v.opens.some(x=>/\/MAIN\.EXE$/i.test(x.path)),'held ending controls must not start a new game at the title');
 assert.deepEqual(v.rollback?.actual,v.rollback?.expected,'title transition must replay identically');assert(v.rollback,'rollback must cover the title transition');
 console.log('TH04 ending returns to title without carrying held inputs; rollback passed');
}).catch(error=>{console.error(error);process.exitCode=1;});
