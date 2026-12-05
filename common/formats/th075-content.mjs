// This DATA format contains local game inputs, never Runtime code or user saves.
export const CONTENT_SCHEMA = 'eagler-touhou/th075-content/1';
export const RESOURCE_SCHEMA = 'eagler-touhou/th075-resources/1';
export const SPLIT_SCHEMA = 'eagler-touhou/th075-multiplayer-assets/1';
export const RESOURCE_LAYOUT = 'sha256-cdb08e7492f7454f11e1af075ad1c334f18a5d3e65f1462244c692b9120dd3b9';
export const RESOURCE_COMPRESSION_OPTIONS = Object.freeze({level:1});
export const CONTENT_LAYOUT = {schema:CONTENT_SCHEMA,roots:['/fonts','/resources/base','/resources/patched','/music/catalog.bin']};
const safePath = path => typeof path === 'string' && path.length <= 240 &&
  /^\/(?:fonts\/(?:original-glyphs\.bin)|music\/catalog\.bin|resources\/(?:base|patched)\/[a-zA-Z0-9_./ -]+\.z)$/.test(path) &&
  path.split('/').slice(1).every(part => part && part !== '.' && part !== '..');

export const storyResource = path => /^\/resources\/(?:base|patched)\/data\/(?:character\/[a-z]+\/stage\d+|system\/staffroll)\.dat\.z$/i.test(path);
export const validGameplayIdentity = value => typeof value === 'string' && /^eagler-touhou\/th075-netplay\/1:[0-9a-f]{64}$/.test(value);
const hash = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
  byte => byte.toString(16).padStart(2, '0')).join('');

export function resourceFileName(file) {
  if (!file || !/^[a-f0-9]{64}$/.test(file.sha256)) throw Error('Invalid th075 resource hash');
  const suffix = file.path?.endsWith('.z') ? '.z' : file.path?.endsWith('.ogg') ? '.ogg' : '.bin';
  return file.sha256 + suffix;
}

