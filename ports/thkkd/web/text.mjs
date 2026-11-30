// 常驻单字形图集与文本宽度测量；消除逐串 Canvas 分配、JSON.stringify 与 getImageData 回读。
const family = '"Microsoft YaHei","Noto Sans CJK SC","PingFang SC",Arial,"Thkkd Unifont",sans-serif';
export const defaultFont = () => ({ size: 16, weight: 400, edge: 0, antialias: false, italic: false });
export function fontStyle(args) {
  const signed = value => value | 0, type = signed(args[2]), thick = signed(args[1]);
  return {
    size: Math.max(1, signed(args[0])),
    weight: thick <= 4 ? 400 : Math.min(900, thick * 100),
    edge: type & 1 ? Math.max(1, signed(args[4])) : 0,
    antialias: type >= 2,
    italic: !!args[5],
  };
}

const ATLAS_SIZE = 2048;
const ATLAS_PAD = 1;

export class TextRenderer {
  constructor() {
    this.measureCanvas = document.createElement('canvas');
    this.measureContext = this.measureCanvas.getContext('2d', { willReadFrequently: true });
    this.glyphScratch = document.createElement('canvas');
    this.glyphScratch.width = 128;
    this.glyphScratch.height = 128;
    this.glyphCtx = this.glyphScratch.getContext('2d', { willReadFrequently: true });
    this.styles = new Map();
    this.atlasX = ATLAS_PAD;
    this.atlasY = ATLAS_PAD;
    this.atlasRowH = 0;
    this.atlasTexture = null;
    this.gl = null;
    this.decoder = new TextDecoder('utf-8');
    // Pre-allocated typed buffer for emitted glyph instances (52 bytes = 13 uint32/float32 each).
    this.glyphCapacity = 1024;
    this.glyphBuffer = new ArrayBuffer(this.glyphCapacity * 52);
    this.glyphF32 = new Float32Array(this.glyphBuffer);
    this.glyphU32 = new Uint32Array(this.glyphBuffer);
  }

  attachGL(gl) {
    if (this.gl === gl && this.atlasTexture) return;
    this.gl = gl;
    this.resetAtlas();
  }

  resetAtlas() {
    const gl = this.gl;
    if (!gl) return;
    if (this.atlasTexture) gl.deleteTexture(this.atlasTexture);
    this.atlasTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTexture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, ATLAS_SIZE, ATLAS_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.atlasX = ATLAS_PAD;
    this.atlasY = ATLAS_PAD;
    this.atlasRowH = 0;
    for (const bucket of this.styles.values()) {
      for (const g of bucket.glyphs.values()) g.packed = false;
    }
  }

  destroy() {
    if (this.gl && this.atlasTexture) this.gl.deleteTexture(this.atlasTexture);
    this.atlasTexture = null;
    this.gl = null;
    this.styles.clear();
  }

  styleBucket(style, size) {
    const s = style || defaultFont();
    const key = `${size}|${s.weight}|${s.edge}|${s.antialias ? 1 : 0}|${s.italic ? 1 : 0}`;
    let bucket = this.styles.get(key);
    if (!bucket) {
      const fontCss = `${s.italic ? 'italic ' : ''}${s.weight} ${size}px ${family}`;
      const ctx = this.measureContext;
      ctx.font = fontCss;
      ctx.textBaseline = 'alphabetic';
      const descent = Math.ceil(ctx.measureText('Mg国').fontBoundingBoxDescent || size / 3);
      bucket = { size, edge: s.edge || 0, antialias: !!s.antialias, fontCss, descent, glyphs: new Map() };
      this.styles.set(key, bucket);
    }
    return bucket;
  }

  measureGlyph(bucket, ch) {
    let entry = bucket.glyphs.get(ch);
    if (!entry) {
      const ctx = this.measureContext;
      ctx.font = bucket.fontCss;
      ctx.textBaseline = 'alphabetic';
      const advance = Math.round(ctx.measureText(ch).width) + bucket.edge * 2;
      entry = { advance, packed: false, fill: null, stroke: null };
      bucket.glyphs.set(ch, entry);
    }
    return entry;
  }

  width(text, style, size) {
    const bucket = this.styleBucket(style, size);
    const parts = String(text).split('\n');
    let maxW = 1;
    for (let li = 0; li < parts.length; li++) {
      let w = 0;
      for (const ch of parts[li]) w += this.measureGlyph(bucket, ch).advance;
      if (w > maxW) maxW = w;
    }
    return maxW;
  }

