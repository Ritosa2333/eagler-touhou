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

const triangleWeights = [1, 3, 3, 1];
// Canvas grayscale coverage is lighter than the original GDI dialogue
// raster at the same script pitch. Apply the coverage curve before filtering.
const dialogueCoverage = Uint8Array.from({length: 256}, (_, alpha) => Math.round(255 * Math.sqrt(alpha / 255)));

function uploadDialogueCoverage(source, context, width, height, coverageCurve) {
  const sourceWidth = width * 2, sourceHeight = height * 2;
  const input = source.getImageData(0, 0, sourceWidth, sourceHeight).data;
  const output = context.createImageData(width, height);
  // The original draws at 2×, downsamples with D3DX_FILTER_TRIANGLE, then
  // stores coverage in the alpha nibble of the dialogue texture.
  for (let y = 0; y < height; y++) {
    const top = 2 * y - 1;
    for (let x = 0; x < width; x++) {
      const left = 2 * x - 1;
      let coverage = 0;
      for (let row = 0; row < 4; row++) {
        const offset = Math.max(0, Math.min(sourceHeight - 1, top + row)) * sourceWidth;
        let horizontal = 0;
        for (let column = 0; column < 4; column++) {
          const sample = offset + Math.max(0, Math.min(sourceWidth - 1, left + column));
          const alpha = input[4 * sample + 3];
          horizontal += (coverageCurve ? coverageCurve[alpha] : alpha) * triangleWeights[column];
        }
        coverage += horizontal * triangleWeights[row];
      }
      output.data[4 * (y * width + x) + 3] = Math.round(coverage / (64 * 17)) * 17;
    }
  }
  context.putImageData(output, 0, 0);
}

export function createJapaneseDialoguePainter(makeCanvas = () => document.createElement('canvas')) {
  const family = '"MS Mincho", "ＭＳ 明朝", "Hiragino Mincho ProN", "Noto Serif CJK JP", serif';
  const textures = new Map();

  return (context, line) => {
    if (!line.text || line.alpha <= 0) return;
    const key = `${line.font}:${line.text}`;
    let texture = textures.get(key);
    if (!texture) {
      const ruby = line.font === 8;
      const rasterSize = ruby ? 15 : line.font === 18 ? 32 : 38;
      const textureHeight = ruby ? 9 : 20;
      const glyphs = Array.from(line.text, character => {
        const code = character.codePointAt(0);
        const halfWidth = code < 0x80 || (code >= 0xff61 && code <= 0xff9f);
        return {character, advance: (ruby ? 8 : 20) * (halfWidth ? 1 : 2)};
      });
      const sourceWidth = Math.min(1024, glyphs.reduce((width, {advance}) => width + advance, 0));
      const source = makeCanvas();
      source.width = sourceWidth;
      source.height = 2 * textureHeight;
      const raster = source.getContext('2d', {willReadFrequently: true});
      raster.font = `${ruby ? 700 : 400} ${rasterSize}px ${family}`;
      raster.textBaseline = 'top';
      let position = ruby ? 0 : 1;
      for (const {character, advance} of glyphs) {
        if (position >= sourceWidth) break;
        raster.fillText(character, position, 2);
        position += advance;
      }

      texture = makeCanvas();
      texture.width = sourceWidth / 2;
      texture.height = textureHeight;
      uploadDialogueCoverage(raster, texture.getContext('2d'), texture.width, texture.height, ruby ? null : dialogueCoverage);
      if (textures.size >= 32) textures.delete(textures.keys().next().value);
      textures.set(key, texture);
    }

    context.save();
    context.translate(line.x, line.y);
    context.scale(line.sx, line.sy);
    context.globalAlpha = line.alpha;
    context.imageSmoothingEnabled = false;
    context.drawImage(texture, 0, line.font === 8 ? 1 : -1);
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
