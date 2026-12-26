/** Native TH04 archives used by the managed package and local imports. */
export const REQUIRED = Object.freeze(['東方幻想.郷', '幻想郷ED.DAT']);
export const OPTIONAL = Object.freeze(['MIKO.CFG', 'GENSOU.SCR']);
const names = [...REQUIRED, ...OPTIONAL];
const cacheName = 'eagler-th04-assets-v1';
const maxSize = 32 * 1024 * 1024;

export function assetPath(name) {
    const canonical = names.find(n => n === name.normalize('NFC').toUpperCase());
    if (!canonical) throw Error('不支持的资源文件：' + name);
    return canonical;
}

// Check the PF directory before replacing a known-good cache. No asset data is
// unpacked to disk. See gameLib/th5DatFile/th5DatFile.cpp.
function checkAsset(name, bytes) {
    function invalid() { throw Error('文件不完整或格式不正确：' + name); }
    if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > maxSize) invalid();
    if (name === 'MIKO.CFG') {
        if (bytes.length !== 10 || (bytes.slice(0, 6).reduce((a, b) => a + b, 0) & 255) !== bytes[9]) invalid();
        return;
    }
    if (name === 'GENSOU.SCR') {
        if (bytes.length !== 1960) invalid();
        return;
    }
    if (bytes.length < 48) invalid();
    const size = bytes[0] | bytes[1] << 8;
    if (!size || size % 32 || 16 + size > bytes.length) invalid();
    const table = bytes.slice(16, 16 + size);
    let key = bytes[6];
    for (let i = 0; i < size; i++) {
        table[i] ^= key;
        key = (key - table[i]) & 255;
    }
    const directory = new DataView(table.buffer, table.byteOffset, size);
    const marker = name === REQUIRED[0] ? 'ST00.BB' : '_ED000.TXT';
    let found = false;
    for (let i = 0; i < size && table[i]; i += 32) {
        const end = table.subarray(i + 3, i + 16).indexOf(0);
        if (end <= 0) invalid();
        const entry = String.fromCharCode(...table.subarray(i + 3, i + 3 + end));
        const offset = directory.getUint32(i + 20, true);
        const length = directory.getUint16(i + 16, true);
        if (offset < 16 + size || offset + length > bytes.length) invalid();
        if (entry === marker) found = true;
        // The native RLE decoder reserves 2,000,000 bytes per member.
        if (directory.getUint16(i, true) === 0x9595) {
            let previous = -1, decoded = 0;
            for (let j = offset; j < offset + length; j++) {
                const value = bytes[j] ^ table[i + 2];
                if (previous === value && j + 1 < offset + length) {
                    decoded += 1 + (bytes[++j] ^ table[i + 2]);
                } else decoded++;
                previous = value;
                if (decoded > 2000000) invalid();
            }
        }
    }
    if (!found) invalid();
}

function cache(mode, run) {
    return new Promise((resolve, reject) => {
        const open = indexedDB.open(cacheName, 1);
        open.onupgradeneeded = () => open.result.createObjectStore('files');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            const db = open.result;
            try {
                const tx = db.transaction('files', mode);
                tx.onabort = () => reject(tx.error ?? Error('资源缓存失败'));
                const result = run(tx.objectStore('files'));
                tx.oncomplete = () => resolve(result);
            } catch (error) { reject(error); }
            finally { db.close(); }
        };
    });
}

export async function loadAssets() {
    const files = await cache('readonly', store => {
        const result = new Map();
        for (const name of names) {
            const req = store.get(name);
            req.onsuccess = () => { if (req.result) result.set(name, req.result); };
        }
        return result;
    });
    return files;
}

export async function importAssets(selection) {
    const pending = new Map();
    for (const file of selection) {
        if (!names.includes(file.name.normalize('NFC').toUpperCase())) continue;
        const name = assetPath(file.name);
        if (pending.has(name)) throw Error('重复选择：' + name);
        if (file.size > maxSize) throw Error('资源过大：' + name);
        const bytes = new Uint8Array(await file.arrayBuffer());
        checkAsset(name, bytes);
        pending.set(name, bytes);
    }
    if (!pending.size) throw Error('请选择 TH04 的原版资源文件');
    await cache('readwrite', store => {
        for (const [name, bytes] of pending) store.put(bytes, name);
    });
    return loadAssets();
}

