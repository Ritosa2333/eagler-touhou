import {normalizeInput,packInputs} from './multiplayer-input.mjs';
export class MultiplayerSimulation {
  constructor(core,platform){this.core=core;this.platform=platform;this.checkpoints=new Map();this.pendingInputs=new Map();this.confirmedInputs=[];this.frame=0;this.confirmedThrough=-1;}
  check(result){if(result<0)throw Error(this.core.UTF8ToString(this.core._thkkd_error()));return result;}
  start({count=2,host=0,difficulty=1,seed=1,selections=[0,3,6],challenge=false}={},{readOnly=false}={}){
    this.check(this.core._thkkd_mp_start(count,host,difficulty,seed,...[0,1,2].map(i=>i<count?selections[i]??0:0),+challenge));
    this.options={count,host,difficulty,seed:seed>>>0,selections:[...selections].slice(0,count),challenge};
    this.platform.effects.allowFileWrites=!readOnly;this.platform.effects.bootstrap();this.platform.settleMusic?.(this.core._thkkd_word(0xa78e28),this.core._thkkd_word(0xa8ce5c));this.frame=0;this.confirmedThrough=-1;this.checkpoints.clear();this.pendingInputs.clear();this.confirmedInputs=[];
  }
  checkpoint(){
    const slot=this.frame%13;this.check(this.core._thkkd_mp_checkpoint(slot));this.checkpoints.set(this.frame,{slot,platform:this.platform.effects.snapshot()});
    for(const frame of this.checkpoints.keys())if(frame<this.frame-12)this.checkpoints.delete(frame);
  }
  step(inputs,{confirm=true}={}){
    if(!Array.isArray(inputs)||inputs.length!==this.options.count)throw Error('席位输入无效');inputs=inputs.map(normalizeInput);
    if(!confirm&&this.frame-this.confirmedThrough>12)throw Error('预测超过十二帧窗口');
    if(!confirm)this.checkpoint();const frame=this.frame;this.platform.effects.begin(frame);
    if(inputs.every(value=>typeof value==='number'))this.check(this.core._thkkd_mp_step(inputs[0],inputs[1],inputs[2]||0));else{const packed=new Uint32Array(9);packed.set(packInputs(inputs));this.core.HEAPU32.set(packed,this.core._thkkd_mp_input_words()>>>2);this.check(this.core._thkkd_mp_step_inputs());}this.platform.effects.end();this.pendingInputs.set(frame,[...inputs]);this.frame++;
    if(confirm)this.confirm(frame);return this.frame;
  }
  restore(frame){
    if(!Number.isSafeInteger(frame)||frame<=this.confirmedThrough||frame>=this.frame)throw Error('回滚目标无效');
    if(this.frame-frame>12)throw Error('回滚超过十二帧窗口');
    const saved=this.checkpoints.get(frame);if(!saved)throw Error('回滚超过十二帧窗口');
    this.check(this.core._thkkd_mp_restore(saved.slot));this.platform.effects.restore(saved.platform,frame);
    for(const n of this.checkpoints.keys())if(n>frame)this.checkpoints.delete(n);
    for(const n of this.pendingInputs.keys())if(n>=frame)this.pendingInputs.delete(n);this.frame=frame;
  }
  confirm(through){
    if(!Number.isSafeInteger(through)||through>=this.frame)throw Error('确认帧超出模拟范围');
    for(let frame=this.confirmedThrough+1;frame<=through;++frame){const inputs=this.pendingInputs.get(frame);if(!inputs)throw Error('确认帧缺少席位输入');this.confirmedInputs.push(inputs);this.onConfirmedInput?.(frame,inputs);this.pendingInputs.delete(frame);}
    this.platform.effects.confirm(through);this.confirmedThrough=Math.max(this.confirmedThrough,through);
    for(const frame of this.checkpoints.keys())if(frame<=this.confirmedThrough)this.checkpoints.delete(frame);
  }
  bytes(){const size=this.core._thkkd_mp_state_size();return this.core.HEAPU8.slice(this.core._thkkd_mp_state_data(),this.core._thkkd_mp_state_data()+size);}
  async digest(){const native=this.bytes(),extra=new TextEncoder().encode(JSON.stringify(this.platform.effects.logicalState()));const combined=new Uint8Array(native.length+extra.length);combined.set(native);combined.set(extra,native.length);return [...new Uint8Array(await crypto.subtle.digest('SHA-256',combined))].map(v=>v.toString(16).padStart(2,'0')).join('');}
}
