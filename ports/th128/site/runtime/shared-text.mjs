import {getInstalledResourceFetchProvider} from '../resource-fetch.mjs';

const fonts = [
  {name: 'TH128 MS Gothic', file: 'msgothic.ttc'},
  {name: 'TH128 Unifont', file: 'unifont.otf'},
];
const families = {
  ja: '"TH128 MS Gothic", "TH128 Unifont", "MS Gothic", sans-serif',
  zh: '"TH128 Unifont", "TH128 MS Gothic", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif',
  en: '"TH128 Unifont", "TH128 MS Gothic", sans-serif',
};

let installed;
async function th128SharedFontBytes(file, {signal} = {}) {
  const targets = getInstalledResourceFetchProvider();
  // Old packages predate font mounts. New packages use the verified bytes.
  const response = targets?.targets?.includes('/' + file)
    ? await targets.fetch('/' + file, {signal})
    : await fetch('/shared/' + file, {signal, redirect: 'error'});
  if (!response.ok) throw new Error('TH128 共用字体无法读取：' + file);
  return response.arrayBuffer();
}

export async function loadSharedFonts({signal} = {}) {
  signal?.throwIfAborted();
  if (!installed) {
    installed = Promise.allSettled(fonts.map(async ({name, file}) => {
      const bytes = await th128SharedFontBytes(file, {signal});
      signal?.throwIfAborted();
      return new FontFace(name, bytes).load();
    })).then(faces => {
      signal?.throwIfAborted();
      for (const face of faces) {
        if (face.status === 'fulfilled') document.fonts.add(face.value);
      }
    }).catch(error => {
      installed = undefined;
      throw error;
    });
  }
  await installed;
  signal?.throwIfAborted();
}

export function textFont(variant, size) {
  return `${size}px ${families[variant] ?? families.ja}`;
}

export function decodeText(bytes, encoding) {
  return new TextDecoder(encoding, {fatal: true}).decode(Uint8Array.from(bytes));
}

export function fitText(context, text, variant, size, width, minSize) {
  context.font = textFont(variant, size);
  const advance = context.measureText(text).width;
  if (advance > width) context.font = textFont(variant, Math.max(minSize, Math.floor(size * width / advance)));
  return Math.min(width, context.measureText(text).width);
}

const dialogueSourceWidth = 1024;
const dialogueSourceHeight = 44;
const dialogueTextureHeight = 20;
const dialogueRasterScale = 4;
const dialogueSampleAlpha = 120;
const minchoFamily = '"MS Mincho", "ＭＳ 明朝", "Hiragino Mincho ProN", "Noto Serif CJK JP", serif';

function originalGlyphAdvance(character, size) {
  const code = character.codePointAt(0);
  return code < 0x80 || (code >= 0xff61 && code <= 0xff9f) ? size / 2 : size;
}

// D3DX9_42 triangle-filter weights measured with isolated source pixels for
// the original 1024×44 to 512×20 upload. Each entry includes the outer
// horizontal tap (1/16). Preserve the Float32 coefficients and sum order:
// both affect which nibble a half-coverage texel rounds to.
const dialogueRowTaps = [
  [0.0035511553, 0.024857953, 0.027130678, 0.00696023],
  [0.0012784099, 0.021448864, 0.028267045, 0.011505682],
  [0.0001420445, 0.016903408, 0.028409094, 0.016903408, 0.00014204586],
  [0.011505679, 0.028267056, 0.021448854, 0.0012784128],
  [0.0069602197, 0.027130675, 0.024857959, 0.0035511465],
  [0.003551127, 0.024857955, 0.02713069, 0.006960228],
  [0.001278409, 0.021448832, 0.028267045, 0.011505715],
  [0.00014204464, 0.016903384, 0.028409148, 0.016903404, 0.00014204856],
  [0.011505655, 0.028267011, 0.021448875, 0.0012784002],
  [0.0069602006, 0.027130704, 0.024857882, 0.0035511525],
  [0.0035511404, 0.0248579, 0.027130645, 0.0069602556],
  [0.001278409, 0.021448871, 0.028267063, 0.011505655],
  [0.00014204167, 0.016903313, 0.028409118, 0.016903361, 0.00014204708],
  [0.011505655, 0.028267011, 0.021448875, 0.0012784002],
  [0.0069602006, 0.027130704, 0.024857908, 0.0035511255],
  [0.0035511404, 0.024857953, 0.02713059, 0.0069602556],
  [0.0012783929, 0.021448918, 0.028266914, 0.011505774],
  [0.00014204762, 0.016903402, 0.028409231, 0.016903397, 0.00014204167],
  [0.011505633, 0.028267175, 0.021448884, 0.0012784253],
  [0.0069602006, 0.027130626, 0.024858046, 0.0035511365],
].map((weights, y) => {
  const firstRow = Math.ceil(y * dialogueSourceHeight / dialogueTextureHeight - 1.5);
  return weights.map((weight, i) => {
    const row = (firstRow + i + dialogueSourceHeight) % dialogueSourceHeight;
    const outer = Math.fround(weight), inner = Math.fround(7 * outer);
    return [row, [outer, inner, inner, outer]];
  });
});

