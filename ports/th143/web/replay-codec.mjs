// Native TH143 Replay: 00454080, 00454c00, 00455280, 004548b0/004549a0.
// The opaque config/global snapshots are retained verbatim: callers must supply
// actual run state, rather than synthesizing unlocks or scores on import/export.
import {crypt,lzss} from './archive.mjs';
const dv=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
const HEADER=0x24,META=0xa8,STAGE=0x10c,PREFIX=META+STAGE,MAX_BODY=64*1024*1024;
export const REPLAY_END=Object.freeze([65535,65535,65535]);
export function replayEncrypt(data,key,step,block,limit=data.length){
 const out=new Uint8Array(data);let remaining=data.length-((data.length%block<block/4?data.length%block:0)+(data.length&1)),cursor=0;
 while(remaining>0&&limit>0){const size=Math.min(block,remaining);let linear=0;for(const parity of [1,2])for(let pos=size-parity;pos>=0;pos-=2){out[cursor+linear++]=data[cursor+pos]^key;key=(key+step)&255;}cursor+=size;remaining-=size;limit-=size;}return out;
}
// The original decoder's 8192-byte dictionary, head=1, 18-byte match limit,
// MSB-first tokens and zero-offset terminator. Matches may overlap themselves.
export function replayCompress(data){
 const output=[];let current=0,bitsLeft=8;const emit=(value,n)=>{for(let bit=n-1;bit>=0;bit--){current|=((value>>>bit)&1)<<(bitsLeft-1);if(--bitsLeft===0){output.push(current);current=0;bitsLeft=8;}}};
 const hash=new Map();const key=p=>data[p]*65536+data[p+1]*256+data[p+2];
 for(let p=0;p<data.length;){let best=0,at=0;
  if(p+2<data.length){const candidates=hash.get(key(p));if(candidates){for(let k=candidates.length-1;k>=0;k--){const q=candidates[k];if(p-q>=8192)break;if(((q+1)&8191)===0)continue;let n=3;while(n<18&&p+n<data.length&&data[q+n]===data[p+n])n++;if(n>best){best=n;at=(q+1)&8191;if(n===18)break;}}}}
  const length=best>=3?best:1;if(best>=3){emit(0,1);emit(at,13);emit(best-3,4);}else{emit(1,1);emit(data[p],8);}
  for(let i=0;i<length;i++)if(p+i+2<data.length){const h=key(p+i);let a=hash.get(h);if(!a)hash.set(h,a=[]);a.push(p+i);if(a.length>8192)a.splice(0,4096);}p+=length;
 }
 emit(0,14);if(bitsLeft!==8)output.push(current);return Uint8Array.from(output);
}
function bytes(value,size,label){const b=new Uint8Array(value||0);if(b.length!==size)throw Error(`Replay ${label} must have ${size} bytes`);return b;}
function inspectBody(body){
 if(body.length<PREFIX)throw Error('Replay has no complete scene header');const v=dv(body),count=v.getUint32(META+4,true),payload=v.getUint32(META+8,true);
 if(count<1||count>Math.floor((body.length-PREFIX)/6)||payload!==body.length-PREFIX)throw Error('Invalid Replay scene extent');
 const end=PREFIX+count*6,fps=body.slice(end);if(fps.length<Math.ceil((count-1)/30))throw Error('Missing Replay performance samples');
 const records=new Uint16Array(count*3);for(let i=0;i<records.length;i++)records[i]=v.getUint16(PREFIX+i*2,true);
 if(!REPLAY_END.every((x,k)=>records[records.length-3+k]===x))throw Error('Replay has no input terminator');
 for(let i=0;i<records.length-3;i+=3)if(REPLAY_END.every((x,k)=>records[i+k]===x))throw Error('Replay has an early input terminator');
 const day=v.getInt32(0x88,true),scene=v.getInt32(0x8c,true);const days=[6,6,7,7,8,8,8,7,8,10];
 if(day<0||day>=days.length||scene<0||scene>=days[day])throw Error('Replay scene is outside TH143');
 const name=new TextDecoder('ascii').decode(body.subarray(0,16)).split('\0')[0].trimEnd();
 return {metadata:body.slice(0,META),stage:body.slice(META,PREFIX),records,fps,name,day,scene,sceneId:v.getInt32(0x90,true),score:v.getUint32(0x1c,true),slowRate:v.getFloat32(0x7c,true),timestamp:v.getBigInt64(0x14,true),primary:v.getInt32(0x94,true),secondary:v.getInt32(0x98,true),seed:v.getUint16(META+2,true),playerX:v.getInt32(META+0xc,true),playerY:v.getInt32(META+0x10,true)};
}
export function decodeReplayBody(input){return inspectBody(new Uint8Array(input));}
export function decodeReplay(input){
 // Buffer.slice aliases its input. Normalize at the public boundary so the
 // two decrypt passes cannot overwrite bytes they have yet to read.
 const data=new Uint8Array(input);if(data.length<HEADER)throw Error('Truncated Replay header');const h=dv(data);
 if(h.getUint32(0,true)!==0x33343174||h.getUint16(4,true)!==1)throw Error('Not an original TH143 Replay');
 const packed=h.getUint32(0x1c,true),size=h.getUint32(0x20,true),end=h.getUint32(0xc,true);if(size<PREFIX||size>MAX_BODY||packed<1||HEADER+packed>data.length||end!==HEADER+packed)throw Error('Invalid Replay sizes');
 const body=lzss(crypt(crypt(data.subarray(HEADER,end),0x5c,0xe1,0x400,packed),0x7d,0x3a,0x100,packed),size),parsed=inspectBody(body),users=[];
 for(let p=end;p<data.length;){if(p+12>data.length||h.getUint32(p,true)!==0x52455355)throw Error('Invalid Replay USER block');const size=h.getUint32(p+4,true);if(size<12||(size&3)||p+size>data.length)throw Error('Truncated Replay USER block');users.push(data.slice(p,p+size));p+=size;}
 return {...parsed,header:data.slice(0,HEADER),body,users};
}
export function encodeReplay({header,metadata,stage,records,fps,users=[]}){
 const meta=bytes(metadata,META,'metadata').slice(),scene=bytes(stage,STAGE,'stage').slice();
 if(!(records instanceof Uint16Array)||records.length%3||records.length<3)throw Error('Replay inputs must be complete u16 triples');
 const perf=fps instanceof Uint8Array?fps:new Uint8Array(fps||0),body=new Uint8Array(PREFIX+records.length*2+perf.length),v=dv(body);body.set(meta);body.set(scene,META);
 v.setUint32(META+4,records.length/3,true);v.setUint32(META+8,records.length*2+perf.length,true);for(let i=0;i<records.length;i++)v.setUint16(PREFIX+i*2,records[i],true);body.set(perf,PREFIX+records.length*2);inspectBody(body);
 const packed=replayEncrypt(replayEncrypt(replayCompress(body),0x7d,0x3a,0x100),0x5c,0xe1,0x400),h=header?bytes(header,HEADER,'header').slice():new Uint8Array(HEADER),hv=dv(h);
 hv.setUint32(0,0x33343174,true);hv.setUint16(4,1,true);hv.setUint32(0x10,0x100,true);hv.setUint32(0xc,HEADER+packed.length,true);hv.setUint32(0x1c,packed.length,true);hv.setUint32(0x20,body.length,true);
 for(const u of users)if(!(u instanceof Uint8Array)||u.length<12||(u.length&3)||dv(u).getUint32(0,true)!==0x52455355||dv(u).getUint32(4,true)!==u.length)throw Error('Invalid Replay USER block');
 const out=new Uint8Array(HEADER+packed.length+users.reduce((n,u)=>n+u.length,0));out.set(h);out.set(packed,HEADER);let p=HEADER+packed.length;for(const u of users){out.set(u,p);p+=u.length;}return out;
}
export function replayUserBlock(type,text){const data=new TextEncoder().encode(text),out=new Uint8Array((12+data.length+1+3)&~3),v=dv(out);v.setUint32(0,0x52455355,true);v.setUint32(4,out.length,true);out[8]=type;out.set(data,12);return out;}
