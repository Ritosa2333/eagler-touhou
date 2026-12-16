// TH03's read-only selection snapshot: two cursor nibbles, two lock bits,
// two palette bits the stage-intro bit and two Random flags. Not part of the seekable stream.
const marker=[0x54,0x33,0x53,0x4c,1];
export const PC98_SELECTION_INTRO=0x1000;
export function validPc98Selection(state){
  return Number.isInteger(state)&&state>=0&&state<=0x7fff&&(state&15)<9&&((state>>4)&15)<9&&
    (!(state&PC98_SELECTION_INTRO)||(state&0x300)===0x300);
}
export function pc98SelectionPacket(state){
  return Uint8Array.of(0xe8,...marker,state&255,state>>8);
}
export function readPc98Selection(payload){
  if(payload.length!==7||!marker.every((value,i)=>payload[i]===value))return null;
  const state=payload[5]|(payload[6]<<8);
  return validPc98Selection(state)?state:null;
}
