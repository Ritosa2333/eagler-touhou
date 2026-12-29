import {lzss} from './archive.mjs';
import {replayCompress} from './replay-codec.mjs';
import {sceneIdentity} from './scene-loader.mjs';

// BST3 v1: 00411820 / 00411920; unencrypted LZSS BGRA after the 0x74 header.
const width=288, height=336, size=width*height*4, header=0x74;
function swapRedBlue(pixels){
 for(let i=0;i<size;i+=4){const blue=pixels[i];pixels[i]=pixels[i+2];pixels[i+2]=blue;}
 return pixels;
}

export function decodeScenePreview(bytes,day,scene){
 sceneIdentity(day,scene);
 const b=new Uint8Array(bytes),v=new DataView(b.buffer,b.byteOffset,b.byteLength);
 if(b.length<header||v.getUint32(0,true)!==0x33545342||b[4]!==1)throw Error('Invalid BST3 preview');
 if(v.getUint16(6,true)!==day||v.getUint16(8,true)!==scene||v.getUint16(12,true)!==width||
    v.getUint16(14,true)!==height||v.getUint32(16,true)!==size)throw Error('Mismatched scene preview');
 return {width,height,rgba:swapRedBlue(lzss(b.subarray(header),size))};
}

export function encodeScenePreview(image,day,scene){
 sceneIdentity(day,scene);
 if(image.width!==width||image.height!==height||!(image.rgba instanceof Uint8Array)||image.rgba.length!==size)
  throw Error('Invalid scene preview pixels');
 // Keep the renderer's RGBA buffer intact for the live selector.
 const packed=replayCompress(swapRedBlue(new Uint8Array(image.rgba)));
 const result=new Uint8Array(header+packed.length),v=new DataView(result.buffer);
 v.setUint32(0,0x33545342,true);result[4]=1;
 v.setUint16(6,day,true);v.setUint16(8,scene,true);
 v.setUint16(12,width,true);v.setUint16(14,height,true);v.setUint32(16,size,true);
 result.set(packed,header);
 return result;
}

function filename(day,scene){return 'sc'+sceneIdentity(day,scene).key.replace('-','_')+'.dat';}

export class ScenePreviewStore{
 constructor(files,resources){
  this.files=files;this.resources=resources;this.cache=new Map();this.pending=new Map();
  this.writing=Promise.resolve();this.ready=this.openLegacy();
 }
 async openLegacy(){
  try{
   this.db=await new Promise((resolve,reject)=>{
    const r=indexedDB.open('th143.scene-previews',1);
    r.onupgradeneeded=()=>r.result.createObjectStore('previews');
    r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
   });
   this.db.onversionchange=()=>this.db.close();
  }catch{}
 }
 async legacy(key,remove=false){
  await this.ready;
  if(!this.db)return null;
  return new Promise((resolve,reject)=>{
   const tx=this.db.transaction('previews',remove?'readwrite':'readonly'),s=tx.objectStore('previews');
   const r=remove?s.delete(key):s.get(key);
   tx.oncomplete=()=>resolve(r.result);tx.onerror=tx.onabort=()=>reject(tx.error);
  });
 }
 peek(day,scene){return this.cache.get(day+'-'+scene);}
 async preload(records){
  await Promise.all(Object.entries(records).filter(([,r])=>r[1]>0).map(([key])=>{
   const [day,scene]=key.split('-').map(n=>Number(n)-1);return this.get(day,scene);
  }));
 }
 async get(day,scene){
  const key=day+'-'+scene;
  if(this.cache.has(key))return this.cache.get(key);
  if(this.pending.has(key))return this.pending.get(key);
  const p=(async()=>{
   await this.files.open();
   const name=filename(day,scene);
   let image;
   if(this.files.rows.has(name))image=decodeScenePreview(this.files.read(name),day,scene);
   else{
    // Builds predating the file manager kept ECL 1004 captures privately.
    image=await this.legacy(key).catch(()=>null);
    if(image?.captureSource!=='ecl1004')image=null;
   }
   if(this.pending.get(key)===p&&!this.cache.has(key))this.cache.set(key,image);
   return this.cache.get(key);
  })();
  this.pending.set(key,p);
  try{return await p;}finally{if(this.pending.get(key)===p)this.pending.delete(key);}
 }
 async invalidate(path){
  const match=/^sc(\d\d)_(\d\d)\.dat$/.exec(path);
  if(!match)return;
  const key=(Number(match[1])-1)+'-'+(Number(match[2])-1);
  this.pending.delete(key);this.cache.delete(key);
  // Deleting a managed file must not resurrect its older private copy.
  await this.legacy(key,true);
 }
 save(day,scene,image){
  const key=day+'-'+scene,name=filename(day,scene);
  this.cache.set(key,image);
  const task=this.writing.then(async()=>{
   const bytes=await this.resources.request('preview-encode',{day,scene,image});
   await this.files.open();await this.files.write(name,bytes);
   await this.legacy(key,true);
  });
  this.writing=task.catch(()=>{});
  return task;
 }
 sync(){return this.writing;}
}
