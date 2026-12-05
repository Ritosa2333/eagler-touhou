import {digest,stable} from './tape.js';
export const NATIVE_LAYOUT='th01-native-state/2';
// These exact ordinary cores were disassembled: no imports, one mutable
// i32 stack pointer, fixed 64-page memory and a fixed 3-entry function table.
// The element segment initializes that table; there are no table write/grow
// instructions. The isolated replica exports the existing global; code/data
// sections and the player's original module remain byte-for-byte unchanged.
export const AUDITED_CORE='a5df82383a05f02f19d33a61b34a2f1510c1665bde26e2660feb0205f93e9fbe';
const AUDITED_CORES=new Set([AUDITED_CORE,'4b0b0e94ddc939c18314dacf1d84478a9f318017083bc844fd44d4e79ba0b23d','02a990eb930e52f340f27309312f954d60fa88b698b92fd742866d26d9194a3d','12e249fdb974da4f12440e0033bc0a88e60fab6d95f626293c2a1db446422c42','68e218573c8be89da609b17af0324566c3ae84ab7341a8ba9913a3f0fe9511af','e483102f58a4f815315ff73c57156906296052d40aecfb7c57c63ed7b2e42703','2af7d6e7a5a5434dc7916a1b746dd6b03846dc5f7f892c18687ab6f507b556fd','6263d75348bee374c67c99a978057b53908a6faf54c9aebf60f77309131c15f6','299c1dae2a8bed55d94e5754f4b2d19a099c962aeee193d098700842f028ed3c','6393f9630220b1ef1b6a5fc3a6c0c1b38edd8b429ca45591148765c07d437746','10ddef930adc2527f34f8584dc7383b825bb916d52782bd66919f7a653a56eee','3dd9b4e8a2bb13d5396c1a44625bce612a26d2ddfe00aa8c927067731e0ff0bf','5b424c9e372635ffe9711900c2610a5fb5fece5a1e91366171db545067d1bd17']);
const HEAP=4194304,MAX_JSON=16384;
const leb=n=>{const bytes=[];do{let b=n&127;n>>>=7;bytes.push(b|(n?128:0));}while(n);return bytes;};
function uint(bytes,cursor){let value=0,shift=0;for(let n=0;n<5;n++){const b=bytes[cursor.at++];if(b===undefined)throw Error('原生模块截断');value|=(b&127)<<shift;if(!(b&128))return value>>>0;shift+=7;}throw Error('原生模块长度无效');}
export async function replicaBinary(bytes){
  if(!AUDITED_CORES.has(await digest(bytes)))throw Error('原生核心尚未通过完整状态布局审计');
  const parts=[bytes.subarray(0,8)],cursor={at:8};let exported=false;
  while(cursor.at<bytes.length){
    const begin=cursor.at,id=bytes[cursor.at++],size=uint(bytes,cursor),start=cursor.at,end=start+size;if(end>bytes.length)throw Error('原生模块区段越界');
    if(id===7){
      const count=uint(bytes,cursor),name=new TextEncoder().encode('__replay_stack'),extra=Uint8Array.from([...leb(name.length),...name,3,0]);
      const payload=Uint8Array.from([...leb(count+1),...bytes.subarray(cursor.at,end),...extra]);
      parts.push(Uint8Array.from([7,...leb(payload.length)]),payload);exported=true;
    }else parts.push(bytes.subarray(begin,end));cursor.at=end;
  }
  if(!exported)throw Error('原生模块缺少导出段');
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}
export function captureNative(simulation,identity){
  const e=simulation.core;if(!(e.__replay_stack instanceof WebAssembly.Global)||e.memory.buffer.byteLength!==HEAP)throw Error('原生状态布局无效');
  return {host:{version:NATIVE_LAYOUT,identity,frame:simulation.frame,previous:simulation.previous.slice(),resultFrames:simulation.resultFrames,pauseWait:simulation.pauseWait,hostSlot:simulation.hostSlot,settings:simulation.settings,
    stack:e.__replay_stack.value,proof:JSON.stringify(simulation.checksum())},heap:new Uint8Array(e.memory.buffer).slice()};
}
export async function encodeNative(state,base){
  const meta=new TextEncoder().encode(JSON.stringify({...state.host,delta:!!base}));if(meta.length>MAX_JSON)throw Error('原生检查点元数据超过容量');
  const prefix=new Uint8Array(12);prefix.set(new TextEncoder().encode('T01STAT1'));new DataView(prefix.buffer).setUint32(8,meta.length,true);
  const heap=state.heap.slice();if(base){if(base.heap.length!==heap.length||base.host.identity!==state.host.identity)throw Error('原生基准不匹配');for(let i=0;i<heap.length;i++)heap[i]^=base.heap[i];}
  return new Uint8Array(await new Response(new Blob([prefix,meta,heap]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
}
export async function decodeNative(bytes,base){
  const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader(),parts=[];let size=0;
  for(;;){const r=await reader.read();if(r.done)break;if((size+=r.value.length)>HEAP+MAX_JSON+12){await reader.cancel();throw Error('原生检查点解压超过容量');}parts.push(r.value);}
  const raw=new Uint8Array(await new Blob(parts).arrayBuffer());
  if(raw.length<12||new TextDecoder().decode(raw.subarray(0,8))!=='T01STAT1')throw Error('原生检查点版本无效');
  const length=new DataView(raw.buffer).getUint32(8,true);if(length>MAX_JSON||raw.length!==12+length+HEAP)throw Error('原生检查点长度无效');
  const host=JSON.parse(new TextDecoder().decode(raw.subarray(12,12+length))),heap=raw.slice(12+length);
  if(host.version!==NATIVE_LAYOUT||typeof host.delta!=='boolean')throw Error('原生检查点状态版本无效');
  if(host.delta){if(!base||base.host.delta||base.host.frame!==0||base.host.identity!==host.identity)throw Error('原生差分缺少匹配的帧零基准');for(let i=0;i<heap.length;i++)heap[i]^=base.heap[i];}
  return {host,heap};
}
export function restoreNative(simulation,state,identity){
  const h=state.host,e=simulation.core;
  if(h.identity!==identity||h.version!==NATIVE_LAYOUT||h.hostSlot!==simulation.hostSlot||stable(h.settings)!==stable(simulation.settings)||
    !Number.isInteger(h.frame)||h.frame<0||h.frame>216000||!Array.isArray(h.previous)||
    (h.frame===0?h.previous.length!==0:h.previous.length!==simulation.settings.players)||h.previous.some(n=>!Number.isSafeInteger(n)||n<0||n>=2**44)||
    !Number.isSafeInteger(h.resultFrames)||h.resultFrames<0||h.resultFrames>216000||
    !Number.isInteger(h.pauseWait)||Math.abs(h.pauseWait)>20||
    !Number.isInteger(h.stack)||h.stack<0||h.stack>HEAP||typeof h.proof!=='string'||state.heap.length!==HEAP)throw Error('原生检查点身份或宿主状态无效');
  new Uint8Array(e.memory.buffer).set(state.heap);e.__replay_stack.value=h.stack;simulation.frame=h.frame;simulation.previous=h.previous.slice();simulation.resultFrames=h.resultFrames;simulation.pauseWait=h.pauseWait;
  if(JSON.stringify(simulation.checksum())!==h.proof)throw Error('原生检查点恢复证明不一致');return {frame:h.frame,proof:h.proof};
}