function readDialogueMask(source, width, ruby, supersampled) {
  const scale = supersampled ? dialogueRasterScale : 1;
  const stride = width * scale;
  const pixels = source.getImageData(0, 0, stride, dialogueSourceHeight * scale).data;
  const mask = new Uint8Array(width * dialogueSourceHeight);
  if (!supersampled) {
    for (let i = 0; i < mask.length; i++) {
      mask[i] = ruby ? pixels[4 * i + 3] >= 25 : pixels[4 * i + 1] <= 239;
    }
    return mask;
  }
  // GDI marks a pixel when at least two of its sixteen samples are inked.
  // Canvas antialiases the samples, so use the cutoff measured against GDI.
  for (let y = 0; y < dialogueSourceHeight; y++) {
    for (let x = 0; x < width; x++) {
      const first = 4 * scale * (y * stride + x) + 3;
      let hits = 0;
      for (let row = 0; row < scale && hits < 2; row++) {
        for (let column = 0; column < scale; column++) {
          hits += pixels[first + 4 * (row * stride + column)] >= dialogueSampleAlpha;
        }
      }
      mask[y * width + x] = hits >= 2;
    }
  }
  return mask;
}

function uploadDialogueCoverage(mask, context, width) {
  const sourceWidth = width * 2;
  const output = context.createImageData(width, dialogueTextureHeight);
  for (let y = 0; y < dialogueTextureHeight; y++) {
    for (let x = 0; x < width; x++) {
      const left = 2 * x - 1;
      let coverage = 0;
      for (const [row, taps] of dialogueRowTaps[y]) {
        for (let column = 0; column < 4; column++) {
          const sourceX = (left + column + dialogueSourceWidth) % dialogueSourceWidth;
          // The original samples a full-width texture. The Web canvas omits
          // the transparent space to the right of the line.
          if (sourceX < sourceWidth && mask[row * sourceWidth + sourceX]) {
            coverage = Math.fround(coverage + taps[column]);
          }
        }
      }
      const alpha = Math.round(coverage * 15);
      output.data[4 * (y * width + x) + 3] = alpha * 17;
    }
  }
  context.putImageData(output, 0, 0);
}

export function createJapaneseDialoguePainter(makeCanvas = () => document.createElement('canvas')) {
  const textures = new Map();
  let animated;
  let samples, previousReference;

  return (context, line, originalFamily, reference) => {
    if (!line.text || line.alpha <= 0 || line.sx === 0 || line.sy === 0) return;
    const ruby = line.font === 8;
    if (reference !== previousReference) {
      textures.clear();
      previousReference = reference;
    }
    const key = `${line.font}:${line.rubyPitch ?? 0}:${originalFamily ?? ''}:${line.text}`;
    let texture = textures.get(key);
    if (!texture) {
      const rasterSize = ruby ? 15 : line.font === 18 ? 32 : 40;
      const glyphs = Array.from(line.text, character => ({
        character, advance: ruby ? 2 * (line.rubyPitch || 8) : originalGlyphAdvance(character, rasterSize),
      }));
      const padding = ruby ? Math.max(0, 16 - glyphs.at(-1).advance) : 0;
      const sourceWidth = Math.min(dialogueSourceWidth, padding + glyphs.reduce((width, {advance}) => width + advance, 0));
      let mask = reference?.(glyphs, sourceWidth, rasterSize, ruby);
      if (!mask) {
        const supersampled = Boolean(originalFamily);
        const scale = supersampled ? dialogueRasterScale : 1;
        const source = supersampled ? (samples ??= makeCanvas()) : makeCanvas();
        source.width = sourceWidth * scale;
        source.height = dialogueSourceHeight * scale;
        const raster = source.getContext('2d', {alpha: ruby || supersampled, willReadFrequently: true});
        if (!ruby && !supersampled) {
          raster.fillStyle = '#fff';
          raster.fillRect(0, 0, source.width, source.height);
          raster.fillStyle = '#000';
        }
        raster.font = `${ruby && !supersampled ? 700 : 400} ${rasterSize * scale}px ${supersampled ? `"${originalFamily}"` : minchoFamily}`;
        raster.textBaseline = supersampled ? 'alphabetic' : 'top';
        const baseline = supersampled ? (ruby ? 15 : rasterSize === 32 ? 30 : 36) * scale : 2;
        let position = 0;
        for (const {character, advance} of glyphs) {
          if (position >= source.width) break;
          raster.fillText(character, position, baseline);
          // The original GDI bold face adds a second draw one source pixel to the right.
          if (ruby && supersampled) raster.fillText(character, position + scale, baseline);
          position += advance * scale;
        }

        mask = readDialogueMask(raster, sourceWidth, ruby, supersampled);
      }
      texture = makeCanvas();
      texture.width = sourceWidth / 2;
      texture.height = dialogueTextureHeight;

      uploadDialogueCoverage(mask, texture.getContext('2d'), texture.width);
      if (textures.size >= 32) textures.delete(textures.keys().next().value);
      textures.set(key, texture);
    }

    if (Math.abs(line.sx) !== 1 || Math.abs(line.sy) !== 1) {
      // Filter the animated texture in game pixels before scaling the viewport.
      const width = texture.width * Math.abs(line.sx);
      const height = texture.height * Math.abs(line.sy);
      animated ??= makeCanvas();
      animated.width = Math.ceil(width);
      animated.height = Math.ceil(height);
      const resample = animated.getContext('2d');
      resample.imageSmoothingEnabled = true;
      resample.drawImage(texture, 0, 0, width, height);
      texture = animated;
    }

    context.save();
    context.translate(line.x, line.y);
    context.scale(Math.sign(line.sx), Math.sign(line.sy));
    context.globalAlpha = line.alpha;
    context.imageSmoothingEnabled = false;
    context.drawImage(texture, 0, 0);
    context.restore();
  };
}

