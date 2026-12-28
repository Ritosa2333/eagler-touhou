import {applyMatchControls,createMatchInput} from './native-match-input.mjs';
import {MAX_INPUT} from './touch-input.js';
import {createVersusPause} from './native-versus-pause.mjs';
import {validChargeSample} from './native-charge-sample.mjs';

// A per-match replica receives the exact native input accepted by the players.
// Autofire's room-wide clock and selection key counters do not enter its state.
export function createConfirmedReplica(engine,options={}){
 const pause=createVersusPause(options);let frame=0;
 return {pause,get frame(){return frame;},step(row){
  if(!row||!Array.isArray(row.inputs)||row.inputs.length!==2||row.inputs.some(n=>!Number.isSafeInteger(n)||n<0||n>MAX_INPUT))throw Error('观战确认输入无效');
  const {native: input, appliedInputs: applied, charge: charges, surrender} = row;
  // A rejected row must not consume a pause edge or change either player.
  if (input !== null) {
   if(!Array.isArray(input)||input.length!==4||input.some(n=>!Number.isInteger(n)||n<0)||input[0]>63||input[1]>63||input[2]>0x3fff||input[3]>3||
      !Array.isArray(applied)||applied.length!==2||applied.some(n=>!Number.isSafeInteger(n)||n<0||n>MAX_INPUT))throw Error('原生确认输入无效');
   if(surrender&&(!Array.isArray(surrender)||surrender.length!==2||![0,1].includes(surrender[0])||typeof surrender[1]!=='boolean'))throw Error('观战结束操作无效');
   if(charges!==undefined&&(!Array.isArray(charges)||charges.length!==2||charges.some(sample=>!validChargeSample(sample))))throw Error('观战蓄力输入无效');
  }
  pause.advance(row.inputs,engine._th03_classic_scene(),engine._th03_classic_surrender_allowed());
  if(input!==null){
   if(surrender)engine._th03_classic_surrender(...surrender);
   applyMatchControls(engine,options,applied);
   engine._th03_classic_charge_enable(charges?1:0);
   if(charges)charges.forEach((sample,seat)=>engine._th03_classic_charge_set(seat,1,...sample));
   const result=engine._th03_classic_step_pair(...input);if(result!==0)throw Error('观战原生对局失败：'+result);
  }
  frame++;return row.native!==null;
 }};
}

// Re-simulate only the immutable input prefix emitted by the players.
export function createConfirmedDriver(engine,options={}){
 const input=createMatchInput(engine,options);let frame=0,focus=[false,false];
 return {pause:input.pause,get frame(){return frame;},get focus(){return focus;},step(pair,charges){
  if(!Array.isArray(pair)||pair.length!==2||pair.some(v=>!Number.isSafeInteger(v)||v<0||v>MAX_INPUT))throw Error('确认输入无效');
  if(charges!==undefined&&(!Array.isArray(charges)||charges.length!==2||charges.some(sample=>!validChargeSample(sample))))throw Error('确认蓄力数据无效');
  const prepared=input.prepare(pair,frame);
  focus=prepared.focus;
  if(!prepared.native){frame++;return false;}
  if(engine._th03_classic_charge_enable){engine._th03_classic_charge_enable(charges?1:0);if(charges)charges.forEach((sample,p)=>engine._th03_classic_charge_set(p,1,...sample));}
  const result=engine._th03_classic_step_pair(...prepared.native);if(result!==0)throw Error('原生对局重放失败：'+result);frame++;return true;
 }};
}
