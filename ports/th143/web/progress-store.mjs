// Native score-file milestones live separately from scene records and Replays.
const key='th143.progress.v1';
export class ProgressStore{
 constructor(storage){this.storage=storage;this.revision=-1;this.saved='';this.dirty=false;this.lastWrite=-Infinity;}
 restore(runtime){let value;try{value=JSON.parse(this.storage.getItem(key));}catch{}
  let accepted=false;if(Array.isArray(value)&&value.length===runtime._boot_progress_size()&&value.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=0x7fffffff)){
   const p=runtime._malloc(value.length*4);try{runtime.HEAP32.set(value,p/4);accepted=!!runtime._boot_progress_restore(p,value.length);}finally{runtime._free(p);}}
  if(!accepted)runtime._boot_progress_migrate();this.save(runtime,0,true);return accepted;
 }
 save(runtime,now=performance.now(),force=false){const revision=runtime._boot_progress_revision();if(revision!==this.revision){this.revision=revision;this.dirty=true;}
  if(!this.dirty||(!force&&now-this.lastWrite<1000))return;const p=runtime._boot_progress_state()/4,value=JSON.stringify(Array.from(runtime.HEAP32.subarray(p,p+runtime._boot_progress_size())));
  // A failed quota/access attempt is throttled too; dirty remains set until
  // a later successful write. Pagehide callers can force an immediate retry.
  this.lastWrite=now;
  try{if(value!==this.saved)this.storage.setItem(key,value);this.saved=value;this.dirty=false;}catch{}
 }
}
