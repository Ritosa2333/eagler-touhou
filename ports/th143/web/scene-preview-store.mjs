import {lzss} from './archive.mjs';
// BST3 v1: 00411820 / 00411920; unencrypted LZSS BGRA after the 0x74 header.
export function decodeScenePreview(bytes,day,scene){
 const b=new Uint8Array(bytes),v=new DataView(b.buffer,b.byteOffset,b.byteLength);
 if(b.length<116||v.getUint32(0,true)!==0x33545342||b[4]!==1)throw Error('Invalid BST3 preview');
 const w=v.getUint16(12,true),h=v.getUint16(14,true),size=v.getUint32(16,true);
 if(v.getUint16(6,true)!==day||v.getUint16(8,true)!==scene||w!==288||h!==336||size!==w*h*4)throw Error('Mismatched scene preview');
 const rgba=lzss(b.subarray(116),size);for(let i=0;i<size;i+=4){const blue=rgba[i];rgba[i]=rgba[i+2];rgba[i+2]=blue;}
 return {width:w,height:h,rgba};
}
export class ScenePreviewStore{
  constructor(readNative){this.readNative=readNative;this.db=null;this.cache=new Map();this.pending=new Map();this.ready=this.open();}
 async open(){try{this.db=await new Promise((resolve,reject)=>{const r=indexedDB.open('th143.scene-previews',1);r.onupgradeneeded=()=>r.result.createObjectStore('previews');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}catch{} }
 async transaction(mode,key,value){await this.ready;if(!this.db)return null;return new Promise((resolve,reject)=>{const tx=this.db.transaction('previews',mode),s=tx.objectStore('previews'),r=mode==='readonly'?s.get(key):s.put(value,key);tx.oncomplete=()=>resolve(r.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}
 peek(day,scene){return this.cache.get(day+'-'+scene);}
 async preload(records){await Promise.all(Object.entries(records).filter(([,r])=>r[1]>0).map(([key])=>{const [day,scene]=key.split('-').map(n=>Number(n)-1);return this.get(day,scene);}));}
 async get(day,scene){
  const key=day+'-'+scene;if(this.cache.has(key))return this.cache.get(key);if(this.pending.has(key))return this.pending.get(key);
  const p=(async()=>{let image=await this.transaction('readonly',key).catch(()=>null);
   if(image&&image.captureSource!=='ecl1004'){await this.transaction('readwrite','legacy-before-ecl1004/'+key,image).catch(()=>{});image=null;}
   if(!image&&this.readNative){const name=`sc${String(day+1).padStart(2,'0')}_${String(scene+1).padStart(2,'0')}.dat`;const bytes=await this.readNative(name);if(bytes)image=decodeScenePreview(bytes,day,scene);}
   if(this.cache.has(key))return this.cache.get(key);this.cache.set(key,image);return image;
  })();this.pending.set(key,p);try{return await p;}finally{this.pending.delete(key);}
 }
 async save(day,scene,image){if(!image)return;const key=day+'-'+scene;const saved={...image,captureSource:'ecl1004'};this.cache.set(key,saved);await this.transaction('readwrite',key,saved);}
}
