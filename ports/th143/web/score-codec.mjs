// TH143 v1 native score container. Addresses: 00455d60/55e30 (defaults),
// 004560a0 (reader), 004562e0 (writer), 00456620 (item statistics).
import {crypt} from './archive.mjs';
import {replayCompress,replayEncrypt} from './replay-codec.mjs';

export const SCORE_LAYOUT=Object.freeze({header:0x18,payload:0xf164,sceneSize:0x314,sceneCount:77,itemSize:0x34,itemCount:11,itemOffset:0xed04,generalOffset:0xef40,generalSize:0x224});
const H=0x18,SIZE=0xf164,SN=0x14e53,TI=0x14954,ST=0x15453,MAX=9999999;
const DAYS=[6,6,7,7,8,8,8,7,8,10],START=[1,7,13,20,27,35,43,51,58,66],CELL=[0,6,3,1,7,4,2,5,8,9];
const levels=[[[0,5,60],[3,5,84],[6,6,84],[9,6,106],[14,7,106],[20,7,120]],[[0,4,100],[3,5,100],[6,5,120],[9,6,120],[14,6,140],[20,7,140]],[[0,7,30],[3,7,60],[8,7,90],[14,7,120],[20,7,150]],[[0,1,480],[5,1,540],[10,1,600],[15,1,660]],[[0,5,60],[7,6,60],[15,7,60]],[[0,3,128],[5,3,154],[10,3,179],[14,3,205],[20,4,205]],[[0,3,60],[5,3,90],[10,3,120],[15,3,180],[20,4,180]],[[0,2,720],[5,2,900],[10,2,1080],[15,3,1080]],[[0,3,400],[7,4,400],[15,5,400]]];
const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
function bytes(input){if(input instanceof ArrayBuffer)return new Uint8Array(input.slice(0));if(ArrayBuffer.isView(input))return new Uint8Array(new Uint8Array(input.buffer,input.byteOffset,input.byteLength));throw Error('Score input must be binary bytes');}
const uint=(n,max=0xffffffff)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
function sum(b,o,n){let value=0;for(let i=o+8;i<o+n;i++)value+=b[i];return value>>>0;}
function key(d,s){return `${String(d+1).padStart(2,'0')}-${String(s+1).padStart(2,'0')}`;}
function ordinal(k){const m=/^(\d{2})-(\d{2})$/.exec(k);if(!m)throw Error('Invalid score scene key');const d=+m[1]-1,s=+m[2]-1;if(d<0||d>=10||s<0||s>=DAYS[d])throw Error('Invalid score scene key');return START[d]+s;}

// Native 00469a10 flushes complete bytes only, so its 14 zero-bit end marker
// may be truncated by up to seven bits. Require an exact-sized payload and
// 7..21 zero tail bits (native floor or this encoder's padded final byte).
function unpack(data){
 const out=new Uint8Array(SIZE),dict=new Uint8Array(8192);let bit=0,head=1,written=0;
 const read=n=>{if(bit+n>data.length*8)throw Error('Truncated score compression');let value=0;for(let i=0;i<n;i++,bit++)value=value*2+((data[bit>>3]>>(7-(bit&7)))&1);return value;};
 const put=b=>{if(written>=SIZE)throw Error('Score compression exceeds declared size');out[written++]=b;dict[head]=b;head=(head+1)&8191;};
 while(written<SIZE){if(read(1))put(read(8));else{const offset=read(13);if(!offset)throw Error('Score compression ended early');const length=read(4)+3;for(let j=0;j<length;j++)put(dict[(offset+j)&8191]);}}
 const remaining=data.length*8-bit;if(remaining<7||remaining>21)throw Error('Invalid score compression tail');while(bit<data.length*8)if(read(1))throw Error('Nonzero score compression tail');
 return out;
}

