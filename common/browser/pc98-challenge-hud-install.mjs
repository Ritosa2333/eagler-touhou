// Install a game-native signed-number routine in the private cooperative MAIN.
// The twelve leading bytes are three signed 32-bit counters in the guest CS.
const fromHex=value=>Uint8Array.from(value.match(/../g),b=>parseInt(b,16));
function check(bytes,at,expected){return at>=0&&at+expected.length<=bytes.length&&expected.every((value,i)=>bytes[at+i]===value);}
function insertImage(source,at,gap,code){
  const v=new DataView(source.buffer,source.byteOffset,source.byteLength),hs=v.getUint16(8,true)*16,table=v.getUint16(24,true),count=v.getUint16(6,true);
  if(at%16||gap%16||code.length>gap||at>source.length-hs)throw Error('挑战模式程序扩展无效');
  const image=source.slice(hs),iv=new DataView(image.buffer),rel=[];
  for(let i=0;i<count;i++){
    const pos=table+i*4,loc=v.getUint16(pos,true)+v.getUint16(pos+2,true)*16;
    if(loc+2>image.length)throw Error('挑战模式程序重定位无效');
    const segment=iv.getUint16(loc,true);if(segment*16>=at)iv.setUint16(loc,segment+gap/16,true);
    rel.push(loc>=at?loc+gap:loc);
  }
  const expanded=new Uint8Array(image.length+gap);expanded.set(image.subarray(0,at));expanded.set(code,at);expanded.set(image.subarray(at),at+gap);
  const header=source.slice(0,hs),hv=new DataView(header.buffer);
  for(const field of [14,22]){const segment=hv.getUint16(field,true);if(segment*16>=at)hv.setUint16(field,segment+gap/16,true);}
  rel.forEach((loc,i)=>{hv.setUint16(table+i*4,loc%16,true);hv.setUint16(table+i*4+2,Math.floor(loc/16),true);});
  const result=new Uint8Array(hs+expanded.length);hv.setUint16(2,result.length%512,true);hv.setUint16(4,Math.ceil(result.length/512),true);result.set(header);result.set(expanded,hs);return result;
}
export function installChallengeHud(source,prepare,patch,insertAfter){
  if(!(source instanceof Uint8Array)||source.length<32)throw Error('挑战模式程序无效');
  const hs=new DataView(source.buffer,source.byteOffset,source.byteLength).getUint16(8,true)*16;
  const {result,cs,offset,call,gap}=prepare({source,hs,fromHex,check,insertImage},patch,insertAfter);
  const header=new DataView(result.buffer).getUint16(8,true)*16,base=header+cs*16,view=new DataView(result.buffer);
  result[base+call]=0xe8;view.setUint16(base+call+1,(offset+12-call-3)&65535,true);
  return {bytes:result,countsOffset:offset,addedParagraphs:gap/16};
}