  layout(text, style, size, vertical = false) {
    const bucket = this.styleBucket(style, size);
    const rawLines = String(text).split('\n');
    const lines = rawLines.map(line => {
      let w = 0;
      const glyphs = Array.from(line, c => {
        const x = w;
        const advance = this.measureGlyph(bucket, c).advance;
        w += advance;
        return { c, x, advance };
      });
      return { glyphs, width: w };
    });
    return {
      lines,
      width: vertical ? size : Math.max(1, ...lines.map(l => l.width)),
      height: vertical ? Math.max(1, Array.from(text).length) * size : Math.max(1, lines.length) * size,
      descent: bucket.descent,
    };
  }

  allocAtlasRect(w, h) {
    if (this.atlasX + w + ATLAS_PAD > ATLAS_SIZE) {
      this.atlasX = ATLAS_PAD;
      this.atlasY += this.atlasRowH + ATLAS_PAD;
      this.atlasRowH = 0;
    }
    if (this.atlasY + h + ATLAS_PAD > ATLAS_SIZE) {
      this.resetAtlas();
    }
    const x = this.atlasX, y = this.atlasY;
    this.atlasX += w + ATLAS_PAD;
    if (h > this.atlasRowH) this.atlasRowH = h;
    return { x, y, u0: x / ATLAS_SIZE, v0: y / ATLAS_SIZE, du: w / ATLAS_SIZE, dv: h / ATLAS_SIZE, w, h };
  }