function parse(header,payload,raw=null){
 if(header.length!==H||view(header).getUint32(0,true)!==0x31343354||view(header).getUint16(8,true)!==1)throw Error('Unsupported score signature or version');
 if(payload.length!==SIZE)throw Error('Invalid score payload size');
 const v=view(payload),scenes=Array(77),items=Array(11),blocks=[];let generalOffset=-1;
 for(let offset=0;offset<SIZE;){
  if(offset+12>SIZE)throw Error('Truncated score block');const type=v.getUint32(offset,true),length=v.getUint32(offset+8,true);
  const expected=type===SN?0x314:type===TI?0x34:type===ST?0x224:0;
  if(!expected||length!==expected||offset+length>SIZE)throw Error('Invalid score block type, version or length');
  if(v.getUint32(offset+4,true)!==sum(payload,offset,length))throw Error('Score block checksum mismatch');
  const data=payload.slice(offset,offset+length),u=n=>v.getUint32(offset+n,true);
  if(type===SN){const id=u(12);if(id>=77||scenes[id])throw Error('Invalid or duplicate score scene id');const itemClears=Array.from({length:10},(_,i)=>u(0x10+i*4)),itemAttempts=Array.from({length:10},(_,i)=>u(0x3c+i*4));let mask=0;for(let i=0;i<10;i++)if(itemClears[i])mask|=1<<CELL[i];scenes[id]={id,offset,data,itemClears,itemAttempts,clears:u(0x38),attempts:u(0x64),highScore:u(0x68),mask};}
  else if(type===TI){const id=u(12);if(id>=11||items[id])throw Error('Invalid or duplicate score item id');items[id]={id,offset,data,attempts:u(0x10),clears:u(0x14),distinct:u(0x18),level:u(0x1c),maxLevel:u(0x20),count:u(0x24),parameter:u(0x28),countBoost:u(0x2c),parameterBoost:u(0x30)};}
  else {if(generalOffset>=0)throw Error('Duplicate general score block');generalOffset=offset;}
  blocks.push({offset,length,type});offset+=length;
 }
 if(scenes.some(x=>!x)||items.some(x=>!x)||scenes.filter(Boolean).length!==77||items.filter(Boolean).length!==11||generalOffset<0)throw Error('Missing score block');
 const g=generalOffset-0xef48,b=mem=>payload[g+mem],u=mem=>v.getUint32(g+mem,true),progress=Array(160).fill(0);progress[0]=1;
 progress[1]=u(0xf084);progress[2]=b(0xefac);progress[3]=b(0xefad);progress[4]=b(0xefb8);for(let i=0;i<4;i++)progress[5]|=(b(0xf088+i)?1:0)<<i;
 progress[6]=u(0xf07c);const playCentis=v.getBigUint64(g+0xef94,true);progress[7]=Number(playCentis>2147483647n?2147483647n:playCentis);
 for(let i=0;i<70;i++)progress[8+i]=b(0xeff9+i)?1:0;
 // 0045f326 uses this persistent byte for congratulations. Other notice IDs
 // are transient events; do not overwrite unexplained native efb9..efdf.
 progress[78+39]=b(0xefe0)?1:0;
 for(let i=0;i<9;i++)if(b(0xef74+i))progress[159]|=1<<i;
 const records={};for(let d=0;d<10;d++)for(let s=0;s<DAYS[d];s++){const r=scenes[START[d]+s];records[key(d,s)]=[r.attempts,r.clears,r.highScore,r.mask];}
 const general={offset:generalOffset,data:payload.slice(generalOffset,generalOffset+0x224),playCentis,totalClears:u(0xf080),replayName:payload.slice(g+0xef54,g+0xef54+12),day:progress[1],tier:progress[2],secondary:progress[3],tutorial:progress[4],story:progress[5],deaths:progress[6],musicHeard:progress[159]};
 if(progress[1]>9||progress[2]>2||progress[3]>1||progress[4]>1)throw Error('Score progression is outside TH143 v1 ranges');
 return {header,payload,raw,scenes,items,general,records,progress,blocks};
}