/** A full resource catalogue, shared by retail conversion and publication. */
export function validateResourceIndex(index) {
  if (index?.schema !== RESOURCE_SCHEMA || !validGameplayIdentity(index.gameplayIdentity) ||
      !Array.isArray(index.files) || !index.files.length || index.files.length > 4096)
    throw Error('Invalid th075 resource index');
  const paths = new Set();
  const files = index.files.map(file => {
    const music = typeof file?.path === 'string' && file.path.length <= 240 && /^\/music\/[a-z0-9_]+\.ogg$/.test(file.path);
    if (!file || (!music && (!safePath(file.path) || file.path.startsWith('/fonts/'))) || paths.has(file.path) ||
        !Number.isSafeInteger(file.bytes) || file.bytes <= 0 || file.bytes > 128*1024*1024 ||
        typeof file.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(file.sha256)) throw Error('Invalid th075 resource entry');
    if (file.path.endsWith('.z') && (file.bytes < 5 || !Number.isSafeInteger(file.rawBytes) || file.rawBytes <= 0 ||
        file.rawBytes > 128*1024*1024 || typeof file.rawSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(file.rawSha256)))
      throw Error('Missing th075 original resource identity');
    paths.add(file.path);
    return Object.freeze({path:file.path,bytes:file.bytes,sha256:file.sha256,
      ...(file.path.endsWith('.z') ? {rawBytes:file.rawBytes,rawSha256:file.rawSha256} : {})});
  });
  if (!paths.has('/music/catalog.bin')) throw Error('Incomplete th075 resource index');
  files.sort((a,b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  return Object.freeze({schema:RESOURCE_SCHEMA,gameplayIdentity:index.gameplayIdentity,files:Object.freeze(files)});
}

// Compare the original game bytes. The user's font and the compressor used
// to store a resource can differ between a retail import and a download node.
export async function gameplayIdentity(paths, read) {
  const entries = [];
  for (const path of paths.filter(path => path.startsWith('/resources/') && !storyResource(path)).sort()) {
    const packed = await read(path);
    if (packed.byteLength < 5) throw Error('Invalid TH075 compressed resource: ' + path);
    const size = new DataView(packed.buffer, packed.byteOffset, 4).getUint32(0, true);
    if (!size || size > 128 * 1024 * 1024) throw Error('Invalid TH075 resource length: ' + path);
    const raw = new Uint8Array(size);
    const reader = new Blob([packed.subarray(4)]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
    let offset = 0;
    try {
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        if (offset + value.length > size) throw Error('Oversized TH075 resource: ' + path);
        raw.set(value, offset); offset += value.length;
      }
    } finally {await reader.cancel().catch(() => {}); reader.releaseLock();}
    if (offset !== size) throw Error('Truncated TH075 resource: ' + path);
    entries.push([path, await hash(raw)]);
  }
  return gameplayIdentityFromEntries(entries);
}

export async function gameplayIdentityFromEntries(entries) {
  const sorted = [...entries].sort((a,b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  return 'eagler-touhou/th075-netplay/1:' + await hash(new TextEncoder().encode(JSON.stringify(sorted)));
}

export function parseContentBundle(buffer) {
  // The Launcher supplies this object from its own Window realm.
  if (Object.prototype.toString.call(buffer) !== '[object ArrayBuffer]' || buffer.byteLength < 12 || buffer.byteLength > 512*1024*1024) throw Error('Invalid TH075 DATA size');
  const bytes = new Uint8Array(buffer);
  return contentBundle(bytes, bytes.length, async (start,end) => bytes.slice(start,end));
}

/** Read a local package by Blob slices, without copying the complete archive. */
export async function openContentBundle(input) {
  if (Object.prototype.toString.call(input) === '[object ArrayBuffer]') return parseContentBundle(input);
  const total = input?.size;
  if (!Number.isSafeInteger(total) || total < 12 || total > 512*1024*1024 || typeof input.slice !== 'function') throw Error('Invalid TH075 DATA size');
  const header = await input.slice(0,12).arrayBuffer(), length = new DataView(header).getUint32(8,true);
  if (length > 1024*1024 || 12+length > total) throw Error('Invalid TH075 DATA index');
  return contentBundle(new Uint8Array(await input.slice(0,12+length).arrayBuffer()), total,
    async (start,end) => new Uint8Array(await input.slice(start,end).arrayBuffer()));
}

function contentBundle(bytes, total, readRange) {
  const decoder = new TextDecoder('utf-8',{fatal:true});
  if (decoder.decode(bytes.subarray(0,8)) !== 'E75DATA1') throw Error('Invalid TH075 DATA header');
  const length = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(8,true), start = 12+length;
  if (length > 1024*1024 || start > bytes.length) throw Error('Invalid TH075 DATA index');
  const table = JSON.parse(decoder.decode(bytes.subarray(12,start)));
  if (table.schema !== CONTENT_SCHEMA || !Array.isArray(table.files) || table.files.length > 4096) throw Error('Invalid TH075 DATA schema');
  const entries = new Map(); let end = 0;
  for (const file of table.files) {
    if (!safePath(file.path) || entries.has(file.path) || !Number.isSafeInteger(file.offset) || file.offset !== end ||
        !Number.isSafeInteger(file.bytes) || file.bytes <= 0 || file.bytes > 128*1024*1024 ||
        start+file.offset+file.bytes > total || !/^[a-f0-9]{64}$/.test(file.sha256)) throw Error('Invalid TH075 DATA entry');
    entries.set(file.path,file); end += file.bytes;
  }
  if (start+end !== total || !entries.has('/music/catalog.bin')) throw Error('Incomplete TH075 DATA');
  return {identity:JSON.stringify(table.files.map(f=>[f.path,f.bytes,f.sha256])),gameplayIdentity:validGameplayIdentity(table.gameplayIdentity)?table.gameplayIdentity:undefined,paths:[...entries.keys()], async read(path) {
    const file = entries.get(path); if (!file) throw Error('TH075 DATA path is not declared: '+path);
    const value = await readRange(start+file.offset,start+file.offset+file.bytes);
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',value)),x=>x.toString(16).padStart(2,'0')).join('');
    if (hash !== file.sha256) throw Error('Corrupt TH075 DATA resource: '+path);
    return value;
  }};
}
