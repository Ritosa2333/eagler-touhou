import {drawSpellName} from './native-text.mjs';
import {drawAchievement} from './achievement-text.mjs';
import {drawStoryText} from './story-text.mjs';
import {drawNicknameText} from './nickname-text.mjs';
export class OriginalResources {
 constructor(){
  this.worker=new Worker(new URL('./resource-worker.mjs',import.meta.url),{type:'module'});this.serial=0;this.pending=new Map();this.descriptors=new Map();
   this.worker.onmessage=({data})=>{if(data.phase){this.phase=data.phase;return;}const p=this.pending.get(data.id);if(!p)return;this.pending.delete(data.id);data.error?p.reject(Error(data.error)):p.resolve(data.result);};
  this.worker.onerror=event=>{this.failure=Error(`Resource worker: ${event.message||'module failed to load'} (${event.filename||''}:${event.lineno||0})`);console.error(this.failure);for(const p of this.pending.values())p.reject(this.failure);this.pending.clear();};
 }
 request(type,name){if(this.failure)return Promise.reject(this.failure);const id=++this.serial;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.worker.postMessage({id,type,name});});}
 async open(url){const data=await this.request('open',url);for(const d of data.descriptors)this.descriptors.set(d.key,d);return data;}
 async texture(key){
  const d=this.descriptors.get(key);if(!d)return null;
  if(d.file){const bytes=await this.request('read',d.file);return createImageBitmap(new Blob([bytes],{type:'image/png'}));}
  const canvas=document.createElement('canvas');canvas.width=d.width;canvas.height=d.height;const ctx=canvas.getContext('2d');
  if(d.spell){drawSpellName(ctx,d);return canvas;}
  if(d.achievement){drawAchievement(ctx,d);return canvas;}
  if(d.story){drawStoryText(ctx,d);return canvas;}
  if(d.nickname){drawNicknameText(ctx,d);return canvas;}
  if(d.declaration){
   // 00464360 -> 00482c20: color0, font0, left x0; VM flag800
   // disables the eight outline stamps. 0046c3f0 adds (2,2).
   ctx.font='32px "MS Gothic", "ＭＳ ゴシック", monospace';ctx.textBaseline='top';ctx.fillStyle='black';ctx.fillText(d.text,2,2);return canvas;
  }
  ctx.font=`${d.small?16:32}px "MS Gothic", "ＭＳ ゴシック", monospace`;ctx.textBaseline='top';ctx.lineJoin='round';ctx.lineWidth=2;ctx.strokeStyle=key>=90000?'rgba(0,0,0,.55)':'rgba(0,0,0,.71)';ctx.fillStyle=d.hint?'#c0c080':'white';
  if(d.hint){
   // EXE 0046c0b4 creates the 32px MS Gothic handle used by font mode 0.
   // 00482e40 centers by Shift-JIS byte length; 0046c3f0 draws eight
   // offset black TextOut calls and then the foreground at (x + 2, 2).
   ctx.font='32px "MS Gothic", "ＭＳ ゴシック", monospace';
   const bytes=Array.from(d.text).reduce((n,ch)=>{const cp=ch.codePointAt(0);return n+(cp<=0x7f||(cp>=0xff61&&cp<=0xff9f)?1:2);},0);
   const x=512-Math.floor(33*bytes/4)+2;
   ctx.fillStyle='black';for(const [dx,dy]of [[1,1],[-1,1],[1,3],[-1,3],[2,2],[-2,2],[0,0],[0,4]])ctx.fillText(d.text,x+dx,dy);
   ctx.fillStyle='#c0c080';ctx.fillText(d.text,x,2);return canvas;
  }
  const x=d.center?(1024-ctx.measureText(d.text).width)/2:2,y=key>=90000?-1:-2;ctx.strokeText(d.text,x,y);ctx.fillText(d.text,x,y);return canvas;
 }
}