export function decodeScore(input){
 const raw=bytes(input);if(raw.length<H)throw Error('Truncated score header');const h=view(raw);
 if(h.getUint32(0,true)!==0x31343354||h.getUint16(8,true)!==1)throw Error('Unsupported score signature or version');
 const packed=h.getUint32(16,true);if(h.getUint32(4,true)!==raw.length||packed!==raw.length-H||packed<2||packed>SIZE*2||h.getUint32(20,true)!==SIZE)throw Error('Invalid score container sizes');
 return parse(raw.slice(0,H),unpack(crypt(raw.slice(H),0xac,0x35,0x10,packed)),raw);
}

function checksums(payload){const v=view(payload);for(let offset=0;offset<SIZE;){const length=v.getUint32(offset+8,true);if(length<12||offset+length>SIZE)throw Error('Invalid score block length');v.setUint32(offset+4,sum(payload,offset,length),true);offset+=length;}}

export function createScore({seed=0}={}){
 if(!uint(seed,65535))throw Error('Invalid score random seed');const payload=new Uint8Array(SIZE),v=view(payload),header=new Uint8Array(H),h=view(header);
 h.setUint32(0,0x31343354,true);h.setUint16(8,1,true);h.setUint32(12,0x100,true);h.setUint32(20,SIZE,true);
 for(let id=0;id<77;id++){const o=id*0x314;v.setUint32(o,SN,true);v.setUint32(o+8,0x314,true);v.setUint32(o+12,id,true);}
 // 00455e30 calls item init while its zeroed id is still zero, then assigns
 // the actual id. Preserve these exact defaults, including rows 9 and 10.
 for(let id=0;id<11;id++){const o=0xed04+id*0x34;for(const [p,n]of [[0,TI],[8,0x34],[12,id],[0x1c,1],[0x20,6],[0x24,5],[0x28,60]])v.setUint32(o+p,n,true);}
 const g=0xef40;v.setUint32(g,ST,true);v.setUint32(g+8,0x224,true);payload.fill(32,g+12,g+24);payload[g+0x66]=payload[g+0x67]=payload[g+0x68]=1;
 // Original RNG16 (00455d60), 110 values of opaque padding. Its seed has no
 // gameplay progression meaning; imported padding is always retained.
 for(let i=0;i<110;i++){let n=((seed^0x9630)-0x6553)&65535;seed=((n<<2)|(n>>>14))&65535;v.setUint16(g+0x148+i*2,seed,true);}
 checksums(payload);return parse(header,payload);
}

function patchProgress(payload,source,p){
 if(!Array.isArray(p)&&!ArrayBuffer.isView(p)||p.length!==160||p[0]!==1||Array.from(p).some(n=>!uint(n,0x7fffffff)))throw Error('Invalid browser score progression');
 if(p[1]>9||p[2]>2||p[3]>1||p[4]>1||p[5]>15||p[118]>40||p[159]>511||Array.from(p).slice(8,118).some(n=>n>1)||Array.from(p).slice(119,159).some(n=>n>39))throw Error('Invalid browser score progression ranges');
 const v=view(payload),g=source.general.offset-0xef48;v.setUint32(g+0xf084,p[1],true);payload[g+0xefac]=p[2];payload[g+0xefad]=p[3];payload[g+0xefb8]=p[4];for(let i=0;i<4;i++)payload[g+0xf088+i]=(p[5]>>i)&1;v.setUint32(g+0xf07c,p[6],true);
 if(p[7]!==source.progress[7])v.setBigUint64(g+0xef94,BigInt(p[7]),true);
 for(let i=0;i<70;i++)if(p[8+i]!==source.progress[8+i])payload[g+0xeff9+i]=p[8+i];
 if(p[117]!==source.progress[117])payload[g+0xefe0]=p[117];
 for(let i=0;i<9;i++)if(((p[159]^source.progress[159])>>i)&1)payload[g+0xef74+i]=(p[159]>>i)&1;
}

