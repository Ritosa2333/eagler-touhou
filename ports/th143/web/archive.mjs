// THA1 (TH143) archive reader. Runs in a Worker; no server-side extraction.
import {parseEcl} from './stage-data.mjs';
import {storyDescriptors} from './story-data.mjs';
const PARAMS=[[0x1b,0x73,0x100,0x3800],[0x12,0x43,0x200,0x3e00],[0x35,0x79,0x400,0x3c00],[3,0x91,0x80,0x6400],[0xab,0xdc,0x80,0x7000],[0x51,0x9e,0x100,0x4000],[0xc1,0x15,0x400,0x2c00],[0x99,0x7d,0x80,0x4400]];
const sjis=new TextDecoder('shift-jis');
const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
export function crypt(data,key,step,block,limit){
 const out=data.slice();let tail=(data.length%block<block/4?data.length%block:0)+(data.length&1),remaining=data.length-tail,cursor=0;
 while(remaining>0&&limit>0){const size=Math.min(block,remaining);let linear=0;for(const parity of [1,2])for(let pos=size-parity;pos>=0;pos-=2){out[cursor+pos]=data[cursor+linear++]^key;key=(key+step)&255;}cursor+=size;remaining-=size;limit-=size;}return out;
}
export function lzss(data,capacity){
 const dict=new Uint8Array(8192),out=new Uint8Array(capacity);let bitpos=0,head=1,size=0;
 function bits(n){let v=0;while(n--){if(bitpos>=data.length*8)throw Error('Truncated LZSS stream');v=v*2+((data[bitpos>>3]>>(7-(bitpos&7)))&1);bitpos++;}return v;}
 // THA1 may omit the zero end marker when the declared size is reached.
 while(size<capacity){if(bits(1)){const value=bits(8);out[size++]=value;dict[head]=value;head=(head+1)&8191;}else{const offset=bits(13);if(!offset)break;const length=bits(4)+3;if(size+length>capacity)throw Error('LZSS overflow');for(let i=0;i<length;i++){const value=dict[(offset+i)&8191];out[size++]=value;dict[head]=value;head=(head+1)&8191;}}}
 if(size!==capacity)throw Error(`LZSS size ${size}, expected ${capacity}`);return out;
}
export class ThArchive {
 constructor(bytes){
  this.bytes=bytes;const h=crypt(bytes.subarray(0,16),0x1b,0x37,16,16),v=view(h);
  if(String.fromCharCode(...h.subarray(0,4))!=='THA1')throw Error('Not an original THA1 archive');
  const size=v.getUint32(4,true)-123456789,zsize=v.getUint32(8,true)-987654321,count=v.getUint32(12,true)-135792468;
  if(size<0||size>16e6||zsize<=0||zsize>bytes.length-16||count<1||count>100000)throw Error('Invalid archive header');
  const table=lzss(crypt(bytes.subarray(bytes.length-zsize),0x3e,0x9b,128,zsize),size),t=view(table);this.entries=new Map();this.records=[];let p=0;
  for(let i=0;i<count;i++){const start=p;while(p<table.length&&table[p])p++;if(p===table.length)throw Error('Bad archive directory');const name=new TextDecoder('latin1').decode(table.subarray(start,p));p=(p+4)&~3;const offset=t.getUint32(p,true),length=t.getUint32(p+4,true);p+=12;const entry={name,offset,length};this.records.push(entry);if(!this.entries.has(name))this.entries.set(name,entry);}
  // 00468dc0 searches in directory order and returns the first matching name.
  // Repeated names still delimit preceding records (the original DAT repeats
  // se_cardget.wav); dropping either record corrupts se_pause.wav's extent.
  const ordered=[...this.records].sort((a,b)=>a.offset-b.offset);
  ordered.forEach((e,i)=>{e.end=ordered[i+1]?.offset??bytes.length-zsize;if(e.offset<16||e.end<e.offset||e.length>128e6)throw Error('Bad archive entry');});
 }
 read(name){const e=this.entries.get(name);if(!e)throw Error(`th143.dat: missing ${name}`);const sum=[...name].reduce((n,c)=>n+c.charCodeAt(0),0),data=crypt(this.bytes.subarray(e.offset,e.end),...PARAMS[sum&7]);return data.length===e.length?data:lzss(data,e.length);}
}
export function anmTextures(bytes){
 const v=view(bytes),textures=[];let base=0,entry=0;
 while(base+64<=bytes.length){if(v.getUint32(base,true)!==8)throw Error('Expected ANM v8');const off=v.getUint32(base+28,true),next=v.getUint32(base+36,true);
  if(off){const p=base+off;if(p+16>bytes.length||v.getUint32(p,true)!==0x58544854)throw Error('Invalid THTX');const format=v.getUint16(p+6,true),width=v.getUint16(p+8,true),height=v.getUint16(p+10,true),length=v.getUint32(p+12,true),n=width*height,raw=bytes.subarray(p+16,p+16+length),rgba=new Uint8Array(n*4);const stride=({1:4,3:2,5:2,7:1})[format];if(!stride||raw.length<n*stride)throw Error(`Invalid THTX format ${format}`);
   for(let i=0;i<n;i++){const j=i*4,k=i*stride;let r,g,b,a=255;if(format===1){b=raw[k];g=raw[k+1];r=raw[k+2];a=raw[k+3];}else if(format===5){r=(raw[k+1]&15)*17;g=(raw[k]>>4)*17;b=(raw[k]&15)*17;a=(raw[k+1]>>4)*17;}else if(format===3){const t=raw[k]|raw[k+1]<<8,R=t>>11,G=t>>5&63,B=t&31;r=R<<3|R>>2;g=G<<2|G>>4;b=B<<3|B>>2;}else r=g=b=raw[k];rgba[j]=r;rgba[j+1]=g;rgba[j+2]=b;rgba[j+3]=a;}
   textures.push({entry,width,height,rgba});
  }entry++;if(!next)break;if(next<64||base+next>=bytes.length)throw Error('Invalid ANM next offset');base+=next;
 }return textures;
}
export function musicMetadata(archive){
 const lines=sjis.decode(archive.read('musiccmt.txt')).split(/\r?\n/),fmt=archive.read('thbgm.fmt'),v=view(fmt),tracks=new Map();
 for(let p=0;p+52<=fmt.length;p+=52){const name=sjis.decode(fmt.subarray(p,p+16)).split('\0')[0];if(!name)break;const start=v.getUint32(p+16,true),length=v.getUint32(p+20,true),loop=v.getUint32(p+24,true),end=v.getUint32(p+28,true),channels=v.getUint16(p+34,true),sampleRate=v.getUint32(p+36,true),align=v.getUint16(p+44,true);if(v.getUint16(p+32,true)!==1||v.getUint16(p+46,true)!==16||align!==channels*2||loop>=end||end>length)throw Error('Unsupported original PCM format');tracks.set(name.replace(/\.wav$/,''),{start,length,loopStart:loop/align,loopEnd:end/align,channels,sampleRate,align});}
 const music=[];for(let i=0;i<lines.length;i++)if(lines[i].startsWith('@')){const file=lines[i].slice(1).split('/').pop(),index=music.length;music.push({file,title:lines[i+1],comments:lines.slice(i+2,i+10),titleKey:80000+index,lockedKey:81000+index,commentKeys:Array.from({length:8},(_,k)=>82000+index*8+k),audio:tracks.get(file)});i+=9;}
 if(music.some(m=>!m.audio))throw Error('Missing music format');return music;
}
// 0045f010 parses @day,value followed by two Shift-JIS lines. Keep byte
// lengths from the DAT instead of inferring them from Unicode glyph widths.
export function declarationMetadata(archive){
 const bytes=archive.read('titlemsg.txt'),lines=[];let start=0;
 for(let p=0;p<=bytes.length;p++)if(p===bytes.length||bytes[p]===10||bytes[p]===13){if(p>start)lines.push(bytes.subarray(start,p));start=p+1;}
 const declarations=[];for(let i=0;i<lines.length;i++)if(lines[i][0]===64){
  const header=sjis.decode(lines[i]).slice(1).split(',').map(Number),raw=lines.slice(i+1,i+3);if(raw.length!==2)throw Error('Truncated titlemsg.txt declaration');
  const text=raw.map(b=>sjis.decode(b)),byteLengths=raw.map(b=>b.length),lineCount=raw[1][0]===92?1:2;
  declarations.push({day:header[0]-1,width:Math.max(...byteLengths)*16-56,lineCount,text,byteLengths});i+=2;
 }return declarations;
}
export function textDescriptors(archive,constants){
 const result=[];const add=(key,text,center=false,small=false)=>result.push({key,text,center,small,width:1024,height:64});
 result.push(...storyDescriptors(archive));
 for(const name of archive.entries.keys())if(/^ec_\d{4}\.ecl$/.test(name)){const day=Number(name.slice(3,5))-1,scene=Number(name.slice(5,7))-1,names=new Map(parseEcl(archive.read(name)).flatMap(s=>s.code).filter(i=>i.op===522).map(i=>[i.args[3],i.stringByteLengths[3]]));let k=0;for(const [text,byteLength] of names)result.push({key:92000+(day*10+scene)*4+k++,text,byteLength,spell:true,width:640,height:40});}
 const declarations=declarationMetadata(archive);for(const d of declarations)for(let line=0;line<d.lineCount;line++)result.push({key:93000+d.day*2+line,text:d.text[line],byteLength:d.byteLengths[line],declaration:true,width:1024,height:38});
 // EXE 004c7e54 uses sprintf("No.%2d ..."): decimal width two, space padded.
 const music=musicMetadata(archive);music.forEach((m,i)=>{add(m.titleKey,m.title);add(m.lockedKey,constants.locked.replace(/%(\d*)d/,(_,width)=>String(i+1).padStart(Number(width)||0,' ')));m.comments.forEach((s,k)=>add(m.commentKeys[k],s));});constants.warnings.forEach((s,k)=>add(83000+k,s));
 // EXE 004c7d08 is twelve full-width question marks (24 Shift-JIS bytes).
 result.push({key:84990,text:constants.hidden,byteLength:24,nickname:true,center:true,width:1024,height:64});
 // Preserve the original bytes for 00482e40's font4 centering formula.
 const trophy=archive.read('trophy.txt'),lines=[];let lineStart=0;
 for(let p=0;p<=trophy.length;p++)if(p===trophy.length||trophy[p]===10){let end=p;if(trophy[end-1]===13)end--;const raw=trophy.subarray(lineStart,end);if(raw.length&&raw[0]!==35)lines.push({text:sjis.decode(raw),byteLength:raw.length});lineStart=p+1;}
 for(let i=0;i<lines.length;i++){if(lines[i].text.startsWith('@')){const id=Number(lines[i].text.slice(1));for(let k=0;k<7;k++)result.push({key:84000+id*7+k,...lines[i+1+k],nickname:true,center:true,width:1024,height:64});result.push({key:94000+id,text:lines[i+1].text,achievement:true,width:512,height:54});i+=7;}}
 let key=90000;const msg=archive.read('msg01.msg'),v=view(msg),count=v.getUint32(0,true);for(let k=0;k<count;k++){let p=v.getUint32(4+k*8,true);while(p+4<=msg.length){const op=msg[p+2],length=msg[p+3];p+=4;if(op===17){const raw=msg.slice(p,p+length);let c=0x77,s=7;for(let j=0;j<raw.length;j++){raw[j]^=c;c=(c+s)&255;s=(s+16)&255;}let text=sjis.decode(raw).split('\0')[0],ruby=/^\|(-?\d+),(-?\d+),(.*)/.exec(text);add(key++,ruby?ruby[3]:text,false,!!ruby);}p+=length;if(!op)break;}}
 const hints=sjis.decode(archive.read('hint.txt')).split(/\r?\n/);for(let i=0;i<hints.length;i++)if(hints[i].startsWith('@')){add(key++,hints[i+1],true);result.at(-1).hint=true;add(key++,hints[i+2],true);result.at(-1).hint=true;i+=2;}
 for(let i=1;i<=7;i++)result.push({key:70000+i,file:`help_${String(i).padStart(2,'0')}.png`});for(let i=1;i<=10;i++)result.push({key:71000+i,file:`scene${String(i).padStart(2,'0')}.png`});return {music,declarations,descriptors:result};
}
