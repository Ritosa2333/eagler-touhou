import {validGameplayIdentity} from './content-bundle.mjs';
export const SPLIT_SCHEMA = 'eagler-touhou/th075-multiplayer-assets/1';
const sha256 = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
  byte => byte.toString(16).padStart(2, '0')).join('');
const validPath = path => typeof path === 'string' && path.length <= 240 &&
  /^\/(?:fonts\/original-glyphs\.bin|music\/(?:catalog\.bin|[a-z0-9_]+\.ogg)|resources\/(?:base|patched)\/[a-zA-Z0-9_./ -]+\.z)$/.test(path) &&
  path.split('/').slice(1).every(part => part && part !== '.' && part !== '..');

export async function openSplitContent(indexUrl, indexHash, fetchAsset = fetch, onProgress) {
  const url = new URL(indexUrl);
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.hash ||
      !/^[a-f0-9]{64}$/.test(indexHash) || !url.pathname.endsWith('/' + indexHash + '.json'))
    throw Error('Invalid TH075 multiplayer asset index');
  async function fetchVerified(location, hash, limit, expected, signal, label) {
    const started = performance.now();
    const controller = new AbortController();
    let timer;
    const touch = () => {clearTimeout(timer);timer=setTimeout(()=>controller.abort(Error('TH075 asset download stalled: '+label)),30_000);};
    const abort = () => controller.abort(signal.reason);
    if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
    touch();
    try {
    const report = (loaded, total, phase) => onProgress?.({label, loaded, total, phase,
      speed: loaded / Math.max(.1, (performance.now() - started) / 1000)});
    report(0, expected, 'requesting');
    // Keep the authorized index at its exact URL. Public, content-addressed
    // blobs may be redirected to a download host; verify their bytes either way.
    const response = await fetchAsset(location, {
      cache: 'force-cache', credentials: 'same-origin', redirect: expected === undefined ? 'error' : 'follow', signal:controller.signal,
    });
    touch();
    if (!response.ok) throw Error('TH075 asset HTTP ' + response.status);
    if (Number(response.headers.get('Content-Length')) > limit) throw Error('Invalid TH075 asset size');
    let bytes;
    if (expected && response.body) {
      const result = new Uint8Array(expected), reader = response.body.getReader();
      let loaded = 0, last = 0;
      try {
        while (true) {
          const {done,value} = await reader.read();
          if (done) break;
          touch();
          if (loaded + value.length > expected) throw Error('Invalid TH075 asset size');
          result.set(value, loaded); loaded += value.length;
          if (performance.now() - last >= 100) {report(loaded, expected, 'receiving'); last = performance.now();}
        }
      } finally {await reader.cancel().catch(() => {}); reader.releaseLock();}
      if (loaded !== expected) throw Error('Truncated TH075 asset');
      bytes = result.buffer;
    } else bytes = await response.arrayBuffer();
    if (!bytes.byteLength || bytes.byteLength > limit || (expected && bytes.byteLength !== expected) ||
        await sha256(bytes) !== hash) throw Error('Corrupt TH075 multiplayer asset');
    report(bytes.byteLength, bytes.byteLength, 'complete');
    return bytes;
    } finally {clearTimeout(timer);signal?.removeEventListener('abort',abort);}
  }

  const index = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(
    await fetchVerified(url, indexHash, 1024 * 1024, undefined, undefined, 'th075')));
  if (index.schema !== SPLIT_SCHEMA || !Array.isArray(index.files) || index.files.length > 4096)
    throw Error('Invalid TH075 multiplayer asset schema');
  if (!validGameplayIdentity(index.gameplayIdentity)) throw Error('TH075 multiplayer asset index is missing its gameplay identity');
  const files = new Map(), pending = new Map();
  for (const file of index.files) {
    if (!file || !validPath(file.path) || files.has(file.path) ||
        !/^[a-f0-9]{64}$/.test(file.sha256) || !Number.isSafeInteger(file.bytes) ||
        file.bytes <= 0 || file.bytes > 128 * 1024 * 1024)
      throw Error('Invalid TH075 multiplayer asset file');
    files.set(file.path, file);
  }
  if (!files.has('/fonts/original-glyphs.bin') || !files.has('/music/catalog.bin'))
    throw Error('Incomplete TH075 multiplayer asset index');
  return {
    gameplayIdentity: index.gameplayIdentity,
    identity: SPLIT_SCHEMA + ':' + indexHash,
    paths: [...files.keys()],
    async read(path, signal) {
      const file = files.get(path);
      if (!file) throw Error('TH075 DATA path is not declared: ' + path);
      const key = file.sha256 + ':' + file.bytes;
      let request = pending.get(key);
      if (!request) {
        request = fetchVerified(new URL(file.sha256 + '.bin', url), file.sha256, file.bytes, file.bytes, signal, path)
          .finally(() => pending.delete(key));
        pending.set(key, request);
      }
      return new Uint8Array(await request);
    },
  };
}