// details are measured deltas since source, never inferred from a clear mask:
// { '01-01': {attempts: Array(9), clears: Array(10)} }. The 10th clear is the
// native no-item clear. Caller must retain these with its original template.
export function encodeScore(source=createScore(),{records,progress,details={}}={}){
 if(!source?.header||!source?.payload)throw Error('Score export requires a decoded native template');
 source=parse(bytes(source.header),bytes(source.payload));const payload=source.payload.slice(),v=view(payload);if(progress)patchProgress(payload,source,progress);
 const attempts=Array(11).fill(0),clears=Array(11).fill(0);let totalClears=0;
 if(!details||typeof details!=='object'||Array.isArray(details))throw Error('Invalid score detail deltas');
 for(const k of Object.keys(details))if(!records||!Object.hasOwn(records,k))throw Error('Score detail delta has no aggregate record');
 if(records){if(typeof records!=='object'||Array.isArray(records))throw Error('Invalid score records');for(const [k,r]of Object.entries(records)){
  const id=ordinal(k),old=source.scenes[id],o=old.offset;if(!Array.isArray(r)||r.length!==4||!r.every(n=>uint(n))||r[0]>MAX||r[1]>r[0]||r[2]>999999999||r[3]>1023||r[0]<old.attempts||r[1]<old.clears||r[2]<old.highScore||(r[3]&old.mask)!==old.mask)throw Error('Invalid or decreasing score record');
  const da=r[0]-old.attempts,dc=r[1]-old.clears,d=details[k]??{attempts:Array(9).fill(0),clears:Array(10).fill(0)};
  if(!Array.isArray(d.attempts)||d.attempts.length!==9||!Array.isArray(d.clears)||d.clears.length!==10||[...d.attempts,...d.clears].some(n=>!uint(n,MAX)))throw Error('Invalid score item detail delta');
  if(d.attempts.reduce((a,b)=>a+b,0)!==da||d.clears.some(n=>n>dc)||dc>0&&!d.clears.some(n=>n>0))throw Error('Score item deltas do not match actual attempts/clears');
  let mask=0;for(let i=0;i<10;i++){const n=Math.min(MAX,old.itemClears[i]+d.clears[i]);v.setUint32(o+0x10+i*4,n,true);if(n)mask|=1<<CELL[i];clears[i]+=d.clears[i];if(i<9){v.setUint32(o+0x3c+i*4,Math.min(MAX,old.itemAttempts[i]+d.attempts[i]),true);attempts[i]+=d.attempts[i];}}
  if(mask!==r[3])throw Error('Score clear mask requires measured per-item clear deltas');
  v.setUint32(o+0x64,r[0],true);v.setUint32(o+0x38,r[1],true);v.setUint32(o+0x68,r[2],true);attempts[10]+=da;clears[10]+=dc;totalClears+=dc;
 }}
 if(totalClears)v.setUint32(source.general.offset+0x138,Math.min(99999999,source.general.totalClears+totalClears),true);
 for(let id=0;id<11;id++)if(attempts[id]||clears[id]){
  const old=source.items[id],o=old.offset;v.setUint32(o+0x10,Math.min(MAX,old.attempts+attempts[id]),true);v.setUint32(o+0x14,Math.min(MAX,old.clears+clears[id]),true);
  if(clears[id]){let count=0;for(const r of source.scenes)if(v.getUint32(r.offset+0x10+id*4,true))count++;v.setUint32(o+0x18,count,true);
   if(id<9){let level=0;while(level+1<levels[id].length&&count>=levels[id][level+1][0])level++;v.setUint32(o+0x1c,level+1,true);v.setUint32(o+0x20,levels[id].length,true);v.setUint32(o+0x24,levels[id][level][1]+old.countBoost,true);v.setUint32(o+0x28,levels[id][level][2]+old.parameterBoost,true);}
  }
 }
 checksums(payload);parse(source.header,payload);const packed=replayEncrypt(replayCompress(payload),0xac,0x35,0x10),out=new Uint8Array(H+packed.length);out.set(source.header);out.set(packed,H);const h=view(out);h.setUint32(4,out.length,true);h.setUint32(16,packed.length,true);h.setUint32(20,payload.length,true);return out;
}
