// Filenames are byte strings in the original disk directory.
export const audioSource = {
  driver: 'HUMAROKU/PMD.COM',
  effectInterval: {id:1, seconds:0.12},
  *entries(fat, tools) {
    for(const hex of ['938c95fb959596822e985e']) {
      const path='HUMAROKU/'+tools.rawName(hex);
      yield* decode(fat.read(fat.find(path)), tools);
    }
  },
};

function decode(data, {nameOf, unpack}) {
  const view=new DataView(data.buffer,data.byteOffset,data.byteLength),tracks=[];
  for(let at=0;at+32<=data.length;at+=32){
    const kind=view.getUint16(at,true);if(!kind)break;
    const name=nameOf(data.subarray(at+3,at+16).map(value=>value===0?0:value^255));
    if(!/\.(m|efc)$/.test(name))continue;
    const packed=view.getUint32(at+16,true),declaredSize=view.getUint32(at+20,true),offset=view.getUint32(at+24,true);
    const bytes=data.subarray(offset,offset+packed).map(value=>value^0x12);
    // The Chinese th02 disk labels the unchanged original effect bank one
    // byte too long. Verify the packed bank before correcting its size.
    let size=declaredSize;
    if(name==='huuma.efc'&&kind===0x9595&&packed===964&&size===1128){
      let hash=2166136261;for(const byte of bytes)hash=Math.imul(hash^(byte^0x12),16777619)>>>0;
      if(hash===0x7c2b4ce1)size=1127;
    }
    tracks.push([name,unpack(bytes,kind===0x9595,size)]);
  }
  return tracks;
}
