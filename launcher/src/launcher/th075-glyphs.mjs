import {sha256Hex} from '../../package/package-integrity.mjs';
const deviceFonts = '"MS Gothic", "Hiragino Kaku Gothic ProN", "Noto Sans CJK JP", sans-serif';

export async function createTh075GlyphBank(signal, loadFont) {
  for (const name of ['msgothic.ttc', 'unifont.otf']) {
    signal?.throwIfAborted();
    const blob = await loadFont(name);
    if (!blob) continue;
    let cache, key;
    try {
      key = new URL('/__eagler/th075-glyphs/' + await sha256Hex(blob), location.href).href;
      cache = await globalThis.caches?.open('eagler-touhou-th075-glyphs-v1');
      const ready = await cache?.match(key);
      if (ready?.ok) {signal?.throwIfAborted();return ready.blob();}
    } catch {signal?.throwIfAborted();}
    const face = new FontFace('Th075Import-' + crypto.randomUUID(), await blob.arrayBuffer());
    try {await face.load();} catch {signal?.throwIfAborted(); continue;}
    signal?.throwIfAborted();
    document.fonts.add(face);
    try {
      const bank = await renderGlyphBank('"' + face.family + '", ' + deviceFonts, signal);
      if (cache && key) {try {await cache.put(key,new Response(bank));} catch {}}
      return bank;
    }
    finally {document.fonts.delete(face);}
  }
  return renderGlyphBank(deviceFonts, signal);
}

// GG75 holds rasterized glyphs at the five sizes used by the game.
async function renderGlyphBank(fontFamily, signal) {
  const decoder = new TextDecoder('shift_jis', {fatal: true}), glyphs = new Map();
  function include(bytes) {
    let text;
    try {text = decoder.decode(Uint8Array.from(bytes));} catch {return;}
    if ([...text].length !== 1) return;
    glyphs.set(bytes.length === 2 ? bytes[0] * 256 + bytes[1] : bytes[0], text);
  }
  for (let code = 32; code <= 255; code++) include([code]);
  for (let a = 0x81; a <= 0xfc; a++) {
    if (a >= 0xa0 && a < 0xe0) continue;
    for (let b = 0x40; b <= 0xfc; b++) include([a, b]);
  }
  const sizes = [12, 16, 20, 24, 32], entries = [...glyphs], count = entries.length * sizes.length;
  const header = new Uint8Array(12 + count * 20), view = new DataView(header.buffer);
  header.set(new TextEncoder().encode('GG75')); view.setUint32(4, 1, true); view.setUint32(8, count, true);
  const canvas = document.createElement('canvas'); canvas.lang = 'ja';
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) throw Error('Cannot render the th075 game font');
  const payloads = [];
  let pos = 12, offset = header.length;
  for (const height of sizes) {
    const cell = height * 2;
    canvas.width = cell * 8; canvas.height = cell * 8;
    ctx.font = height + 'px ' + fontFamily;
    ctx.textBaseline = 'top';
    for (let i = 0; i < entries.length; i += 64) {
      signal?.throwIfAborted();
      if (i % 512 === 0) await new Promise(resolve => setTimeout(resolve, 0));
      const batch = entries.slice(i, i + 64);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const [j, [, text]] of batch.entries()) ctx.fillText(text, j % 8 * cell + 3, Math.floor(j / 8) * cell + 3);
      const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const bitmap = new Uint8Array(batch.length * cell * cell);
      let used = 0;
      for (const [j, [code]] of batch.entries()) {
        const x0 = j % 8 * cell, y0 = Math.floor(j / 8) * cell;
        let left = cell, top = cell, right = 0, bottom = 0;
        const alpha = (y, x) => rgba[((y0 + y) * canvas.width + x0 + x) * 4 + 3];
        for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
          if (!alpha(y, x)) continue;
          left = Math.min(left,x); top = Math.min(top,y); right = Math.max(right,x+1); bottom = Math.max(bottom,y+1);
        }
        const w = Math.max(0, right-left), h = Math.max(0, bottom-top);
        for (const [k, value] of [code,height,w,h,left-3,top-3,w].entries()) view.setUint16(pos+2*k,value,true);
        view.setUint32(pos+16,offset+used,true); pos += 20;
        for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) bitmap[used++] = Math.round(alpha(y,x)*16/255);
      }
      payloads.push(bitmap.slice(0,used)); offset += used;
    }
  }
  return new Blob([header,...payloads]);
}
