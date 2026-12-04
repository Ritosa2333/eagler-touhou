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
