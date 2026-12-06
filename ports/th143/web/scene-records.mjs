import {sceneIdentity} from './scene-loader.mjs';
const storageKey='th143.scene-records.v2';
function valid(value,maxScore=999999999){return Array.isArray(value)&&value.length===4&&value.every(Number.isSafeInteger)&&value.every(n=>n>=0)&&value[0]<=99999999&&value[1]<=value[0]&&value[2]<=maxScore&&value[3]<=1023;}
function read(storage,key){try{return JSON.parse(storage.getItem(key));}catch{return null;}}
function legacy(value){return valid(value,999999990)?[value[0],value[1],Math.trunc(value[2]/10),value[3]]:null;}
export class SceneRecords{
 constructor(storage,onRecord=null){
  this.onRecord=onRecord;
  this.storage=storage;this.records={};this.active=null;this.last='';this.dirty=false;this.lastWrite=-Infinity;
  const saved=read(storage,storageKey);if(saved&&typeof saved==='object'&&!Array.isArray(saved))for(const [key,value]of Object.entries(saved))if(/^\d{2}-\d{2}$/.test(key)&&valid(value))this.records[key]=value;
  // Native score memory stores display / 10. Preserve the old keys and migrate
  // each missing record once; v2 always wins, including zero-score records.
  const previous=read(storage,'th143.scene-records.v1');if(previous&&typeof previous==='object'&&!Array.isArray(previous))for(const [key,value]of Object.entries(previous)){const migrated=legacy(value);if(/^\d{2}-\d{2}$/.test(key)&&!this.records[key]&&migrated)this.records[key]=migrated;}
  const old=legacy(read(storage,'th143.stage01.record.v1'));if(!this.records['01-01']&&old)this.records['01-01']=old;
 }
 publish(runtime){for(const [key,value]of Object.entries(this.records)){const [day,scene]=key.split('-').map(n=>Number(n)-1);runtime._boot_set_scene_record(day,scene,...value);}}
 select(runtime,day,scene){
  this.save(runtime);this.active=sceneIdentity(day,scene).key;
  const value=this.records[this.active]||[0,0,0,0];runtime._stage_restore_record(...value);this.last=JSON.stringify(value);
 }
 suspend(runtime){this.save(runtime);this.active=null;this.last='';}
 save(runtime,now=performance.now(),force=false){
  if(this.active&&runtime._stage_replay_mode?.()!==2){
   const p=runtime._stage_record()/4,value=Array.from(runtime.HEAP32.subarray(p,p+4)),serialized=JSON.stringify(value);
   if(serialized!==this.last&&valid(value)){
    const [day,scene]=this.active.split('-').map(n=>Number(n)-1);
    this.onRecord?.(runtime,day,scene,this.records[this.active]||[0,0,0,0],value);
    this.records[this.active]=value;this.last=serialized;this.dirty=true;
    runtime._boot_set_scene_record(day,scene,...value);
   }
  }
  // Keep observing records while a write is throttled. Pending data survives
  // leaving a scene, and a failed attempt retries at most once per second.
  if(!this.dirty||(!force&&now-this.lastWrite<1000))return;this.lastWrite=now;
  try{this.storage.setItem(storageKey,JSON.stringify(this.records));this.dirty=false;}catch{}
 }
}
