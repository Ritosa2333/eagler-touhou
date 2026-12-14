// MSG: 0042ed10/0042f3d0, scene table004ddec0. All strings and timelines
// remain in the user's original th143.dat; this is a bounded transport only.
export const storyDays=Object.freeze([0,2,4,5,7]);
const decoder=new TextDecoder('shift-jis');
export function storyFile(day){return storyDays.includes(day)?`msg${String(day+1).padStart(2,'0')}.msg`:null;}
export function parseStory(bytes,day){
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),subs=[],descriptors=[];let ordinal=0;
 if(bytes.length<4)throw Error('Truncated MSG');const n=v.getUint32(0,true);if(n<1||n>128||4+n*8>bytes.length)throw Error('Invalid MSG table');
 for(let s=0;s<n;s++){
  let p=v.getUint32(4+s*8,true),ended=false;const code=[];
  for(let guard=0;p+4<=bytes.length&&guard<10000;guard++){
   const time=v.getUint16(p,true),op=bytes[p+2],len=bytes[p+3];p+=4;if(p+len>bytes.length)throw Error('Truncated MSG instruction');
   const args=[];let textKey=-1,byteLength=0,ruby=false;
   if(op===17){const raw=bytes.slice(p,p+len);let key=0x77,step=7;for(let j=0;j<raw.length;j++){raw[j]^=key;key=(key+step)&255;step=(step+16)&255;}const end=raw.indexOf(0),plain=end<0?raw:raw.subarray(0,end);let text=decoder.decode(plain),x=0,spacing=0;byteLength=plain.length;const match=/^\|(-?\d+),(-?\d+),(.*)$/.exec(text);if(match){ruby=true;x=Number(match[1]);spacing=Number(match[2]);text=match[3];}
    textKey=110000+day*1000+ordinal++;descriptors.push({key:textKey,text,byteLength,story:true,ruby,x,spacing,width:1024,height:40});
   }else{for(let j=0;j+4<=len;j+=4)args.push(v.getInt32(p+j,true));if(len&&len<4)args.push(bytes[p]);}
   code.push({time,op,args,textKey,byteLength,ruby});p+=len;if(op===0){ended=true;break;}
  }if(!ended)throw Error('Unterminated MSG subroutine');subs.push(code);
 }return {day,subs,descriptors};
}
// ABI: STOR/version/day/sub-count/instruction-count, sub ranges, then fixed
// records(time,opcode,arg0,arg1,textKey,originalSJISlength,ruby). No pointers.
export function packStory(parsed){
 const count=parsed.subs.reduce((n,s)=>n+s.length,0),words=new Int32Array(5+parsed.subs.length*2+count*7);words.set([0x524f5453,1,parsed.day,parsed.subs.length,count]);let first=0,p=5+parsed.subs.length*2;
 parsed.subs.forEach((code,s)=>{words[5+s*2]=first;words[6+s*2]=code.length;first+=code.length;for(const i of code){words.set([i.time,i.op,i.args[0]??0,i.args[1]??0,i.textKey,i.byteLength,Number(i.ruby)],p);p+=7;}});return new Uint8Array(words.buffer);
}
export function storyDescriptors(archive){const result=[{key:129999,text:'',story:true,width:1024,height:40}];for(const day of storyDays)result.push(...parseStory(archive.read(storyFile(day)),day).descriptors);for(let i=1;i<=16;i++)result.push({key:72000+i,file:`tutorial${String(i).padStart(2,'0')}.png`});for(const name of archive.entries.keys()){const match=/^notice_(\d\d)\.png$/.exec(name);if(match)result.push({key:73000+Number(match[1]),file:name});}return result;}
export function installStory(runtime,bytes){if(!runtime._stage_load_story)return;if(!bytes?.length){runtime._stage_load_story(0,0);return;}const p=runtime._malloc(bytes.length);try{runtime.HEAPU8.set(bytes,p);if(!runtime._stage_load_story(p,bytes.length))throw Error('Original MSG transport rejected');}finally{runtime._free(p);}}
