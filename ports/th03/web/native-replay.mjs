import {MAX_INPUT} from './touch-input.js';
import {validChargeSample} from './native-charge-sample.mjs';
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const hex=bytes=>Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('');
const magic=encoder.encode('TH03R002'),maxBody=24*1024*1024;
export async function encodeReplay(rows,focus,native,extra={}){
 const payload={...extra,schema:'eagler-th03-native/1',focus,rows,native:Array.from(native)};
 const body=encoder.encode(JSON.stringify(payload));if(body.length>maxBody)throw Error('录像大小无效');
 const sha=new Uint8Array(await crypto.subtle.digest('SHA-256',body));
 const compressed=new Uint8Array(await new Response(new Blob([body]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
 const bytes=new Uint8Array(magic.length+sha.length+compressed.length);
 bytes.set(magic);bytes.set(sha,magic.length);bytes.set(compressed,magic.length+sha.length);return bytes;
}
export async function decodeReplay(bytes,mode){
 if(!(bytes instanceof Uint8Array)||bytes.length>32*1024*1024||!bytes.length)throw Error('录像大小无效');
 let body;
 if(magic.every((n,i)=>bytes[i]===n)){
  if(bytes.length<58)throw Error('录像格式无效');
  const reader=new Blob([bytes.subarray(40)]).stream().pipeThrough(new DecompressionStream('gzip')).getReader(),parts=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>maxBody){await reader.cancel();throw Error('录像大小无效');}parts.push(value);}}
  catch(error){if(size>maxBody)throw error;throw Error('录像校验失败');}
  finally{reader.releaseLock();}
  body=new Uint8Array(size);let offset=0;for(const part of parts){body.set(part,offset);offset+=part.length;}
  const sha=new Uint8Array(await crypto.subtle.digest('SHA-256',body));if(!sha.every((n,i)=>n===bytes[8+i]))throw Error('录像校验失败');
 }else{
 let envelope;try{envelope=JSON.parse(decoder.decode(bytes));}catch{throw Error('录像格式无效');}
 if(!envelope||!/^[0-9a-f]{64}$/.test(envelope.sha)||!Array.isArray(envelope.body)||envelope.body.length>maxBody||envelope.body.some(n=>!Number.isInteger(n)||n<0||n>255))throw Error('录像格式无效');
 body=Uint8Array.from(envelope.body);const sha=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',body)));if(sha!==envelope.sha)throw Error('录像校验失败');
 }
 let replay;try{replay=JSON.parse(decoder.decode(body));}catch{throw Error('录像格式无效');}
 const solo=replay?.mode==='solo';
 const validRow=row=>Array.isArray(row)&&(solo?row.length===5&&row.every(Number.isSafeInteger)&&row[0]>=0&&row[0]<=63&&row[1]>=0&&row[1]<=0xffff&&row[2]>=0&&row[2]<=1&&row[3]>=0&&row[3]<=MAX_INPUT&&(row[4]===0||row[4]===1):(row.length===2||row.length===4)&&row.slice(0,2).every(n=>Number.isSafeInteger(n)&&n>=0&&n<=MAX_INPUT)&&(row.length===2||row.slice(2).every(validChargeSample)));
 const files=replay?.files;
 if(replay?.seed!==undefined&&(!Number.isInteger(replay.seed)||replay.seed<0||replay.seed>0xffffffff)||replay?.difficulty!==undefined&&(!Number.isInteger(replay.difficulty)||replay.difficulty<0||replay.difficulty>3)||replay?.schema!=='eagler-th03-native/1'||replay.mode!==undefined&&!solo||typeof replay.focus!=='boolean'||!Array.isArray(replay.rows)||!replay.rows.length||replay.rows.length>216000||replay.rows.some(row=>!validRow(row))||solo&&(!files||typeof files!=='object'||Array.isArray(files)||Object.keys(files).some(k=>!['YUME.CFG','YUME.NEM','PODD.CFG'].includes(k))||Object.values(files).some(a=>!Array.isArray(a)||a.length>1048576||a.some(n=>!Number.isInteger(n)||n<0||n>255)))||!Array.isArray(replay.native)||!replay.native.length||replay.native.length>16*1024*1024||replay.native.some(n=>!Number.isInteger(n)||n<0||n>255))throw Error('录像数据无效');
 if(mode==='solo'&&!solo)throw Error('录像不属于单人模式');
 if(mode==='room'&&solo)throw Error('录像不属于多人模式');
 return replay;
}
