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

function textFont(variant, size) {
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

const dialogueSourceHeight = 44;
const dialogueTextureHeight = 20;
const dialogueColumnWeights = [1, 7, 7, 1];
const sourceRowUnits = dialogueTextureHeight / 2;
const textureRowUnits = dialogueSourceHeight / 2;
const coverageUnits = 16 * 2 * sourceRowUnits * textureRowUnits;

// Twice the area under the triangle, in integer units. Each destination
// texel averages the source area it covers.
function integratedTriangle(x) {
  const tail = Math.max(0, sourceRowUnits - Math.abs(x));
  const area = tail * tail;
  return x < 0 ? area : 2 * sourceRowUnits * sourceRowUnits - area;
}

const dialogueRowWeights = Array.from({length: dialogueTextureHeight}, (_, row) => {
  const top = row * textureRowUnits - sourceRowUnits / 2;
  const bottom = top + textureRowUnits;
  const rows = [];
  for (let y = Math.floor(top / sourceRowUnits); y <= Math.ceil(bottom / sourceRowUnits); y++) {
    const sample = y * sourceRowUnits;
    const weight = integratedTriangle(bottom - sample) - integratedTriangle(top - sample);
    if (weight > 0) rows.push([Math.max(0, Math.min(dialogueSourceHeight - 1, y)), weight]);
  }
  return rows;
});

function uploadDialogueCoverage(source, context, width, channel, threshold) {
  const sourceWidth = width * 2;
  const input = source.getImageData(0, 0, sourceWidth, dialogueSourceHeight).data;
  const output = context.createImageData(width, dialogueTextureHeight);
  // The original filters a monochrome GDI mask into a 20-row texture.
  const mask = new Uint8Array(input.length / 4);
  for (let i = 0; i < mask.length; i++) {
    const sample = input[4 * i + channel];
    mask[i] = channel === 3 ? sample >= threshold : sample <= threshold;
  }
  for (let y = 0; y < dialogueTextureHeight; y++) {
    for (let x = 0; x < width; x++) {
      const left = 2 * x - 1;
      let coverage = 0;
      for (const [row, weight] of dialogueRowWeights[y]) {
        let horizontal = 0;
        for (let column = 0; column < 4; column++) {
          const sample = row * sourceWidth + Math.max(0, Math.min(sourceWidth - 1, left + column));
          horizontal += mask[sample] * dialogueColumnWeights[column];
        }
        coverage += horizontal * weight;
      }
      // Prefer the lower nibble at half coverage, as in most of the captured native texels.
      const alpha = Math.floor((coverage * 15 + coverageUnits / 2 - 1) / coverageUnits);
      output.data[4 * (y * width + x) + 3] = alpha * 17;
    }
  }
  context.putImageData(output, 0, 0);
}

export function createJapaneseDialoguePainter(makeCanvas = () => document.createElement('canvas')) {
  const family = '"MS Mincho", "ＭＳ 明朝", "Hiragino Mincho ProN", "Noto Serif CJK JP", serif';
  const textures = new Map();
  let animated;

  return (context, line, originalRubyFamily) => {
    if (!line.text || line.alpha <= 0 || line.sx === 0 || line.sy === 0) return;
    const ruby = line.font === 8;
    const rubyFamily = ruby ? originalRubyFamily : undefined;
    const key = `${line.font}:${line.rubyPitch ?? 0}:${rubyFamily ?? ''}:${line.text}`;
    let texture = textures.get(key);
    if (!texture) {
      const rasterSize = ruby ? 15 : line.font === 18 ? 32 : 40;
      const glyphs = Array.from(line.text, character => {
        const code = character.codePointAt(0);
        const halfWidth = code < 0x80 || (code >= 0xff61 && code <= 0xff9f);
        const advance = ruby ? 2 * (line.rubyPitch || 8) : halfWidth ? 20 : 40;
        return {character, advance};
      });
      const padding = ruby ? Math.max(0, 16 - glyphs.at(-1).advance) : 0;
      const sourceWidth = Math.min(1024, padding + glyphs.reduce((width, {advance}) => width + advance, 0));
      const source = makeCanvas();
      source.width = sourceWidth;
      source.height = dialogueSourceHeight;
      const transparent = ruby && !rubyFamily;
      const raster = source.getContext('2d', {alpha: transparent, willReadFrequently: true});
      if (!transparent) {
        raster.fillStyle = '#fff';
        raster.fillRect(0, 0, source.width, source.height);
        raster.fillStyle = '#000';
      }
      raster.font = `${ruby ? 700 : 400} ${rasterSize}px ${rubyFamily ? `"${rubyFamily}"` : family}`;
      raster.textBaseline = 'top';
      let position = 0;
      for (const {character, advance} of glyphs) {
        if (position >= sourceWidth) break;
        raster.fillText(character, position, 2);
        position += advance;
      }

      texture = makeCanvas();
      texture.width = sourceWidth / 2;
      texture.height = dialogueTextureHeight;
      // Body uses the centre LCD channel. The local Mincho face with synthetic
      // bold matches the native ruby more closely when read from the red channel.
      const channel = rubyFamily ? 0 : transparent ? 3 : 1;
      const threshold = rubyFamily ? 224 : transparent ? 25 : 239;
      uploadDialogueCoverage(raster, texture.getContext('2d'), texture.width, channel, threshold);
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