const spellSourceWidth = 662;
const spellSourceHeight = 36;
const spellTextureWidth = 320;
const spellTextureHeight = 17;
const spellGray = [0, 0, 6, 7, 8, 9, 9, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15];

function triangleIntegral(x) {
  if (x <= -1) return 0;
  if (x < 0) return (x + 1) ** 2 / 2;
  if (x < 1) return 1 - (1 - x) ** 2 / 2;
  return 1;
}

function textureTriangleTaps(sourceSize, targetSize) {
  const ratio = sourceSize / targetSize;
  return Array.from({length: targetSize}, (_, target) => {
    const start = target * ratio - 0.5, end = (target + 1) * ratio - 0.5;
    const taps = [];
    for (let sample = Math.floor(start - 1) + 1; sample < Math.ceil(end + 1); sample++) {
      const weight = (triangleIntegral(end - sample) - triangleIntegral(start - sample)) / ratio;
      taps.push([(sample + sourceSize) % sourceSize, weight]);
    }
    return taps;
  });
}

const spellXWeights = textureTriangleTaps(spellSourceWidth, spellTextureWidth);
const spellYWeights = textureTriangleTaps(spellSourceHeight, spellTextureHeight);

export function convertJapaneseSpellCoverage(coverage, output) {
  const width = spellSourceWidth, height = spellSourceHeight;
  const opaque = new Uint8Array(coverage.length), gray = new Uint8Array(coverage.length);
  const isInk = (x, y) => x >= 0 && x < width && y >= 0 && y < height && coverage[y * width + x] >= 2;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      // The original stamps the black outline two pixels away in all four diagonals.
      opaque[index] = isInk(x, y) || isInk(x - 2, y - 2) || isInk(x + 2, y - 2) || isInk(x - 2, y + 2) || isInk(x + 2, y + 2);
      gray[index] = spellGray[coverage[index]];
    }
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      if (opaque[index]) continue;
      const neighbors = [x > 0 ? index - 1 : -1, x + 1 < width ? index + 1 : -1,
        y > 0 ? index - width : -1, y + 1 < height ? index + width : -1];
      let sum = 0, count = 0;
      for (const neighbor of neighbors) {
        if (opaque[neighbor]) {sum += gray[neighbor]; count++;}
      }
      // The texture uploader leaves the adjacent texel transparent and halves its RGB.
      if (count) gray[index] = Math.floor(sum / (2 * count));
    }
  }

  for (let y = 0; y < spellTextureHeight; y++) {
    for (let x = 0; x < spellTextureWidth; x++) {
      let alpha = 0, intensity = 0;
      for (const [sy, wy] of spellYWeights[y]) {
        for (const [sx, wx] of spellXWeights[x]) {
          const index = sy * width + sx, weight = Math.fround(wx * wy);
          alpha = Math.fround(alpha + Math.fround(opaque[index] * 15 * weight));
          intensity = Math.fround(intensity + Math.fround(gray[index] * weight));
        }
      }
      const offset = 4 * (y * spellTextureWidth + x), rgb = Math.round(intensity) * 17;
      output[offset] = output[offset + 1] = output[offset + 2] = rgb;
      output[offset + 3] = Math.round(alpha) * 17;
    }
  }
}

