import {validTouchMotion} from '../../th128/site/runtime/touch-replay.mjs';

// Exact 44-bit integer: ten key bits, two mode bits, two 16-bit coordinates.
// Equality, prediction and rollback must compare movement even when no keys change.
const word=65536, axis=4096;
export function packInput(held,motion){
  if(!Number.isSafeInteger(held)||held<0||held>763||(held&~763))throw Error('Invalid sampled co-op keys');
  if(motion===undefined)return held;
  const {mode,x,y}=motion??{};
  // Co-op never accepts unbounded teleport commands from a remote seat.
  if((mode!==1&&mode!==3)||!validTouchMotion(mode,x,y))throw Error('Invalid co-op movement');
  return held+mode*1024+axis*((x&65535)+word*(y&65535));
}
export function motionOf(value){
  if(value<1024)return undefined;
  const mode=(value>>10)&3,x=(Math.floor(value/axis)<<16)>>16,y=Math.floor(value/(word*axis));
  return Object.freeze({mode,x,y:mode===3?(y<<16)>>16:y});
}
export function frameInput(value,previous,player){
  const held=value&1023,prev=previous&1023,motion=motionOf(value);
  return Object.freeze({player,held,pressed:held&~prev,released:prev&~held,predicted:false,...(motion?{motion}:{})});
}

// 216000 frames x 3 seats x 8 ASCII bytes fits the existing 8 MiB replay limit.
// Leave keyboard-only recordings byte-for-byte in the original array format.
export function encodeMotionTrack(values){
  const parts=[];
  for(let offset=0;offset<values.length;offset+=4096){
    const count=Math.min(4096,values.length-offset),bytes=new Uint8Array(count*6),view=new DataView(bytes.buffer);
    for(let i=0;i<count;i++){
      const value=values[offset+i];
      view.setUint32(i*6,value,true);view.setUint16(i*6+4,Math.floor(value/2**32),true);
    }
    parts.push(btoa(String.fromCharCode(...bytes)));
  }
  return parts.join('');
}
export function decodeMotionTrack(text,limit){
  if(typeof text!=='string'||text.length%8||text.length>limit*8||/[^A-Za-z0-9+/]/.test(text))throw Error('Invalid motion track');
  const bytes=Uint8Array.from(atob(text),c=>c.charCodeAt(0)),view=new DataView(bytes.buffer);
  return Float64Array.from({length:bytes.length/6},(_,i)=>view.getUint32(i*6,true)+view.getUint16(i*6+4,true)*2**32);
}
