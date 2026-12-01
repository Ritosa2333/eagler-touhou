const integer=(value,max)=>Number.isInteger(value)&&value>=0&&value<=max;
export function normalizeInput(value){
  if(typeof value==='number'){if(!integer(value,1023))throw Error('席位按键无效');return value;}
  const {buttons,mode,x,y,unlimited=false,touchUsed=true,touchBomb=false}=value||{};
  if(!integer(buttons,1023)||![0,1,3,4].includes(mode)||!Number.isFinite(x)||!Number.isFinite(y)||[unlimited,touchUsed,touchBomb].some(v=>typeof v!=='boolean'))throw Error('席位坐标输入无效');
  if(mode===0&&(x||y||unlimited)||mode===1&&(Math.abs(x)>1||Math.abs(y)>1||unlimited)||Math.abs(x)>32768||Math.abs(y)>32768)throw Error('席位坐标输入超出范围');
  if(!mode&&!touchUsed&&!touchBomb)return buttons;
  return {buttons,mode,x:Math.fround(x)||0,y:Math.fround(y)||0,unlimited,touchUsed,touchBomb};
}
export function packInput(value){
  const input=normalizeInput(value),words=new Uint32Array(3),floats=new Float32Array(words.buffer);
  if(typeof input==='number'){words[0]=input;return words;}
  words[0]=input.buttons|(input.mode<<16)|(+input.unlimited<<24)|(+input.touchUsed<<25)|(+input.touchBomb<<26);floats[1]=input.x;floats[2]=input.y;return words;
}
export function unpackInput(words){
  if(words.length!==3||words.some(value=>!integer(value,0xffffffff))||(words[0]&~0x070703ff))throw Error('席位输入标志无效');
  const floats=new Float32Array(Uint32Array.from(words).buffer),flags=words[0];
  return normalizeInput({buttons:flags&1023,mode:(flags>>>16)&7,x:floats[1],y:floats[2],unlimited:!!(flags&(1<<24)),touchUsed:!!(flags&(1<<25)),touchBomb:!!(flags&(1<<26))});
}
export const equalInput=(left,right)=>{const a=packInput(left),b=packInput(right);return a.every((value,i)=>value===b[i]);};
export function packInputs(inputs){const words=new Uint32Array(inputs.length*3);inputs.forEach((input,i)=>words.set(packInput(input),i*3));return words;}
export function unpackInputs(words){if(words.length%3)throw Error('席位输入长度无效');return Array.from({length:words.length/3},(_,i)=>unpackInput(words.slice(i*3,i*3+3)));}
