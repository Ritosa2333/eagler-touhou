const decoder=new TextDecoder('gbk');
const magic=new TextEncoder().encode('THKKDR1\0');
const hex=bytes=>[...bytes].map(n=>n.toString(16).padStart(2,'0')).join('');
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
function sha256Fallback(bytes){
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
  return Array.from(h,v=>v.toString(16).padStart(8,'0')).join('');
}
const digest=async bytes=>{
  const input=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
  if(typeof globalThis.crypto?.subtle?.digest==='function'){
    try{return hex(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',input)));}catch{}
  }
  return sha256Fallback(input);
};
export function nativeReplay(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length<63||bytes.length>1048576+62)throw Error('海惠堂录像大小无效');
  const count=bytes.length-62,v=new DataView(bytes.buffer,bytes.byteOffset+count,62),metadata=Array.from({length:7},(_,i)=>v.getUint32(i*4,true));
  if(metadata[5]!==count)throw Error('录像输入长度不一致');
  if(metadata[0]>5||metadata[1]>2||metadata[2]>2||metadata[3]>7||metadata[6]>2)throw Error('录像的难度、机体或关卡元数据无效');
  const checksum=v.getUint32(54,true)%119+((v.getUint32(28,true)+v.getUint32(32,true))>>>0)%119;
  if(checksum!==v.getUint32(58,true))throw Error('录像校验失败');
  const characterLabel=decoder.decode(bytes.subarray(count+36,count+44)).replace(/\0.*$/,'').trim();
  const labels=['ReimuA','ReimuB','ReimuC','MarisaA','MarisaB','MarisaC','SanaeA','SanaeB','SanaeC'],index=labels.indexOf(characterLabel);
  return {native:bytes,metadata,count,motion:new Map(),description:{name:decoder.decode(bytes.subarray(count+28,count+36)).replace(/\0.*$/,'').trim(),character:index<0?metadata[6]:Math.floor(index/3),shot:index<0?metadata[2]:index%3,difficulty:metadata[0],mode:'native',stages:[{id:0,label:metadata[3]===7?'Omniverse':metadata[3]===6?'EX':'原作完整流程',score:null,frames:count}],lastStage:metadata[3]}};
}
export async function decodeReplay(bytes){
  if(!magic.every((value,i)=>bytes[i]===value))return nativeReplay(bytes);
  if(bytes.length<12)throw Error('扩展录像头部不完整');
  const length=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(8,true);
  if(length>48*1024*1024||length+12>=bytes.length)throw Error('扩展录像头部无效');
  const header=JSON.parse(new TextDecoder().decode(bytes.subarray(12,12+length))),native=bytes.subarray(12+length),result=nativeReplay(native);
  if(header.schema!=='thkkd/extended-replay/1'||header.nativeSha256!==await digest(native)||!Array.isArray(header.motion))throw Error('扩展录像身份无效');
  let previous=-1;
  for(const row of header.motion){if(!Array.isArray(row)||row.length!==3||!Number.isSafeInteger(row[0])||row[0]<=previous||row[0]>=result.count||!Number.isFinite(row[1])||!Number.isFinite(row[2])||row[1]<8||row[1]>376||row[2]<16||row[2]>432)throw Error('扩展录像移动记录无效');previous=row[0];result.motion.set(row[0],{x:row[1],y:row[2]});}
  result.description.mode='extended';if(header.processingDrop===100)result.description.slowdown=100;return result;
}
export async function encodeExtended(native,motion,unlimitedUsed){
  nativeReplay(native);
  const header=new TextEncoder().encode(JSON.stringify({schema:'thkkd/extended-replay/1',nativeSha256:await digest(native),motion:[...motion].sort((a,b)=>a[0]-b[0]).map(([cursor,p])=>[cursor,p.x,p.y]),...(unlimitedUsed?{processingDrop:100}:{})}));
  const result=new Uint8Array(12+header.length+native.length);result.set(magic);new DataView(result.buffer).setUint32(8,header.length,true);result.set(header,12);result.set(native,12+header.length);return result;
}
