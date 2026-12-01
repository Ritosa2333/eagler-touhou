export function wavDurationFrames(bytes){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),text=(offset,n)=>String.fromCharCode(...bytes.subarray(offset,offset+n));
  if(bytes.length<12||text(0,4)!=='RIFF'||text(8,4)!=='WAVE')throw Error('音效 WAV 头无效');
  let rate=0,size=0;
  for(let offset=12;offset+8<=bytes.length;){const length=view.getUint32(offset+4,true),end=offset+8+length;if(end>bytes.length)throw Error('音效 WAV 区块越界');
    if(text(offset,4)==='fmt '&&length>=16)rate=view.getUint32(offset+16,true);
    if(text(offset,4)==='data')size+=length;offset=end+(length&1);
  }
  if(!rate||!size)throw Error('音效 WAV 缺少速率或采样数据');return Math.ceil(size*60/rate);
}
