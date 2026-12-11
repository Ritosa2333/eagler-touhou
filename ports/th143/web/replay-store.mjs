// Original RPY bytes remain the persistence unit; list rows retain only metadata.
// IndexedDB avoids synchronous localStorage encoding in the render callback.
const pad=n=>String(n).padStart(2,'0');
const validEntry=row=>Number.isInteger(row?.slot)&&row.slot>=0&&row.slot<75&&row.metadata instanceof Uint8Array&&row.metadata.length===0xa8&&row.bytes instanceof Uint8Array&&row.bytes.length>0&&typeof row.name==='string'&&Number.isFinite(row.slowRate);
export function replayRows(slot,record,filename=''){
 // 00465690 passes the original nul-terminated metadata name directly to %s.
 // Native names already contain twelve padded bytes; imports retain their own.
 const name=record.metadata?String.fromCharCode(...record.metadata.subarray(0,16)).split('\0')[0]:record.name.padEnd(12,' '),date=new Date(Number(record.timestamp)*1000),stamp=`${pad(date.getFullYear()%100)}/${pad(date.getMonth()+1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`,prefix=slot<25?`No.${pad(slot+1)}`:(filename.slice(7,11)||'User'),base=`${prefix}${slot<25?' ':'  '}${name} ${stamp} ${String(record.day+1).padStart(2)}-${record.scene+1}`;
 return {row:base.padEnd(base.length+(record.scene+1<10?1:0),' ')+` ${record.slowRate.toFixed(1).padStart(3)}%`,saveRow:`No.${pad(slot+1)} ${name} ${stamp} ${String(record.day+1).padStart(2)}-${record.scene+1}`};
}
export class ReplayStore {
 constructor(resources){this.resources=resources;this.db=null;this.entries=new Map();}
 async open(){this.db=await new Promise((resolve,reject)=>{const request=indexedDB.open('th143.original-replays',1);request.onupgradeneeded=()=>request.result.createObjectStore('replays',{keyPath:'slot'});request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
  const rows=await this.transaction('readonly',store=>store.getAll());for(const row of rows)if(validEntry(row))this.entries.set(row.slot,row);return this;
 }
 transaction(mode,operation){return new Promise((resolve,reject)=>{const tx=this.db.transaction('replays',mode),request=operation(tx.objectStore('replays'));let result;request.onsuccess=()=>{result=request.result;};tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Replay storage transaction aborted'));});}
 publish(runtime,slot){for(const [n,entry]of this.entries){if(slot!==undefined&&n!==slot)continue;const rows=replayRows(n,entry,entry.filename),encoder=new TextEncoder(),parts=[entry.metadata,encoder.encode(rows.row+'\0'),encoder.encode(rows.saveRow+'\0')],pointers=parts.map(p=>runtime._malloc(p.length));try{parts.forEach((p,k)=>runtime.HEAPU8.set(p,pointers[k]));runtime._boot_replay_entry(n,...pointers);}finally{pointers.forEach(p=>runtime._free(p));}}}
 async decode(slot){const entry=this.entries.get(slot);if(!entry)throw Error('Replay slot is empty');return this.resources.request('replay-decode',entry.bytes);}
 async save(slot,body){if(slot<0||slot>=25)throw Error('Native save slots are 1–25');const bytes=await this.resources.request('replay-encode',body);return this.put(slot,bytes,`th143_${pad(slot+1)}.rpy`);}
 async import(bytes,filename){for(let slot=25;slot<75;slot++){if(this.entries.has(slot))continue;try{return await this.put(slot,bytes,filename,true);}catch(error){if(error?.name!=='ConstraintError')throw error;await this.refreshSlot(slot);}}throw Error('The 50 user Replay slots are full');}
 async refreshSlot(slot){const row=await this.transaction('readonly',store=>store.get(slot));if(validEntry(row))this.entries.set(slot,row);}
 async put(slot,bytes,filename,onlyEmpty=false){if(!Number.isInteger(slot)||slot<0||slot>=75)throw Error('Invalid Replay slot');const r=await this.resources.request('replay-decode',bytes);if(!Number.isFinite(r.slowRate))throw Error('Replay has an invalid slow rate');const entry={slot,bytes:new Uint8Array(bytes),metadata:r.metadata,name:r.name,timestamp:r.timestamp,day:r.day,scene:r.scene,score:r.score,slowRate:r.slowRate,filename};await this.transaction('readwrite',store=>onlyEmpty?store.add(entry):store.put(entry));this.entries.set(slot,entry);return slot;}
 // Seed the user's provided files only into unused native numbered slots.
 // IDB add is atomic even if two tabs initialize together; saved runs win.
 async seed(fetcher=fetch){const response=await fetcher('./replays/manifest.json');if(!response.ok)throw Error(`Replay manifest HTTP ${response.status}`);const manifest=await response.json();if(manifest.version!==1||!Array.isArray(manifest.entries))throw Error('Invalid bundled Replay manifest');const result={added:0,errors:[]};for(const source of manifest.entries){if(!Number.isInteger(source.slot)||source.slot<0||source.slot>=25||!/^th143_\d{2}\.rpy$/.test(source.filename))continue;if(this.entries.has(source.slot))continue;try{const file=await fetcher(`./replays/${source.filename}`);if(!file.ok)throw Error(`HTTP ${file.status}`);await this.put(source.slot,new Uint8Array(await file.arrayBuffer()),source.filename,true);result.added++;}catch(error){if(error?.name==='ConstraintError')await this.refreshSlot(source.slot);else result.errors.push(`${source.filename}: ${error.message}`);}}return result;}
}
