// Each disk adapter owns the file names and archive directory format.
function unpack(data,compressed,limit){
  if(!compressed && data.length<limit)throw Error('PC-98 音乐数据不完整');
  if(!compressed)return data.slice(0,limit);
  const decoded=[];let previous=-1;
  for(let i=0;i<data.length&&decoded.length<limit;i++){
    const value=data[i];decoded.push(value);
    if(value===previous&&i+1<data.length){const count=data[++i];for(let n=0;n<count;n++)decoded.push(value);}
    previous=value;
  }
  if(decoded.length<limit)throw Error('PC-98 音乐数据不完整');
  return Uint8Array.from(decoded.slice(0,limit));
}
function nameOf(bytes){return String.fromCharCode(...bytes).split('\0')[0].toLowerCase();}
const rawName=hex=>String.fromCharCode(...hex.match(/../g).map(byte=>parseInt(byte,16)));
const archiveTools=Object.freeze({rawName, nameOf, unpack});

export function pmdHeaderHash(bytes){let hash=0x811c9dc5;for(const value of bytes.subarray(0,25))hash=Math.imul(hash^value,0x01000193)>>>0;return hash;}
export function extractOriginalPmd(source,fat){
  const tracks=new Map();
  for(const [name,bytes] of source.entries(fat, archiveTools)){
    if(!name.endsWith('.efc'))tracks.set(pmdHeaderHash(bytes),{name,bytes});
  }
  return tracks;
}
export function extractOriginalEffectBank(source,fat){
  for(const [name,bytes] of source.entries(fat, archiveTools)){
    if(name.endsWith('.efc'))return {name,bytes};
  }
  throw Error('游戏磁盘缺少原始音效数据');
}
