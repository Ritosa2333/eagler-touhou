import {decodeReplay, encodeReplay, decodeReplayBody, replayUserBlock} from './replay-codec.mjs';
import {decodeScore} from './score-codec.mjs';
import {replayRows} from './replay-store.mjs';
import {encodeMotionReplay, readMotion} from './host-motion.mjs';
import {decodeScenePreview} from './scene-preview-store.mjs';

export function savePath(value) {
  if (typeof value !== 'string' || value.length > 240) throw Error('Invalid save path');
  const path = value.replaceAll('\\', '/').replace(/^\/savesth143\/(?:jp\/)?/, '').replace(/^\//, '');
  if (!/^(?:scoreth143\.dat|th143\.cfg|sc(?:0[1-9]|10)_(?:0[1-9]|10)\.dat|replay\/(?:[^./\\\x00-\x1f][^/\\\x00-\x1f]{0,100}\/)?[^./\\\x00-\x1f][^/\\\x00-\x1f]{0,127}\.rpyx?)$/i.test(path)) throw Error('Invalid TH143 save path: ' + path);
  return path;
}

export class HostFiles {
  constructor() {this.rows = new Map(); this.db = null;}
  async open() {
    if (this.db) return;
    return this.opening??=this.initialize();
  }
  async initialize() {
    this.db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('/savesth143', 21);
      req.onupgradeneeded = () => {const store=req.result.createObjectStore('FILE_DATA');store.createIndex('timestamp','timestamp',{unique:false});};
      req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
    });
    this.db.onversionchange=()=>this.db.close();
    const rows=await new Promise((resolve,reject)=>{
      const tx=this.db.transaction('FILE_DATA','readonly'),result=[],req=tx.objectStore('FILE_DATA').openCursor();
      req.onsuccess=()=>{const cursor=req.result;if(!cursor)return;const path=String(cursor.key),row=cursor.value;if(path.startsWith('/savesth143/')&&(row.mode&0xf000)===0x8000)result.push({path:path.slice(12),bytes:new Uint8Array(row.contents),modifiedAt:Number(row.timestamp)});cursor.continue();};
      tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);
    });
    for(const row of rows)this.rows.set(row.path,row);
    // Preserve files written by early local migration builds, without replacing
    // any file already committed through the shared file manager.
    if(indexedDB.databases&&(await indexedDB.databases()).some(db=>db.name==='eagler-th143-save-files')){
      const legacy=await new Promise((resolve,reject)=>{const req=indexedDB.open('eagler-th143-save-files');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
      try{const old=await new Promise((resolve,reject)=>{const req=legacy.transaction('files').objectStore('files').getAll();req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});for(const row of old)if(!this.rows.has(row.path))await this.write(row.path,row.bytes);}finally{legacy.close();}
    }
  }
  transaction(mode, callback) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('FILE_DATA', mode), req = callback(tx.objectStore('FILE_DATA')); let value;
      req.onsuccess = () => value = req.result;
      tx.oncomplete = () => resolve(value); tx.onabort = tx.onerror = () => reject(tx.error || Error('Save transaction aborted'));
    });
  }
  list() {return [...this.rows.values()].map(({path, bytes, modifiedAt}) => ({path, size: bytes.length, modifiedAt}));}
  read(path) {const row = this.rows.get(savePath(path)); if (!row) throw Object.assign(Error('File not found: ' + path), {errno: 44}); return row.bytes.slice();}
  async write(path, input) {
    path = savePath(path); const bytes = new Uint8Array(input);
    if (!bytes.length || bytes.length > 16 * 1024 * 1024) throw Error('Invalid save size');
    if (/\.rpyx?$/i.test(path)) readMotion(decodeReplay(bytes));
    else if (path === 'scoreth143.dat') decodeScore(bytes);
    else if (/^sc\d\d_\d\d\.dat$/.test(path)) decodeScenePreview(bytes,Number(path.slice(2,4))-1,Number(path.slice(5,7))-1);
    else if (path === 'th143.cfg') {
      const config=JSON.parse(new TextDecoder().decode(bytes));
      if(config.version!==1||![config.music,config.effects].every(n=>Number.isInteger(n)&&n>=0&&n<=100))throw Error('Invalid TH143 configuration');
    }
    const row = {path, bytes, modifiedAt: Date.now()};
    await this.transaction('readwrite', store => {
      const parts=('/savesth143/'+path).split('/');
      for(let i=2;i<parts.length;i++)store.put({timestamp:new Date(),mode:0x41ff},parts.slice(0,i).join('/'));
      return store.put({timestamp:new Date(row.modifiedAt),mode:0x81b6,contents:bytes},'/savesth143/'+path);
    }); this.rows.set(path, row);
  }
  async remove(path) {path = savePath(path); await this.transaction('readwrite', store => store.delete('/savesth143/'+path)); this.rows.delete(path);}
}

// The shared file manager owns persistence and folders. The native 25+50 row
// menu is a projection of these files, never a second independently saved copy.
export class LauncherReplays {
  constructor(resources, files) {this.resources = resources; this.files = files; this.entries = new Map();}
  async open() {
    await this.files.open(); this.entries.clear(); let user = 25;
    for (const file of this.files.list().sort((a, b) => a.path.localeCompare(b.path))) {
      if (!/\.rpyx?$/i.test(file.path)) continue;
      const native = /^replay\/th143_(\d{2})\.rpyx?$/i.exec(file.path);
      const slot = native && +native[1] >= 1 && +native[1] <= 25 ? +native[1] - 1 : user++;
      if (slot >= 75) continue;
      const bytes = this.files.read(file.path), record = await this.resources.request('replay-decode', bytes);
      this.entries.set(slot, {...record, slot, bytes, filename: file.path.split('/').at(-1), path: file.path});
    }
  }
  publish(runtime, slot) {
    for (const [n, entry] of this.entries) {
      if (slot !== undefined && n !== slot) continue;
      const rows = replayRows(n, entry, entry.filename), encoder = new TextEncoder();
      const parts = [entry.metadata, encoder.encode(rows.row + '\0'), encoder.encode(rows.saveRow + '\0')];
      const ptrs = parts.map(p => runtime._malloc(p.length));
      try {parts.forEach((p, k) => runtime.HEAPU8.set(p, ptrs[k])); runtime._boot_replay_entry(n, ...ptrs);}
      finally {ptrs.forEach(p => runtime._free(p));}
    }
  }
  decode(slot) {const entry = this.entries.get(slot); if (!entry) throw Error('Replay slot is empty'); return this.resources.request('replay-decode', entry.bytes);}
  async save(slot, body, motions = new Map()) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= 25) throw Error('Invalid native replay slot');
    const record = decodeReplayBody(body);
    const bytes = motions.size ? encodeMotionReplay(body, motions) : encodeReplay({...record, users: [replayUserBlock(0, 'TH143 Replay\r\nVersion 1.00a\r\n')]});
    const filename = `th143_${String(slot + 1).padStart(2, '0')}.${motions.size ? 'rpyx' : 'rpy'}`;
    await this.files.write('replay/' + filename, bytes);
    const previous='replay/'+filename.replace(/\.rpyx?$/,motions.size?'.rpy':'.rpyx');
    if(this.files.rows.has(previous))await this.files.remove(previous);
    this.entries.set(slot, {...record, slot, bytes, filename}); return slot;
  }
}