export function createJapaneseSpellPainter(makeCanvas = () => document.createElement('canvas')) {
  let source, texture, previousText, previousFamily, previousReference;
  return (context, text, pose, originalFamily, reference) => {
    const alpha = (pose.color >>> 24) / 255;
    if (!text || !alpha || !pose.sx || !pose.sy) return;
    if (text !== previousText || originalFamily !== previousFamily || reference !== previousReference) {
      let coverage = reference?.(text);
      if (!coverage) {
        const scale = dialogueRasterScale, stride = spellSourceWidth * scale;
        source ??= makeCanvas();
        source.width = stride;
        source.height = spellSourceHeight * scale;
        const raster = source.getContext('2d', {willReadFrequently: true});
        raster.font = `400 ${32 * scale}px ${originalFamily ? `"${originalFamily}"` : minchoFamily}`;
        raster.textBaseline = 'alphabetic';
        const glyphs = Array.from(text);
        let left = 640 - glyphs.reduce((width, character) => width + originalGlyphAdvance(character, 32), 0);
        for (const character of glyphs) {
          raster.fillText(character, left * scale, 30 * scale);
          left += originalGlyphAdvance(character, 32);
        }
        const pixels = raster.getImageData(0, 0, stride, source.height).data;
        coverage = new Uint8Array(spellSourceWidth * spellSourceHeight);
        for (let y = 0; y < spellSourceHeight; y++) {
          for (let x = 0; x < spellSourceWidth; x++) {
            const first = 4 * scale * (y * stride + x) + 3;
            let samples = 0;
            for (let row = 0; row < scale; row++) {
              for (let column = 0; column < scale; column++) {
                samples += pixels[first + 4 * (row * stride + column)] >= 112;
              }
            }
            coverage[y * spellSourceWidth + x] = samples;
          }
        }
      }
      texture ??= makeCanvas();
      texture.width = spellTextureWidth;
      texture.height = spellTextureHeight;
      const upload = texture.getContext('2d');
      const bitmap = upload.createImageData(texture.width, texture.height);
      convertJapaneseSpellCoverage(coverage, bitmap.data);
      upload.putImageData(bitmap, 0, 0);
      previousText = text;
      previousFamily = originalFamily;
      previousReference = reference;
    }
    context.save();
    context.translate(pose.x, pose.y);
    context.scale(pose.sx, pose.sy);
    context.globalAlpha = alpha;
    context.imageSmoothingEnabled = false;
    context.drawImage(texture, -spellTextureWidth, 0);
    context.restore();
  };
}

export async function uploadMenuText(renderer, request, variant, {signal, result = false} = {}) {
  if (!['gbk', 'shift_jis', 'utf-8'].includes(request?.encoding) ||
      !/^(?:[a-f0-9]{2}){0,252}$/.test(request.textHex) || ![17, 18].includes(request.rect?.[3])) {
    throw new Error('Invalid TH128 menu text request');
  }
  signal?.throwIfAborted();
  const height = request.rect[3], width = 512;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  const text = decodeText((request.textHex.match(/../g) ?? []).map(value => parseInt(value, 16)), request.encoding);
  const label = request.bank === 24;
  context.textAlign = result ? 'center' : 'left';
  context.textBaseline = 'middle';
  context.lineJoin = 'round';
  context.lineWidth = 2;
  context.strokeStyle = '#101018';
  const foreground = request.foreground ?? 0xffffff;
  context.fillStyle = '#' + foreground.toString(16).padStart(6, '0');
  const x = result ? width / 2 : 1;
  // The ANM label sprites use a narrower crop than their upload region.
  const available = label ? 254 : 478;
  fitText(context, text, variant, label ? 15 : 14, available, 11);
  context.strokeText(text, x, height / 2, available);
  context.fillText(text, x, height / 2, available);
  const pixels = new Uint8Array(context.getImageData(0, 0, width, height).data.buffer);
  const hash = await crypto.subtle.digest('SHA-256', pixels);
  signal?.throwIfAborted();
  const digest = Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, '0')).join('');
  return renderer.uploadOriginalMusicText(request, {width, height, pixels}, digest);
}
