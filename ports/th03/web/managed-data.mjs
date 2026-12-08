import {replayPatchPath,stripReplayPatchLetters} from './native-text-assets.mjs';
export const DATA_SCHEMA = 'eagler-touhou/pc98-content/1';
export const DATA_MAGIC = 'EPC98PK1';
export const obsoleteGlyphAsset = path => /^native-th03\/(?:FONT\.ROM|PODDUI\/(?:T3UFN001|T3CSP001-ES-TEST)\.BIN)$/i.test(path) || /\.t3sb$/i.test(path);
export async function readNativeAsset(content,path) {
  const response = await content.fetch(path);
  if(!response.ok) throw Error('缺少游戏资源：'+path);
  const bytes = new Uint8Array(await response.arrayBuffer());
  return path === replayPatchPath ? stripReplayPatchLetters(bytes) : bytes;
}
let nativeFont, nativeEncoding, nativeMenuFont;
export function loadNativeFont() {
  return nativeFont ??= fetch(new URL('./fonts/game.otf', import.meta.url)).then(async response => {
    if (!response.ok) throw Error('TH03 Runtime is missing Unifont');
    const bytes = await response.arrayBuffer();
    const face = await new FontFace('TH03Runtime', bytes).load();
    document.fonts.add(face);
    return bytes;
  });
}
export async function installNativeFont(fs) {
  fs.mkdirTree('/content/PODDUI');
  const [font,encoding,menuFont] = await Promise.all([loadNativeFont(), nativeEncoding ??=
    fetch(new URL('./fonts/cp932.bin', import.meta.url)).then(response => {
      if (!response.ok) throw Error('TH03 Runtime is missing its CP932 map');
      return response.arrayBuffer();
    }), nativeMenuFont ??= fetch(new URL('./fonts/menu.ttf', import.meta.url)).then(response => {
      if (!response.ok) throw Error('TH03 Runtime is missing its menu outline font');
      return response.arrayBuffer();
    })]);
  fs.writeFile('/content/PODDUI/unifont.otf', new Uint8Array(font));
  fs.writeFile('/content/PODDUI/cp932.bin', new Uint8Array(encoding));
  fs.writeFile('/content/PODDUI/menu.ttf', new Uint8Array(menuFont));
}
export const DATA_LAYOUT_SPEC = Object.freeze({schema: DATA_SCHEMA, magic: DATA_MAGIC, header: 'magic8+manifestBytesLE32+utf8JSON', files: 'relative-path+offset+bytes+sha256', contentRoot: 'native-th03/', engine: 'th03-classic/1'});
const text = new TextDecoder('utf-8', {fatal: true});
const digest = async blob => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map(n => n.toString(16).padStart(2, '0')).join('');
export function contentPath(path) {
  if (typeof path !== 'string' || !path || /[\\:\0?#]/.test(path) || path.split('/').some(part => !part || part === '.' || part === '..')) throw Error('游戏资源路径无效');
  return path;
}
const mime = path => path.endsWith('.json') ? 'application/json' : /\.(ogg|opus)$/.test(path) ? 'audio/ogg' : path.endsWith('.wav') ? 'audio/wav' : path.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream';
export class ManagedContent {
  static async open(value, game = 'th03') {
    const blob = new Blob([value]);
    if (blob.size < 14 || blob.size > 1024 * 1024 * 1024) throw Error('游戏资源包大小无效');
    const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    const size = new DataView(header.buffer).getUint32(8, true), base = 12 + size;
    if (text.decode(header.subarray(0, 8)) !== DATA_MAGIC || size < 2 || size > 4 * 1024 * 1024 || base > blob.size) throw Error('不是 PC-98 接入资源包');
    const manifest = JSON.parse(text.decode(await blob.slice(12, base).arrayBuffer()));
    if (manifest.schema !== DATA_SCHEMA || manifest.game !== game || !Array.isArray(manifest.files) || !manifest.files.length || manifest.files.length > 10000) throw Error('游戏资源包身份无效');
    const files = new Map(); let end = 0;
    for (const item of manifest.files) {
      const path = contentPath(item.path);
      if (files.has(path) || item.offset !== end || !Number.isSafeInteger(item.bytes) || item.bytes <= 0 || !/^[a-f0-9]{64}$/.test(item.sha256) || base + end + item.bytes > blob.size) throw Error('游戏资源包条目无效');
      files.set(path, item); end += item.bytes;
    }
    if (base + end !== blob.size) throw Error('游戏资源包长度无效');
    return new ManagedContent(blob.slice(base), [...files], game);
  }
  constructor(blob, entries, game) { this.blob = blob; this.files = new Map(entries); this.game = game; this.verified = new Map(); this.optional = new Map(); }
  async addResources(resources) {
    if(!Array.isArray(resources))throw Error('音乐资源无效');
    for(const item of resources){
      if(!item||!(/^\/bgm\/akyu\/\d{2}\.ogg$/.test(item.path)||/^\/pc98\/(?:disks\.json|disk-blocks\/[a-f0-9]{64}\.gz)$/.test(item.path))||typeof item.url!=='string'||!item.url.startsWith('blob:')||!Number.isSafeInteger(item.bytes)||item.bytes<=0||!/^[a-f0-9]{64}$/i.test(item.sha256||''))throw Error('音乐资源无效');
      const response=await fetch(item.url);if(!response.ok)throw Error('音乐资源读取失败');
      const blob=await response.blob();if(blob.size!==item.bytes||await digest(blob)!==item.sha256.toLowerCase())throw Error('音乐资源校验失败');
      this.optional.set(item.path.slice(1),blob);
    }
  }
  async fetch(path) {
    const item = this.files.get(contentPath(path));
    if (!item) return new Response('Resource is not installed', {status: 404});
    const blob = this.blob.slice(item.offset, item.offset + item.bytes, mime(path));
    if (!this.verified.has(path)) {
      const check = digest(blob).then(hash => { if (hash !== item.sha256) throw Error('游戏资源校验失败：' + path); });
      this.verified.set(path, check);
    }
    await this.verified.get(path);
    return new Response(blob, {headers: {'Content-Type': mime(path), 'Content-Length': String(blob.size)}});
  }
  install(environment, base) {
    const nativeFetch = environment.fetch.bind(environment), root = new URL(base), content = this;
    environment.__eaglerPC98Content = this;
    environment.fetch = async (input, init) => {
      // The child iframe receives this method from its parent. URL/Request
      // instances cross realms, so instanceof URL would miss valid assets.
      const source = typeof input === 'string' ? input : typeof input?.url === 'string' ? input.url : input?.href;
      const url = new URL(source, environment.location.href);
      if (url.origin === root.origin && url.pathname.startsWith(root.pathname)) {
        const path = decodeURIComponent(url.pathname.slice(root.pathname.length));
        // This encoding table is part of the verified Runtime, not retail DATA.
        if (path === 'fonts/cp932.bin') return nativeFetch(input, init);
        if (content.optional.has(path)) return new Response(content.optional.get(path), {headers:{'Content-Type':mime(path)}});
        if (content.files.has(path)) {
          if ((init?.method ?? input.method ?? 'GET').toUpperCase() !== 'GET') throw Error('游戏资源为只读');
          const signal = init?.signal ?? input.signal; signal?.throwIfAborted();
          const response = await content.fetch(path); signal?.throwIfAborted(); return response;
        }
        // Never fall back to a server copy of missing game data.
        if (/\.(?:hdi|gz|exe|com|dat|bin|bmp|png|svg|woff2?|ogg|opus|wav|mid)$/i.test(path)) return new Response('Resource is not installed', {status: 404});
      }
      return nativeFetch(input, init);
    };
  }
}
