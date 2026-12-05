import {sha256Hex} from '../../package/package-integrity.mjs';
import {zlibSync} from 'fflate';
import {RESOURCE_SCHEMA, RESOURCE_COMPRESSION_OPTIONS, validateResourceIndex, gameplayIdentityFromEntries, storyResource} from '../../lib/contracts/th075-content.mjs';

export async function compressTh075Resource(input, signal) {
  signal?.throwIfAborted();
  const raw = new Uint8Array(await input.arrayBuffer());
  const sha256 = await sha256Hex(raw);
  signal?.throwIfAborted();
  return {blob:new Blob([zlibSync(raw,RESOURCE_COMPRESSION_OPTIONS)]),sha256};
}

/** Canonicalize a legacy zlib entry without keeping the entire archive in memory. */
export async function normalizeTh075Resource(packed, {signal,compressResource=compressTh075Resource} = {}) {
  if (packed.length < 5) throw Error('Truncated th075 resource');
  const size = new DataView(packed.buffer,packed.byteOffset,4).getUint32(0,true);
  if (!size || size > 128*1024*1024) throw Error('Invalid th075 resource size');
  const raw = new Uint8Array(size), reader = new Blob([packed.subarray(4)]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  let offset=0;
  try {
    for (;;) {
      signal?.throwIfAborted();
      const {done,value}=await reader.read();if(done)break;
      if (offset+value.length>size) throw Error('Oversized th075 resource');
      raw.set(value,offset);offset+=value.length;
    }
  } finally {await reader.cancel().catch(()=>{});reader.releaseLock();}
  if (offset!==size) throw Error('Truncated th075 resource');
  const result=await compressResource(new Blob([raw]),signal);
  return {blob:new Blob([word(size),result.blob]),rawBytes:size,rawSha256:result.sha256};
}

export function th075Directory(bytes, archiveSize) {
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = header.getUint16(0, true), end = 2 + count * 108;
  if (!count || count > 4096 || bytes.length < end) throw Error('Invalid th075 archive directory');
  const table = Uint8Array.from(bytes.subarray(2, end)), view = new DataView(table.buffer);
  for (let i = 0, key = 100, step = 100; i < table.length; i++) {
    table[i] ^= key; key = (key + step) & 255; step = (step + 77) & 255;
  }
  const entries = new Map(), decoder = new TextDecoder('shift_jis', {fatal: true});
  for (let pos = 0; pos < table.length; pos += 108) {
    const field = table.subarray(pos, pos + 100), terminator = field.indexOf(0);
    if (terminator < 1) throw Error('Invalid th075 resource name');
    const name = decoder.decode(field.subarray(0, terminator)).replaceAll('\\', '/');
    const size = view.getUint32(pos + 100, true), offset = view.getUint32(pos + 104, true);
    if (!/^[\w./ -]+$/.test(name) || name.split('/').some(s => !s || s === '.' || s === '..') || entries.has(name) ||
        !size || size > 128 * 1024 * 1024 || offset < end || offset + size > archiveSize) throw Error('Invalid th075 resource: ' + name);
    entries.set(name, {offset, size});
  }
  return entries;
}

async function directory(blob, marker) {
  const count = new DataView(await blob.slice(0, 2).arrayBuffer()).getUint16(0, true);
  if (!count || count > 4096) throw Error('Invalid th075 archive');
  const index = th075Directory(new Uint8Array(await blob.slice(0, 2 + count * 108).arrayBuffer()), blob.size);
  if (!index.has(marker)) throw Error('Wrong th075 archive: missing ' + marker);
  return index;
}

// v1.11 cue IDs and loop sample positions from th075bgm.dat. The native mixer
// needs this small index even for a DATA-only import that adds music later.
const cues = [
  [0,91954,3694239],[10,279805,3166354],[20,441094,6125045],[1,138579,2750829],[11,27195,2887736],
  [2,53873,4485357],[12,76604,3757993],[3,137784,5224681],[13,107224,2815747],[4,121375,4520878],
  [14,575918,3851093],[5,123857,3078169],[15,638568,3785189],[6,1036260,3152834],[7,530071,2412022],
  [8,264508,6478338],[9,154597,8615271],[40,302368,4186967],[41,0,3685874],[51,45376,1456556],
  [52,306970,797620],[53,172538,2525030],[54,135546,3310399],[56,28226,948950],[57,151283,1328651],
  [58,69379,1719241],[59,46791,1587755],[60,69502,1581780],[61,157221,1764973],[62,159330,1852815],
  [63,128210,2112805],[65,176934,1588177],[67,77223,1841301],[68,132192,2249057],
];
function word(value) {const b = new DataView(new ArrayBuffer(4)); b.setUint32(0, value, true); return b.buffer;}

export async function th075MusicTracks(blob) {
  const entries = await directory(blob, 'wave/bgm/sys00_op.wav');
  const tracks = new Map();
  for (const [cue, , end] of cues) {
    const name = cue === 40 ? 'sys00_op' : cue === 41 ? 'sys99_ed' : cue < 30
      ? String(cue % 10).padStart(2, '0') + 'abc'[Math.floor(cue / 10)] : String(cue);
    const entry = entries.get('wave/bgm/' + name + '.wav');
    if (!entry) throw Error('Missing th075 music: ' + name);
    const wav = blob.slice(entry.offset, entry.offset + entry.size);
    const h = new DataView(await wav.slice(0, 44).arrayBuffer());
    if (h.getUint32(0) !== 0x52494646 || h.getUint32(8) !== 0x57415645 || h.getUint32(12) !== 0x666d7420 ||
        h.getUint32(16,true) !== 16 || h.getUint16(20,true) !== 1 || h.getUint16(22,true) !== 2 ||
        h.getUint32(24,true) !== 44100 || h.getUint16(34,true) !== 16 || h.getUint32(36) !== 0x64617461 ||
        h.getUint32(40,true) < end * 4 || wav.size < 44 + h.getUint32(40,true)) throw Error('Unsupported th075 waveform: ' + name);
    tracks.set(name + '.ogg', {pcm: wav.slice(44, 44 + end * 4)});
  }
  return tracks;
}

/** Emit independent resources with backpressure; no outer DATA is required. */
export async function th075Resources(base, patch, {signal, onProgress, compressResource, onResource, reuseResource} = {}) {
  const files = [], payloads = new Map();
  async function add(path, blob) {
    signal?.throwIfAborted();
    const file = {path, bytes: blob.size, sha256: await sha256Hex(blob)};
    files.push(file);
    return file;
  }
  const editions = [
    ['base', base, await directory(base, 'data/system/title.dat')],
    ['patched', patch, await directory(patch, 'data/character/meiling/meiling.pat')],
  ];
  const catalog = new Blob(cues.flatMap(([id, start, end]) => [id,start,end,Number(start > 0)].map(word)));
  const catalogFile = await add('/music/catalog.bin', catalog);
  if (onResource) await onResource(Object.freeze(catalogFile), catalog);
  else payloads.set(catalogFile.path, catalog);
  const total = editions.reduce((sum, [, , index]) => sum + index.size, 0);
  let completed = 0;
  const identities = [];
  for (const [edition, archive, index] of editions) {
    for (const [name, {offset: start, size}] of index) {
      signal?.throwIfAborted();
      const input = archive.slice(start, start + size), path = '/resources/' + edition + '/' + name + '.z';
      let result;
      if(reuseResource){
        const sha256=await sha256Hex(input),cached=await reuseResource(path,sha256,size);
        if(cached)result={blob:cached.slice(4),sha256};
      }
      result ||= await (compressResource || compressTh075Resource)(input, signal);
      const packed = new Blob([word(size), result.blob]);
      const file = await add(path, packed);
      file.rawBytes = size; file.rawSha256 = result.sha256;
      if (!/^[a-f0-9]{64}$/.test(file.rawSha256)) throw Error('Invalid th075 original resource identity');
      signal?.throwIfAborted();
      if (onResource) await onResource(Object.freeze(file), packed);
      else payloads.set(path, packed);
      if (!storyResource(path)) identities.push([path,result.sha256]);
      onProgress?.({completed: ++completed, total});
    }
  }
  const index = validateResourceIndex({schema:RESOURCE_SCHEMA,files,gameplayIdentity:await gameplayIdentityFromEntries(identities)});
  return {index,payloads};
}
