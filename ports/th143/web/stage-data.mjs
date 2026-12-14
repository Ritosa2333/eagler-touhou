import {eclFormats} from './original-code.mjs';
const decoder=new TextDecoder('shift-jis');
export function parseEcl(bytes){
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);const u=(p)=>v.getUint32(p,true),s=p=>v.getInt32(p,true),f=p=>v.getFloat32(p,true);let p=u(8);
 const str=()=>{const start=p;while(p<bytes.length&&bytes[p])p++;if(p>=bytes.length)throw Error('Truncated ECL string');const text=decoder.decode(bytes.subarray(start,p));p++;return text;};
 if(u(0)!==0x54504353)throw Error('Invalid ECL SCPT');const count=u(16);
 const imports=[];for(let table=0;table<2;table++){const n=u(p+4);p+=8;const list=[];for(let i=0;i<n;i++)list.push(str());imports.push(list);p=(p+3)&~3;}
 const offsets=Array.from({length:count},(_,i)=>u(p+i*4));p+=count*4;const names=Array.from({length:count},str),subs=[];
 for(let k=0;k<count;k++){const base=offsets[k],end=offsets[k+1]??bytes.length,code=[];if(u(base)!==0x484c4345)throw Error('Invalid ECLH');p=base+16;
  while(p+16<=end){const offset=p-base-16,time=u(p),op=v.getUint16(p+4,true),size=v.getUint16(p+6,true),mask=v.getUint16(p+8,true),n=bytes[p+11],refs=u(p+12);if(size<16||p+size>end||n>12)throw Error('Invalid ECL instruction');const format=eclFormats[op];if(format===undefined)throw Error(`Missing ECL operand format ${op}`);let a=p+16,fi=0;const args=[];
   let floatMask=0,paramFloatMask=0,typedParams=false;const stringByteLengths={};for(let j=0;j<n;j++){let kind=format[fi]??'?';if(kind==='*')kind=format[fi+1];else fi++;let value;
    if(kind==='m'||kind==='x'){const length=u(a);a+=4;const raw=bytes.slice(a,a+length);a+=length;if(kind==='x'){let key=0x77,step=7;for(let t=0;t<raw.length;t++){raw[t]^=key;key=(key+step)&255;step=(step+16)&255;}}const end=raw.indexOf(0);stringByteLengths[j]=end<0?raw.length:end;value=decoder.decode(raw).split('\0')[0];}
    else if(kind==='D'||kind==='H'){typedParams=true;if(bytes[a+1]===102)paramFloatMask|=1<<j;kind=bytes[a]===102||bytes[a]===103?'f':'S';value=kind==='f'?f(a+4):s(a+4);a+=8;}
    else {value=kind==='f'?f(a):s(a);a+=4;}if(kind==='f')floatMask|=1<<j;if(a>p+size)throw Error('ECL argument overrun');args.push(value);
   }code.push({offset,time,op,mask,floatMask,paramFloatMask,typedParams,refs,args,stringByteLengths});p+=size;
  }subs.push({name:names[k],code});
 }subs.animations=imports[0];subs.includes=imports[1];return subs;
}
// Packed transfer format contains the current archive's decoded records, not
// a generated data file. C++ validates and owns a copy before execution.
export function packStage(ecl,defaults,std,sht,day=0,scene=0){
 const subs=[...parseEcl(ecl),...parseEcl(defaults)],names=new Map(subs.map((s,i)=>[s.name,i]));const spellNames=[...new Set(subs.flatMap(s=>s.code).filter(i=>i.op===522).map(i=>i.args[3]))],spellKeys=new Map(spellNames.map((name,k)=>[name,92000+(day*10+scene)*4+k]));const words=[],scratch=new DataView(new ArrayBuffer(8));
 const I=n=>words.push(n>>>0),F=n=>{if(!Number.isFinite(n))throw Error('Nonfinite stage data');scratch.setFloat32(0,n,true);I(scratch.getUint32(0,true));};
 const D=n=>{if(!Number.isFinite(n))throw Error("Nonfinite ECL operand");scratch.setFloat64(0,n,true);I(scratch.getUint32(0,true));I(scratch.getUint32(4,true));};
 // The native refs byte is a byte count (8 bytes per typed stack value).
 // Internal transport uses its otherwise-unused high bits for call destination
 // types, retaining independent source types in floatMask (ii/if/fi/ff).
 I(0x32475453);I(subs.length);[names.get("main"),names.get("BossDead"),names.get("BossEscape"),day,scene].forEach(I);for(const sub of subs){I(sub.code.length);for(const row of sub.code){[row.offset,row.time,row.op,row.mask|(row.floatMask<<16),(row.refs&255)|(row.paramFloatMask<<16)|(row.typedParams?0x80000000:0),row.args.length].forEach(I);for(let k=0;k<12;k++){let arg=row.args[k]??0;if(typeof arg==='string'){arg=names.get(arg)??spellKeys.get(arg)??-1;}D(arg);}}}
 let v=new DataView(std.buffer,std.byteOffset,std.byteLength);const count=v.getUint16(0,true),faces=v.getUint32(4,true),script=v.getUint32(8,true);
 const objects=[],groups=[];
 for(let k=0;k<count;k++){const object=v.getUint32(144+k*4,true),group=[];for(let p=object+28;v.getInt16(p,true)>=0;){const type=v.getUint16(p,true),size=v.getUint16(p+2,true);if(type!==0||size!==28)throw Error(`Unsupported STD quad ${type}/${size}`);group.push(objects.length);objects.push({script:v.getUint16(p+4,true),layer:v.getUint8(object+2),xyzwh:Array.from({length:5},(_,j)=>v.getFloat32(p+8+4*j,true))});p+=size;}groups.push(group);}
 I(objects.length);for(const o of objects){I(o.script);I(o.layer);o.xyzwh.forEach(F);}
 const instances=[];for(let p=faces;p+16<=std.length&&v.getUint16(p,true)!==65535;p+=16){const ids=groups[v.getUint16(p,true)];if(!ids)throw Error('Invalid STD instance');for(const id of ids)instances.push({id,xyz:Array.from({length:3},(_,j)=>v.getFloat32(p+4+j*4,true))});}I(instances.length);for(const o of instances){I(o.id);o.xyz.forEach(F);}
 const code=[];for(let p=script;p+8<=std.length;){const size=v.getUint16(p+6,true);if(size===65535)break;if(size<8||size>56||p+size>std.length)throw Error('Invalid STD instruction');code.push([p,size]);p+=size;}I(code.length);for(const [p,size]of code){I(p-script);I(v.getUint32(p,true));I(v.getUint16(p+4,true));for(let j=0;j<12;j++)I(j<(size-8)/4?v.getUint32(p+8+j*4,true):0);}
 v=new DataView(sht.buffer,sht.byteOffset,sht.byteLength);for(const set of [0,5]){const rows=[];for(let p=264+v.getUint32(224+set*4,true);p+88<=sht.length&&sht[p]<128;p+=88)rows.push(p);I(rows.length);for(const p of rows){I(sht[p]);I(sht[p+1]);I(v.getUint16(p+2,true));for(let j=0;j<6;j++)F(v.getFloat32(p+4+j*4,true));I(v.getInt16(p+34,true)+6);}}
 for(const p of [16,20,24,28])F(Math.trunc(v.getFloat32(p,true)*128)/128);
 // Original PlayerShot constructor 00450f6b reads signed SHT row+0x24.
 I(0x31444e53);for(const set of [0,5]){const sounds=[];for(let p=264+v.getUint32(224+set*4,true);p+88<=sht.length&&sht[p]<128;p+=88)sounds.push(v.getInt16(p+36,true));I(sounds.length);sounds.forEach(I);}
 // SUB1 retains the native mallet-secondary shot sets (0044d540).
 I(0x31425553);for(const set of [1,6]){const rows=[];for(let p=264+v.getUint32(224+set*4,true);p+88<=sht.length&&sht[p]<128;p+=88)rows.push(p);I(rows.length);for(const p of rows){I(sht[p]);I(sht[p+1]);I(v.getUint16(p+2,true));for(let j=0;j<6;j++)F(v.getFloat32(p+4+j*4,true));I(v.getInt16(p+34,true)+6);}}
 for(const set of [1,6]){const sounds=[];for(let p=264+v.getUint32(224+set*4,true);p+88<=sht.length&&sht[p]<128;p+=88)sounds.push(v.getInt16(p+36,true));I(sounds.length);sounds.forEach(I);}
 return new Uint8Array(new Uint32Array(words).buffer);
}
export function loadStageData(runtime,bytes){const p=runtime._malloc(bytes.length);try{runtime.HEAPU8.set(bytes,p);if(!runtime._stage_load_data(p,bytes.length))throw Error('原始关卡数据校验失败');}finally{runtime._free(p);}}
