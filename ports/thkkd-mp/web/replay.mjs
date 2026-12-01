const decoder=new TextDecoder('gbk');
const extMagic=new TextEncoder().encode('THKKDM1\0');

function parseTrailer(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length<63)throw Error('海惠堂录像大小无效');
  const trailerOffset=bytes.length-62,v=new DataView(bytes.buffer,bytes.byteOffset+trailerOffset,62),metadata=Array.from({length:7},(_,i)=>v.getUint32(i*4,true));
  const count=metadata[5];
  if(count<1||count>1048576||count+62>bytes.length)throw Error('录像输入长度无效');
  if(metadata[0]>5||metadata[1]>2||metadata[2]>2||metadata[3]>7||metadata[6]>2)throw Error('录像的难度、机体或关卡元数据无效');
  const checksum=v.getUint32(54,true)%119+((v.getUint32(28,true)+v.getUint32(32,true))>>>0)%119;
  if(checksum!==v.getUint32(58,true))throw Error('录像校验失败');
  const characterLabel=decoder.decode(bytes.subarray(trailerOffset+36,trailerOffset+44)).replace(/\0.*$/,'').trim();
  const labels=['ReimuA','ReimuB','ReimuC','MarisaA','MarisaB','MarisaC','SanaeA','SanaeB','SanaeC'],index=labels.indexOf(characterLabel);
  return {
    metadata,
    count,
    trailerOffset,
    description:{
      name:decoder.decode(bytes.subarray(trailerOffset+28,trailerOffset+36)).replace(/\0.*$/,'').trim(),
      character:index<0?metadata[6]:Math.floor(index/3),
      shot:index<0?metadata[2]:index%3,
      difficulty:metadata[0],
      mode:'native',
      stages:[{id:0,label:metadata[3]===7?'Omniverse':metadata[3]===6?'EX':'原作完整流程',score:null,frames:count}],
      lastStage:metadata[3],
    },
  };
}

export function nativeReplay(bytes){
  const parsed=parseTrailer(bytes);
  if(parsed.count+62!==bytes.length)throw Error('海惠堂录像大小无效');
  return {native:bytes,metadata:parsed.metadata,count:parsed.count,motion:new Map(),description:parsed.description};
}

export async function decodeReplay(bytes){
  const parsed=parseTrailer(bytes);
  const motion=new Map();
  if(parsed.count+62===bytes.length){
    return {native:bytes,metadata:parsed.metadata,count:parsed.count,motion,description:parsed.description};
  }
  const extOff=parsed.count,extLen=parsed.trailerOffset-extOff;
  if(extLen<20||!extMagic.every((b,i)=>bytes[extOff+i]===b))throw Error('扩展录像格式无效');
  const ev=new DataView(bytes.buffer,bytes.byteOffset+extOff,extLen);
  const version=ev.getUint32(8,true),flags=ev.getUint32(12,true),motionCount=ev.getUint32(16,true);
  if(version!==1||20+motionCount*20!==extLen)throw Error('扩展录像头部无效');
  let previous=-1;
  for(let i=0;i<motionCount;i++){
    const base=20+i*20;
    const cursor=ev.getUint32(base,true),x=ev.getFloat64(base+4,true),y=ev.getFloat64(base+12,true);
    if(cursor<=previous||cursor>=parsed.count||!Number.isFinite(x)||!Number.isFinite(y)||x<8||x>376||y<16||y>432)throw Error('扩展录像移动记录无效');
    previous=cursor;
    motion.set(cursor,{x,y});
  }
  const native=new Uint8Array(parsed.count+62);
  native.set(bytes.subarray(0,parsed.count),0);
  native.set(bytes.subarray(parsed.trailerOffset),parsed.count);
  parsed.description.mode='extended';
  if(flags&1)parsed.description.slowdown=100;
  return {native,metadata:parsed.metadata,count:parsed.count,motion,description:parsed.description};
}

export async function encodeExtended(native,motion,unlimitedUsed){
  nativeReplay(native);
  const count=native.length-62;
  const entries=[...motion].sort((a,b)=>a[0]-b[0]).filter(([cursor,p])=>cursor>=0&&cursor<count&&Number.isFinite(p?.x)&&Number.isFinite(p?.y));
  const result=new Uint8Array(count+20+entries.length*20+62);
  result.set(native.subarray(0,count),0);
  result.set(extMagic,count);
  const dv=new DataView(result.buffer);
  dv.setUint32(count+8,1,true);
  dv.setUint32(count+12,unlimitedUsed?1:0,true);
  dv.setUint32(count+16,entries.length,true);
  for(let i=0;i<entries.length;i++){
    const base=count+20+i*20,[cursor,p]=entries[i];
    dv.setUint32(base,cursor,true);
    dv.setFloat64(base+4,p.x,true);
    dv.setFloat64(base+12,p.y,true);
  }
  result.set(native.subarray(count),count+20+entries.length*20);
  return result;
}
