import {FireControl} from './fire-control.js';
import {unpackTouch,MAX_INPUT} from './touch-input.js';
import {createVersusPause} from './native-versus-pause.mjs';
import {versusSystemInput} from './native-versus-input.mjs';
import {validChargeSample} from './native-charge-history.mjs';

// A per-match replica receives the exact native input accepted by the players.
// Autofire's room-wide clock and selection key counters do not enter its state.
export function createConfirmedReplica(engine,options={}){
 const pause=createVersusPause(options);let frame=0;
 return {pause,get frame(){return frame;},step(row){
  if(!row||!Array.isArray(row.inputs)||row.inputs.length!==2||row.inputs.some(n=>!Number.isSafeInteger(n)||n<0||n>MAX_INPUT))throw Error('观战确认输入无效');
  pause.advance(row.inputs,engine._th03_classic_scene(),engine._th03_classic_surrender_allowed());
  if(row.native!==null){
   const input=row.native,applied=row.appliedInputs;
   if(!Array.isArray(input)||input.length!==4||input.some(n=>!Number.isInteger(n)||n<0)||input[0]>63||input[1]>63||input[2]>0x3fff||input[3]>3||
      !Array.isArray(applied)||applied.length!==2||applied.some(n=>!Number.isSafeInteger(n)||n<0||n>MAX_INPUT))throw Error('原生确认输入无效');
   if(row.surrender){const [seat,whole]=row.surrender;if(![0,1].includes(seat)||typeof whole!=='boolean')throw Error('观战结束操作无效');engine._th03_classic_surrender(seat,whole);}
   applied.forEach((value,seat)=>{const touch=unpackTouch(value);engine._th03_classic_touch(seat,touch.active,touch.begin||false,touch.unlimited,touch.x,touch.y);});
   engine._th03_classic_assist_pair(options.focus!==false&&!!(applied[0]&64),options.focus!==false&&!!(applied[1]&64));
   const charges=row.charge;
   if(charges!==undefined&&(!Array.isArray(charges)||charges.length!==2||charges.some(sample=>!validChargeSample(sample))))throw Error('观战蓄力输入无效');
   engine._th03_classic_charge_enable(charges?1:0);
   if(charges)charges.forEach((sample,seat)=>engine._th03_classic_charge_set(seat,1,...sample));
   const result=engine._th03_classic_step_pair(...input);if(result!==0)throw Error('观战原生对局失败：'+result);
  }
  frame++;return row.native!==null;
 }};
}

// Re-simulate only the immutable input prefix emitted by the players.
export function createConfirmedDriver(engine,options={}){
 const fire=[new FireControl(),new FireControl()],pause=createVersusPause(options);let frame=0,focus=[false,false];
 return {pause,get frame(){return frame;},get focus(){return focus;},step(pair,charges){
  if(!Array.isArray(pair)||pair.length!==2||pair.some(v=>!Number.isSafeInteger(v)||v<0||v>MAX_INPUT))throw Error('确认输入无效');
  if(charges!==undefined&&(!Array.isArray(charges)||charges.length!==2||charges.some(sample=>!validChargeSample(sample))))throw Error('确认蓄力数据无效');
  let inputs=pair;const menu=pause.advance(inputs,engine._th03_classic_scene(),engine._th03_classic_surrender_allowed());
  if(menu.paused){fire.forEach(f=>f.reset());focus=[false,false];frame++;return false;}
  if(menu.resumed){fire.forEach(f=>f.reset());if(menu.result>1)engine._th03_classic_surrender(menu.seat,menu.result===3);inputs=[0,0];}
  inputs.forEach((value,seat)=>{const t=unpackTouch(value);engine._th03_classic_touch(seat,t.active,t.begin||false,t.unlimited,t.x,t.y);});
  const selecting=engine._th03_classic_scene()===3;
  const lanes=inputs.map((bits,index)=>(bits&31)|((selecting?fire[index].selection(!!(bits&512),!!(bits&32)):fire[index].sample(!!(bits&512),!!(bits&32),frame*1000/60,!(bits&1024)))?32:0));
  focus=inputs.map(value=>options.focus!==false&&!!(value&64));engine._th03_classic_assist_pair(focus[0],focus[1]);
  const system=versusSystemInput(engine._th03_classic_scene(),inputs,lanes,options.sharedIntermission);
  const charge=((inputs[0]&32)?1:0)|((inputs[1]&32)?2:0);
  if(engine._th03_classic_charge_enable){engine._th03_classic_charge_enable(charges?1:0);if(charges)charges.forEach((sample,p)=>engine._th03_classic_charge_set(p,1,...sample));}
  const result=engine._th03_classic_step_pair(lanes[0],lanes[1],system,charge);if(result!==0)throw Error('原生对局重放失败：'+result);frame++;return true;
 }};
}
