import {normalizeInput,packInput,unpackInput} from './multiplayer-input.mjs';
const magic=new TextEncoder().encode('THKKDMP1');
export const MULTIPLAYER_REPLAY_VERSION='0.13';
export const MAX_REPLAY_FRAMES=60*60*60*6;
const sha256K=new Uint32Array([
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2,
]);
const sha256Init=new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
function sha256FallbackBytes(bytes){
  const total=Math.ceil((bytes.length+9)/64)*64,padded=new Uint8Array(total);padded.set(bytes);padded[bytes.length]=0x80;
  const dv=new DataView(padded.buffer),bits=bytes.length*8;dv.setUint32(total-8,Math.floor(bits/0x100000000),false);dv.setUint32(total-4,bits>>>0,false);
  const h=new Uint32Array(sha256Init),w=new Uint32Array(64),ror=(x,n)=>(x>>>n)|(x<<(32-n));
  for(let off=0;off<total;off+=64){
    for(let i=0;i<16;i++)w[i]=dv.getUint32(off+i*4,false);
    for(let i=16;i<64;i++){const x=w[i-15],y=w[i-2];w[i]=(w[i-16]+(ror(x,7)^ror(x,18)^(x>>>3))+w[i-7]+(ror(y,17)^ror(y,19)^(y>>>10)))>>>0;}
    let a=h[0],b=h[1],c=h[2],d=h[3],e=h[4],f=h[5],g=h[6],hh=h[7];
    for(let i=0;i<64;i++){const t1=(hh+(ror(e,6)^ror(e,11)^ror(e,25))+((e&f)^(~e&g))+sha256K[i]+w[i])>>>0,t2=((ror(a,2)^ror(a,13)^ror(a,22))+((a&b)^(a&c)^(b&c)))>>>0;hh=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;}
    h[0]=(h[0]+a)>>>0;h[1]=(h[1]+b)>>>0;h[2]=(h[2]+c)>>>0;h[3]=(h[3]+d)>>>0;h[4]=(h[4]+e)>>>0;h[5]=(h[5]+f)>>>0;h[6]=(h[6]+g)>>>0;h[7]=(h[7]+hh)>>>0;
  }
  const out=new Uint8Array(32),ov=new DataView(out.buffer);for(let i=0;i<8;i++)ov.setUint32(i*4,h[i],false);return out;
}
export const sha256Bytes=async bytes=>{
  const input=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
  if(typeof globalThis.crypto?.subtle?.digest==='function'){
    try{return new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',input));}catch{}
  }
  return sha256FallbackBytes(input);
};
export const hexBytes=bytes=>[...bytes].map(v=>v.toString(16).padStart(2,'0')).join('');
const digest=sha256Bytes,hex=hexBytes;
const uint=(n,max)=>Number.isInteger(n)&&n>=0&&n<=max;
export function validateReplayHeader(header){
  const s=header?.session,i=header?.initial;
  if(header?.schema!=='thkkd/multiplayer-replay/1')throw Error('多人录像格式不兼容');
  if(header.version!==MULTIPLAYER_REPLAY_VERSION)throw Error('多人录像联机版本不匹配');
  if(!s||![2,3].includes(s.count)||!uint(s.host,s.count-1)||!uint(s.difficulty,4)||!uint(s.seed,0xffffffff)||typeof s.challenge!=='boolean'||!Array.isArray(s.selections)||s.selections.length!==s.count||s.selections.some(v=>!uint(v,8)))throw Error('多人录像席位参数无效');
  if(!i||!Array.isArray(i.players)||i.players.length!==s.count||i.players.some(p=>!uint(p.lives,8)||!uint(p.bombs,8)||!uint(p.power,400))||!uint(i.oxygen,0xffffffff)||!uint(i.hydrogen,0xffffffff)||!uint(i.random,0xffffffff)||!/^[a-f0-9]{64}$/.test(i.digest||''))throw Error('多人录像初始状态无效');
  if(header.inputEncoding!==undefined&&header.inputEncoding!=='frame-v1')throw Error('多人录像输入编码无效');
  if(!['complete','stopped','disconnected'].includes(header.ending))throw Error('多人录像结束状态无效');
  if(header.result!==undefined&&!['ending','extra-clear','gameover'].includes(header.result))throw Error('多人录像结局状态无效');return header;
}
// 列表只需要同步读取头部；完整校验和播放仍走 decodeMultiplayerReplay。
export function inspectMultiplayerReplayHeader(bytes,size=bytes.length){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);if(bytes.length<16||magic.some((v,i)=>v!==bytes[i]))throw Error('多人录像文件头无效');
  const headerSize=view.getUint32(8,true),count=view.getUint32(12,true);
  if(headerSize>65536||16+headerSize>bytes.length||count>MAX_REPLAY_FRAMES)throw Error('多人录像长度无效');
  const header=validateReplayHeader(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(16,16+headerSize))));
  const seats=header.session.count,extended=header.inputEncoding==='frame-v1',stride=extended?12:2;
  if(size!==16+headerSize+count*seats*stride+32)throw Error('多人录像输入长度不符');
  return {header,count,length:size};
}
export function inspectMultiplayerReplay(source){
  const bytes=new Uint8Array(source);if(bytes.length<48||bytes.length>MAX_REPLAY_FRAMES*36+65584)throw Error('多人录像文件头无效');
  return inspectMultiplayerReplayHeader(bytes,bytes.length);
}
export async function encodeMultiplayerReplay(header,inputs){
  validateReplayHeader(header);const count=inputs.length,seats=header.session.count;
  if(!uint(count,MAX_REPLAY_FRAMES)||inputs.some(row=>!Array.isArray(row)||row.length!==seats))throw Error('多人录像输入无效');
  inputs=inputs.map(row=>row.map(normalizeInput));const extended=inputs.some(row=>row.some(value=>typeof value!=='number')),stride=extended?12:2;header={...header};if(extended)header.inputEncoding='frame-v1';else delete header.inputEncoding;
  const metadata=new TextEncoder().encode(JSON.stringify(header));if(metadata.length>65536)throw Error('多人录像头过长');
  const bytes=new Uint8Array(16+metadata.length+count*seats*stride+32),view=new DataView(bytes.buffer);bytes.set(magic);view.setUint32(8,metadata.length,true);view.setUint32(12,count,true);bytes.set(metadata,16);
  let offset=16+metadata.length;for(const row of inputs)for(const value of row){if(extended)for(const word of packInput(value)){view.setUint32(offset,word,true);offset+=4;}else{view.setUint16(offset,value,true);offset+=2;}}bytes.set(await digest(bytes.subarray(0,offset)),offset);return bytes;
}
export async function decodeMultiplayerReplay(source){
  const bytes=new Uint8Array(source);if(bytes.length<48||bytes.length>MAX_REPLAY_FRAMES*36+65584||magic.some((v,i)=>v!==bytes[i]))throw Error('多人录像文件头无效');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),headerSize=view.getUint32(8,true),count=view.getUint32(12,true);
  if(headerSize>65536||16+headerSize>bytes.length-32||count>MAX_REPLAY_FRAMES)throw Error('多人录像长度无效');
  const header=validateReplayHeader(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(16,16+headerSize)))),seats=header.session.count,extended=header.inputEncoding==='frame-v1',stride=extended?12:2;
  if(bytes.length!==16+headerSize+count*seats*stride+32)throw Error('多人录像输入长度不符');
  const expected=await digest(bytes.subarray(0,-32));if(expected.some((v,i)=>v!==bytes[bytes.length-32+i]))throw Error('多人录像校验失败');
  const inputs=[];let offset=16+headerSize;for(let f=0;f<count;f++){const row=[];for(let i=0;i<seats;i++){if(extended){const words=[0,1,2].map(i=>view.getUint32(offset+i*4,true));row.push(unpackInput(words));offset+=12;}else{const held=view.getUint16(offset,true);if(held>1023)throw Error('多人录像包含无效按键');row.push(held);offset+=2;}}inputs.push(row);}
  return {header,inputs,count,sha256:hex(await digest(bytes))};
}
export class MultiplayerRecording {
  constructor(simulation){
    if(simulation.frame!==0||simulation.confirmedThrough!==-1)throw Error('多人录像必须从第零帧开始');
    const c=simulation.core;
    this.simulation=simulation;this.inputs=simulation.confirmedInputs;
    this.header={schema:'thkkd/multiplayer-replay/1',version:MULTIPLAYER_REPLAY_VERSION,session:structuredClone(simulation.options),ending:'stopped',
      initial:{players:Array.from({length:simulation.options.count},(_,i)=>({lives:c._thkkd_mp_word(i,0x14),bombs:c._thkkd_mp_word(i,0x18),power:c._thkkd_mp_word(i,8)})),oxygen:c._thkkd_mp_info(0,4),hydrogen:c._thkkd_mp_info(0,5),random:c._thkkd_word(0xa74c08)}};
    this.ready=simulation.digest().then(value=>{this.header.initial.digest=value;});
  }
  async encode(ending='stopped',result=null){const inputs=this.inputs.map(row=>[...row]);await this.ready;const header={...this.header,ending};if(result)header.result=result;else delete header.result;return encodeMultiplayerReplay(header,inputs);}
}
export class MultiplayerPlayback {
  constructor(simulation){this.simulation=simulation;this.paused=true;this.serial=0;this.position=0;this.seeking=false;}
  async open(bytes){++this.serial;this.seeking=false;this.record=await decodeMultiplayerReplay(bytes);await this.reset();this.paused=true;return this.state();}
  async reset(){this.simulation.platform.stopAllMusic();this.simulation.start(this.record.header.session,{readOnly:true});this.position=0;if(await this.simulation.digest()!==this.record.header.initial.digest)throw Error('多人录像初始状态与记录不同');}
  step(){if(this.seeking||this.position>=this.record.count)return false;this.simulation.step(this.record.inputs[this.position++]);return true;}
  state(){return {frame:this.position,total:this.record?.count??0,ended:!!this.record&&this.position===this.record.count,paused:this.paused,seeking:this.seeking};}
  async seek(frame){
    if(!uint(frame,this.record.count))throw Error('多人录像定位位置无效');const serial=++this.serial;this.seeking=true;const p=this.simulation.platform;p.setSeeking(true);
    try{if(frame<this.position)await this.reset();while(this.position<frame){if(serial!==this.serial)return;const end=Math.min(frame,this.position+240);while(this.position<end)this.simulation.step(this.record.inputs[this.position++]);await new Promise(resolve=>setTimeout(resolve,0));}}
    finally{if(serial===this.serial){this.seeking=false;p.setSeeking(false);}}return this.state();
  }
}
