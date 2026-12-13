// TH128 tools adapted from fixed upstream thprac; MIT licenses/THPRAC-MIT.txt.
import {readThprac128Native} from './thprac128.mjs';
import {FrameStepper} from './timing.mjs';
export const THPRAC128_SPEED=Object.freeze({fps:60,slow:15,fast:1,free:false});
function record(v){return v&&typeof v==='object'&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null)&&Object.values(Object.getOwnPropertyDescriptors(v)).every(d=>Object.hasOwn(d,'value'));}
export function validateThprac128Speed(input={}){
 if(!record(input)||Object.keys(input).some(k=>!['fps','slow','fast','free'].includes(k)))throw new Error('Invalid practice speed fields');
 const value={...THPRAC128_SPEED,...input};
 if(typeof value.free!=='boolean'||!['fps','slow','fast'].every(k=>Number.isSafeInteger(value[k]))||value.fps<60||value.fps>6000||value.slow<1||value.slow>60||value.fast<1||value.fast>21||(!value.free&&(value.fps>180||(value.fps-60)%15)))throw new Error('Practice speed outside upstream bounds');
 return Object.freeze(value);
}
export function validateThprac128ToolHistory(input={events:[],speed:[]},frames=36000001){
 if(!record(input)||Object.keys(input).some(k=>!['events','speed'].includes(k))||!Number.isSafeInteger(frames)||frames<1||frames>36000001)throw new Error('Invalid practice tool history');
 const result={};for(const key of ['events','speed']){const rows=input[key];if(!Array.isArray(rows)||rows.length>4096)throw new Error('Practice tool history budget');let previous=-1;
 result[key]=rows.map(row=>{if(!Array.isArray(row)||row.length!==2||!Number.isSafeInteger(row[0])||row[0]<=previous||row[0]>=frames)throw new Error('Practice schedule frame order or recorded history differs');previous=row[0];
 const value=key==='speed'?validateThprac128Speed(row[1]):row[1];if(key==='events'&&(!Number.isSafeInteger(value)||value<0||value>127))throw new Error('Invalid practice mask');return Object.freeze([row[0],value]);});Object.freeze(result[key]);}
 return Object.freeze(result);
}
export class Thprac128LogicClock{
 constructor(fixed=new FrameStepper()){if(!(fixed instanceof FrameStepper))throw new Error('Fixed60 clock required');this.fixed=fixed;this.reset();}
 reset(){this.previous=null;this.virtual=0;this.debt=0;this.fixed.reset();}
 advance(now,active,fps=60,liveBattle=false){
  if(!Number.isFinite(now)||!Number.isFinite(fps)||fps<1||fps>15360)throw new Error('Invalid practice scheduler clock or rate');
  if(this.previous!==null&&this.fixed.previous!==this.virtual)this.reset();
  if(this.previous===null||!active){this.previous=now;this.debt=0;this.fixed.advance(this.virtual,false);return{steps:0,stalled:false};}
  const elapsed=now-this.previous;this.previous=now;
  if(liveBattle&&fps===60&&this.debt===0){
   this.virtual+=elapsed;
   return this.fixed.advance(this.virtual,true,true);
  }
  if(elapsed<0||elapsed>250){this.debt=0;this.fixed.advance(this.virtual,false);return{steps:0,stalled:true};}
  this.debt+=elapsed*fps/60;let steps=0;
  // At normal speed use the same callback budget as ordinary play. Keep
  // undispatched time for subsequent callbacks so a late display loses no ticks.
  const budget=fps===60?4:256;
  while(this.debt>0&&steps<budget){
   const delta=Math.min(this.debt,Math.min(4,budget-steps)*this.fixed.step);
   this.debt-=delta;this.virtual+=delta;steps+=this.fixed.advance(this.virtual,true).steps;
  }
  return{steps,stalled:false};
 }
}
export class Thprac128Settings{
 constructor(storage=globalThis.localStorage){this.storage=storage;this.key='th128.owned-thprac-options.v1';}
 checked(v){if(!record(v)||Object.keys(v).length!==2||typeof v.enabled!=='boolean'||!['zh','en','ja'].includes(v.locale))throw new Error('Invalid owned thprac settings');return Object.freeze({enabled:v.enabled,locale:v.locale});}
 read(){const raw=this.storage.getItem(this.key);return raw===null?this.checked({enabled:true,locale:'zh'}):this.checked(JSON.parse(raw));}
 write(value){const v=this.checked(value),raw=JSON.stringify(v);this.storage.setItem(this.key,raw);if(this.storage.getItem(this.key)!==raw)throw new Error('Owned thprac settings durable full readback differs');return this.read();}
 launch(config={}){const value={...this.read()};if(Object.hasOwn(config.options??{},'thpracEnabled')){if(typeof config.options.thpracEnabled!=='boolean')throw new Error('Launcher thpracEnabled must be boolean');value.enabled=config.options.thpracEnabled;}return Object.freeze(value);}
}
export function installThprac128ToolPlayback(module,events,generation){
 if(typeof module._th128_world_thprac_tools_playback!=='function'){if(events.length)throw new Error('Practice tool playback native ABI missing');return;}
 const bytes=new Uint8Array(events.length*8),view=new DataView(bytes.buffer);for(const[row,[frame,mask]]of events.entries()){view.setUint32(row*8,frame,true);view.setUint32(row*8+4,mask,true);}
 const p=bytes.length?module._malloc(bytes.length):0;try{if(bytes.length)module.HEAPU8.set(bytes,p);if(module._th128_world_thprac_tools_playback(p,bytes.length,generation)!==1)throw new Error(module.UTF8ToString(module._th128_world_error())||'Native practice tool playback rejected');}finally{if(p)module._free(p);}
}
export function createThprac128Tools(module,session,{isCurrent=()=>true,playback=false,history,initial,generation}={}){
 if(session)generation=readThprac128Native(module,session).generation;
 if(!Number.isSafeInteger(generation)||generation<1||['_th128_world_thprac_tools_set','_th128_world_thprac_tools_state'].some(k=>typeof module[k]!=='function'))throw new Error('Actual TH128 practice tools native owner missing');
 let closed=false,speed=validateThprac128Speed(),speeds=[],saved=history?validateThprac128ToolHistory(history):null;
 const current=()=>{if(closed||!isCurrent())throw new DOMException('Practice tools owner closed','AbortError');};
 const snapshot=()=>{current();const s=JSON.parse(module.UTF8ToString(module._th128_world_thprac_tools_state()));if(s.schema!=='th128-thprac-tools/1'||s.generation!==generation||!Number.isSafeInteger(s.frame)||s.frame<0||!Number.isInteger(s.mask)||s.mask<0||s.mask>127||s.playLock!==playback)throw new Error('Actual practice tool generation/frame/playLock differs');validateThprac128ToolHistory({events:s.events,speed:[]});return Object.freeze(s);};
 const setMask=mask=>{current();if(playback||!Number.isSafeInteger(mask)||mask<0||mask>127)throw new Error('Practice playLock or invalid mask');if(module._th128_world_thprac_tools_set(mask,generation)!==1)throw new Error(module.UTF8ToString(module._th128_world_error()));return snapshot();};
 const setSpeed=value=>{const s=snapshot();if(playback)throw new Error('Practice replay playLock');const v=validateThprac128Speed(value);if(speeds.length>=4096&&speeds.at(-1)?.[0]!==s.frame)throw new Error('Practice speed history budget');if(speeds.at(-1)?.[0]===s.frame)speeds.pop();speeds.push([s.frame,v]);speed=v;return speed;};
 const speedFor=frame=>{current();if(saved){let v=THPRAC128_SPEED;for(const row of saved.speed){if(row[0]>frame)break;v=row[1];}return v;}return speed;};
 snapshot();if(initial&&!playback){setMask(initial.mask);setSpeed(initial.speed);}
 return Object.freeze({snapshot,setMask,setSpeed,speedFor,generation,playback,
  history(frames){const s=snapshot();return validateThprac128ToolHistory({events:s.events.filter(row=>row[0]<frames),speed:speeds.filter(row=>row[0]<frames)},frames);},
  close(){closed=true;}
 });
}