  ensurePackedGlyph(bucket, ch) {
    const entry = this.measureGlyph(bucket, ch);
    if (entry.packed || !this.gl) return entry;
    const pad = bucket.edge + 4;
    const gw = Math.max(1, Math.min(120, entry.advance + pad * 2));
    const gh = Math.max(1, Math.min(120, bucket.size + pad * 2 + bucket.descent));
    if (this.glyphScratch.width < gw || this.glyphScratch.height < gh) {
      this.glyphScratch.width = Math.max(this.glyphScratch.width, gw);
      this.glyphScratch.height = Math.max(this.glyphScratch.height, gh);
    }
    const ctx = this.glyphCtx;
    ctx.clearRect(0, 0, gw, gh);
    ctx.font = bucket.fontCss;
    ctx.textBaseline = 'alphabetic';
    const drawX = pad;
    const drawY = pad + bucket.size - 2;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTexture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

    if (bucket.antialias) {
      if (bucket.edge > 0) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = bucket.edge * 2;
        ctx.lineJoin = 'round';
        ctx.strokeText(ch, drawX, drawY);
        const sImg = ctx.getImageData(0, 0, gw, gh);
        const sd = sImg.data;
        for (let i = 0; i < sd.length; i += 4) { sd[i] = 255; sd[i + 1] = 255; sd[i + 2] = 255; }
        const sRect = this.allocAtlasRect(gw, gh);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, sRect.x, sRect.y, gw, gh, gl.RGBA, gl.UNSIGNED_BYTE, sImg);
        entry.stroke = sRect;
        ctx.clearRect(0, 0, gw, gh);
      }
      ctx.fillStyle = '#fff';
      ctx.fillText(ch, drawX, drawY);
      const fImg = ctx.getImageData(0, 0, gw, gh);
      const fd = fImg.data;
      for (let i = 0; i < fd.length; i += 4) { fd[i] = 255; fd[i + 1] = 255; fd[i + 2] = 255; }
      const fRect = this.allocAtlasRect(gw, gh);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, fRect.x, fRect.y, gw, gh, gl.RGBA, gl.UNSIGNED_BYTE, fImg);
      entry.fill = fRect;
    } else {
      ctx.fillStyle = '#fff';
      ctx.fillText(ch, drawX, drawY);
      const src = ctx.getImageData(0, 0, gw, gh);
      const px = src.data;
      const nPix = gw * gh;
      const mask = new Uint8Array(nPix);
      for (let i = 0; i < nPix; i++) mask[i] = px[i * 4 + 3] >= 64 ? 1 : 0;

      if (bucket.edge > 0) {
        const edgeData = new Uint8ClampedArray(nPix * 4);
        const e = bucket.edge;
        for (let y = 0; y < gh; y++) {
          for (let x = 0; x < gw; x++) {
            const idx = y * gw + x;
            let cov = mask[idx];
            if (!cov) {
              for (let dy = -e; dy <= e && !cov; dy++) {
                const yy = y + dy;
                if (yy < 0 || yy >= gh) continue;
                for (let dx = -e; dx <= e; dx++) {
                  const xx = x + dx;
                  if (xx >= 0 && xx < gw && mask[yy * gw + xx]) { cov = 1; break; }
                }
              }
            }
            const o = idx * 4;
            edgeData[o] = 255; edgeData[o + 1] = 255; edgeData[o + 2] = 255; edgeData[o + 3] = cov ? 255 : 0;
          }
        }
        const sRect = this.allocAtlasRect(gw, gh);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, sRect.x, sRect.y, gw, gh, gl.RGBA, gl.UNSIGNED_BYTE, new ImageData(edgeData, gw, gh));
        entry.stroke = sRect;
      }

      for (let i = 0; i < nPix; i++) {
        const o = i * 4;
        const a = px[o + 3];
        px[o] = 255; px[o + 1] = 255; px[o + 2] = 255;
        px[o + 3] = a >= 112 ? 255 : a > 16 ? Math.min(255, Math.round(a * 2.1)) : 0;
      }
      const fRect = this.allocAtlasRect(gw, gh);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, fRect.x, fRect.y, gw, gh, gl.RGBA, gl.UNSIGNED_BYTE, src);
      entry.fill = fRect;
    }
    entry.pad = pad;
    entry.packed = true;
    return entry;
  }

  ensureGlyphCapacity(needed) {
    if (needed <= this.glyphCapacity) return;
    while (this.glyphCapacity < needed) this.glyphCapacity *= 2;
    const nextBuf = new ArrayBuffer(this.glyphCapacity * 52);
    new Uint8Array(nextBuf).set(new Uint8Array(this.glyphBuffer));
    this.glyphBuffer = nextBuf;
    this.glyphF32 = new Float32Array(this.glyphBuffer);
    this.glyphU32 = new Uint32Array(this.glyphBuffer);
  }

  emitTextInstances(text, style, size, x, y, rgba, edgeRgba, vertical, dx, dy, currentCount) {
    const bucket = this.styleBucket(style, size);
    const pad = bucket.edge + 4;
    const ox = x - pad + bucket.edge;
    const oy = y - pad;
    const str = String(text);
    const lines = vertical ? null : str.split('\n');
    let count = currentCount;

    const pushRect = (rect, cx, cy, col) => {
      if (!rect) return;
      this.ensureGlyphCapacity(count + 1);
      const base = count * 13;
      const f = this.glyphF32, u = this.glyphU32;
      f[base + 0] = cx;
      f[base + 1] = cy;
      f[base + 2] = rect.w;
      f[base + 3] = rect.h;
      f[base + 4] = 0;
      f[base + 5] = rect.u0;
      f[base + 6] = rect.v0;
      f[base + 7] = rect.du;
      f[base + 8] = rect.dv;
      u[base + 9] = col;
      u[base + 10] = 0; // KIND_SPRITE, opaque=0
      f[base + 11] = dx;
      f[base + 12] = dy;
      count++;
    };

    const emitPass = (passStroke) => {
      if (vertical) {
        let idx = 0;
        for (const ch of str) {
          const entry = this.ensurePackedGlyph(bucket, ch);
          const rect = passStroke ? entry.stroke : entry.fill;
          if (rect) pushRect(rect, ox + rect.w * 0.5, oy + idx * bucket.size + rect.h * 0.5, passStroke ? edgeRgba : rgba);
          idx++;
        }
      } else {
        for (let li = 0; li < lines.length; li++) {
          let penX = 0;
          const lineY = oy + li * bucket.size;
          for (const ch of lines[li]) {
            const entry = this.ensurePackedGlyph(bucket, ch);
            const rect = passStroke ? entry.stroke : entry.fill;
            if (rect) pushRect(rect, ox + penX + rect.w * 0.5, lineY + rect.h * 0.5, passStroke ? edgeRgba : rgba);
            penX += entry.advance;
          }
        }
      }
    };

    if (bucket.edge > 0) emitPass(true);
    emitPass(false);
    return count - currentCount;
  }

  // Fallback compatibility for any caller/test calling textRenderer.raster(...) directly.
  raster(text, style, size, color, edgeColor, vertical = false) {
    const layout = this.layout(text, style, size, vertical), padding = (style?.edge || 0) + 4;
    const canvas = document.createElement('canvas');
    canvas.width = layout.width + padding * 2;
    canvas.height = layout.height + padding * 2 + layout.descent;
    const ctx = canvas.getContext('2d');
    const s = style || defaultFont();
    ctx.font = `${s.italic ? 'italic ' : ''}${s.weight} ${size}px ${family}`;
    ctx.textBaseline = 'alphabetic';
    const hex = value => '#' + (value & 0xffffff).toString(16).padStart(6, '0');
    ctx.fillStyle = s.antialias ? hex(color) : '#fff';
    ctx.strokeStyle = hex(edgeColor);
    ctx.lineWidth = (s.edge || 0) * 2;
    ctx.lineJoin = 'round';
    const draw = (c, x, y) => { if (s.antialias && s.edge) ctx.strokeText(c, x, y); ctx.fillText(c, x, y); };
    if (vertical) Array.from(text).forEach((c, i) => draw(c, padding + (s.edge || 0), padding + size - 2 + i * size));
    else layout.lines.forEach((line, i) => line.glyphs.forEach(({ c, x }) => draw(c, padding + (s.edge || 0) + x, padding + size - 2 + i * size)));
    return { canvas, padding };
  }
}
