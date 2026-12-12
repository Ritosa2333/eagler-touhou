// Filenames are byte strings in the original disk directory.
export const audioSource = {
  driver: 'GENSO/PMD.COM',
  *entries(fat, tools) {
    for(const hex of ['938c95fb8cb6917a2e8bbd', '8cb6917a8bbd45442e444154']) {
      const path='GENSO/'+tools.rawName(hex);
      yield* decode(fat.read(fat.find(path)), tools);
    }
  },
};

function decode(data, {nameOf, unpack}) {
  const view=new DataView(data.buffer,data.byteOffset,data.byteLength),size=view.getUint16(0,true),table=data.slice(16,16+size);
  if(table.length!==size)throw Error('PC-98 音乐目录不完整');
  let key=data[6];
  for(let i=0;i<table.length;i++){table[i]^=key;key=(key-table[i])&255;}
  const entries=new DataView(table.buffer,table.byteOffset,table.byteLength),tracks=[];
  for(let at=0;at+32<=table.length;at+=32){
    const kind=entries.getUint16(at,true);if(!kind)break;
    const name=nameOf(table.subarray(at+3,at+16));if(!/\.(m|m26|m86|efc)$/.test(name))continue;
    const packed=entries.getUint16(at+16,true),size=entries.getUint16(at+18,true),offset=entries.getUint32(at+20,true);
    const bytes=data.subarray(offset,offset+packed).map(value=>value^table[at+2]);
    tracks.push([name,unpack(bytes,kind===0x9595,size)]);
  }
  return tracks;
}