export const clearAssets = () => cache('readwrite', store => { store.clear(); });

export function installAssets(module, files, saveRoot) {
    for (const name of REQUIRED) if (!files.has(name)) throw Error('缺少 ' + name);
    const fs = module.FS;
    fs.mkdirTree('/data');
    for (const [name, bytes] of files) {
        const path = assetPath(name);
        checkAsset(path, bytes);
        fs.writeFile('/data/' + path, bytes);
    }
    if (saveRoot) {
        const saved = fs.readdir(saveRoot);
        for (const name of OPTIONAL) {
            if (files.has(name) || !saved.includes(name)) continue;
            const bytes = fs.readFile(saveRoot + '/' + name);
            try { checkAsset(name, bytes); } catch { continue; }
            fs.writeFile('/data/' + name, bytes);
        }
    }
    fs.chdir('/data');
}

// Optional launcher transport. Local play always consumes the raw files.
export const DATA_MAGIC='UTH04PK1';
export const DATA_SCHEMA='eagler-touhou/uth04-content/1';
export const DATA_LAYOUT_SPEC=Object.freeze({
    files: REQUIRED.map(name=>({filename:'/data/'+name})),
});
export async function digest(bytes) {
    const sha=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(sha),v=>v.toString(16).padStart(2,'0')).join('');
}
export async function encodeContent(files) {
    const entries=[], bodies=[], seen=new Set();
    let offset=0;
    for(const [name,data] of files) {
        const path=assetPath(name), bytes=new Uint8Array(data);
        if(seen.has(path)) throw Error('Duplicate asset '+path);
        seen.add(path);
        checkAsset(path,bytes);
        entries.push({path,offset,bytes:bytes.length,sha256:await digest(bytes)});
        bodies.push(bytes);
        offset+=bytes.length;
    }
    if(!REQUIRED.every(n=>seen.has(n)))throw Error('Missing TH04 content');
    const enc=new TextEncoder();
    const header=enc.encode(JSON.stringify({schema:DATA_SCHEMA,game:'th04',files:entries}));
    const result=new Uint8Array(12+header.length+offset);
    result.set(enc.encode(DATA_MAGIC));
    new DataView(result.buffer).setUint32(8,header.length,true);
    result.set(header,12);
    for(const [i,data] of bodies.entries())result.set(data,12+header.length+entries[i].offset);
    return result;
}
export async function decodeContent(value) {
    const bytes=new Uint8Array(value), decoder=new TextDecoder();
    const invalid=()=>{throw Error('Invalid TH04 content container');};
    if(bytes.length<14 || decoder.decode(bytes.subarray(0,8))!==DATA_MAGIC)invalid();
    const base=12+new DataView(bytes.buffer).getUint32(8,true);
    if(base>65536 || base>bytes.length)invalid();
    const header=JSON.parse(decoder.decode(bytes.subarray(12,base)));
    if(header.game!=='th04'||header.schema!==DATA_SCHEMA||!Array.isArray(header.files)||header.files.length>names.length)invalid();
    let offset=0;
    const result=new Map();
    for(const file of header.files) {
        const path=assetPath(file.path);
        if(result.has(path)||file.offset!==offset||!Number.isSafeInteger(file.bytes)||
           file.bytes<=0||file.bytes>maxSize||base+offset+file.bytes>bytes.length)invalid();
        const data=bytes.slice(base+offset,base+offset+file.bytes);
        if(await digest(data)!==file.sha256)invalid();
        checkAsset(path,data);
        result.set(path,data);
        offset+=file.bytes;
    }
    if(base+offset!==bytes.length || !REQUIRED.every(n=>result.has(n)))invalid();
    return result;
}
