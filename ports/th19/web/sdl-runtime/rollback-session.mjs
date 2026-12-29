// The native and browser sessions use the same T19N input codec and timeline.
// Each room owns one private instance, independent of game memory and saves.
import {sha256Hex} from './resource-integrity.mjs';
import {frameAsset} from './frame-asset.mjs';

export async function loadBattleFrames(frameId,fetchImpl=globalThis.fetch) {
 if(!/^[a-f0-9]{64}$/.test(frameId))throw Error('Missing TH19 frame module identity');
 if(!frameAsset)throw Error('TH19 multiplayer is unavailable in this build');
 const response=await fetchImpl(frameAsset);
 if(!response.ok)throw Error('TH19 frame module unavailable');
 const bytes=await response.arrayBuffer();
 if(await sha256Hex(bytes)!==frameId)throw Error('Wrong TH19 frame module');
 return WebAssembly.compile(bytes);
}

export function createBattleDriver(module,side,window) {
 if(![0,1].includes(side)||!Number.isInteger(window)||window<0||window>12)throw Error('Invalid rollback configuration');
 const driver=new WebAssembly.Instance(module).exports;
 driver._initialize();
 if(!driver.start(side,window))throw Error('Invalid TH19 input configuration');
 return driver;
}

export function putFrame(driver,frame,remote,input) {
 if(!driver.put(frame,+remote,input.keys,input.direct,input.x,input.y))throw Error('TH19 input rejected');
}
const equal=(a,b)=>a.keys===b.keys&&a.direct===b.direct&&a.x===b.x&&a.y===b.y;
const validate=i=>{if(!i||!Number.isInteger(i.keys)||i.keys<0||i.keys>2047||![0,1].includes(i.direct)||!Number.isFinite(i.x)||!Number.isFinite(i.y)||Math.abs(i.x)>512||Math.abs(i.y)>512)throw Error('Invalid input');return {...i};};
export class RollbackSession {
 constructor(core,{driver,side=0,window=8,send=()=>{},commit=()=>{}}={}){
  if(!driver||![0,1].includes(side)||!Number.isInteger(window)||window<0||window>12)throw Error('Invalid rollback configuration');
  Object.assign(this,{driver,core,side,window,send,commit});
  this.frame=0;this.confirmed=0;this.remoteEnd=0;this.rollbacks=0;this.resimulated=0;
  this.local=new Map();this.remote=new Map();this.records=new Map();this.snapshots=new Map();
 }
 receive(frame,input){
  if(!Number.isSafeInteger(frame)||frame<0||frame>this.frame+300)throw Error('Invalid input frame');input=validate(input);
  if(frame<this.confirmed)return;
  const old=this.remote.get(frame);if(old&&!equal(old,input))throw Error('Conflicting confirmed input');
  this.remote.set(frame,input);
  // T19N accepts 300 frames ahead. Only already simulated frames need to
  // enter the bounded rollback ring immediately. Keep the rest for execute().
  if(!old&&frame<this.frame)putFrame(this.driver,frame,true,input);
  while(this.remote.has(this.remoteEnd))this.remoteEnd++;
 }
 execute(frame,resimulating){
  const local=this.local.get(frame),actual=this.remote.get(frame);
  putFrame(this.driver,frame,false,local);
  if(actual)putFrame(this.driver,frame,true,actual);
  const decision=this.driver.prepare(frame);
  if(!decision){
   if(resimulating)throw Error('Missing TH19 replay input');
   return false;
  }
  const remote=actual??{keys:this.driver.held(1-this.side),direct:0,x:0,y:0};
  const inputs=this.side===0?[local,remote]:[remote,local];
  const speculative=decision===2;
  if(speculative&&this.core.canPredict?.(...inputs)===false)return false;
  // Confirmed frames cannot change: copy only the states needed to repair
  // prediction. This avoids deep-copying two worlds on every ordinary tick.
  if(speculative&&!this.snapshots.has(frame))this.snapshots.set(frame,this.core.save());
  // Native effects must be returned as data, never emitted during speculation.
  const effects=this.core.step(frame,...inputs,{resimulating,speculative});
  if(!this.driver.finish(frame))throw Error('TH19 input changed during step');
  this.records.set(frame,{remote:{...remote},effects});return true;
 }
 reconcile(){
  const begin=this.driver.dirty();
  if(begin!==-1){
   const end=this.frame;
   if(!this.driver.rewindFrames(begin))throw Error('TH19 correction escaped history');
   const saved=this.snapshots.get(begin);if(saved===undefined)throw Error('Missing rollback checkpoint');
   this.core.load(saved);for(const [f,s] of this.snapshots)if(f>begin){this.core.release?.(s);this.snapshots.delete(f);}
   for(let f=begin;f<this.frame;f++){
    if(!this.execute(f,true)){
     this.frame=f;
     for(const key of this.records.keys())if(key>=f)this.records.delete(key);
     break;
    }
    this.resimulated++;
   }
   if(!this.driver.corrected(this.frame<end))throw Error('TH19 correction did not finish');
   this.rollbacks++;
  }
  const end=this.driver.confirmed()+1;
  while(this.confirmed<end){const f=this.confirmed,record=this.records.get(f);this.commit(f,record.effects);
   this.core.release?.(this.snapshots.get(f));this.snapshots.delete(f);this.local.delete(f);this.remote.delete(f);this.records.delete(f);this.confirmed++;
  }
 }
 advance(input){
  this.reconcile();
  if(!this.local.has(this.frame)){const own=validate(input);this.local.set(this.frame,own);this.send(this.frame,own);}
  if(!this.execute(this.frame,false))return false;this.frame++;this.reconcile();return true;
 }
 close(){for(const s of this.snapshots.values())this.core.release?.(s);this.snapshots.clear();this.records.clear();this.local.clear();this.remote.clear();}
}
