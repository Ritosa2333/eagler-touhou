import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createJapaneseDialoguePainter} from '../site/runtime/shared-text.mjs';

test('original Japanese can start when MS Gothic or both Windows fonts are missing', async () => {
  const source=readFileSync(new URL('../site/play.mjs',import.meta.url),'utf8');
  const start=source.indexOf('async function ensureOriginalStageTextFont(');
  const end=source.indexOf('async function prepareOriginalStageTextRasters(',start);
  assert.ok(start>=0&&end>start);
  const bind=new Function('FontFace','document','thcrapLocalization',`
    const originalStageFontLoads=new Map();
    let originalJapaneseMinchoFamily;
    ${source.slice(start,end)}
    return {load:ensureOriginalStageTextFont, mincho:()=>originalJapaneseMinchoFamily};
  `);
  for(const minchoAvailable of [true,false]){
    const registered=[];
    class LocalFace {
      constructor(family){this.family=family;}
      async load(){
        if(this.family!=='TH128OriginalMincho'||!minchoAvailable)throw new DOMException('Local font unavailable','NetworkError');
        return this;
      }
    }
    const loader=bind(LocalFace,{fonts:{add:face=>registered.push(face.family)}},()=>null);
    await loader.load('ja');
    await loader.load('ja');
    assert.deepEqual(registered,minchoAvailable?['TH128OriginalMincho']:[]);
    assert.equal(loader.mincho(),minchoAvailable?'TH128OriginalMincho':undefined);
  }
});

test('Japanese dialogue keeps the native glyph pitch and four-bit coverage when cached', () => {
  const surfaces = [], glyphs = [], uploads = [], draws = [], sourceOptions = [], resamples = [];
  const makeCanvas = () => {
    const canvas = {width: 0, height: 0, getContext: (_type, options) => ({
      measureText: () => ({width: 72}),
      fillRect(...args) {sourceOptions.push([options, this.fillStyle, ...args]);},
      fillText(...args) {glyphs.push([this.font, ...args]);},
      drawImage(...args) {resamples.push([canvas, this.imageSmoothingEnabled, ...args]);},
      getImageData() {
        const data = new Uint8ClampedArray(canvas.width * canvas.height * 4);
        if (glyphs.at(-1)?.[0].includes('TH128OriginalMincho')) {
          for (let y = 8; y <= 10; y++) {
            for (let x = 6; x <= 9; x++) {
              const firstSample = (y * 4 * canvas.width + x * 4) * 4 + 3;
              data[firstSample] = 120;
              data[firstSample + 4] = 255;
            }
          }
          data[3] = 255;
          data[7] = 119;
        } else if (glyphs.at(-1)?.[1] === '・') {
          for (let y = 8; y <= 10; y++) {
            for (let x = 6; x <= 9; x++) data[4 * (y * canvas.width + x) + 3] = 255;
          }
        } else if (glyphs.at(-1)?.[1] === '半') {
          for (let y = 0; y < canvas.height; y++) {
            for (let x = 0; x < canvas.width; x++) {
              data[4 * (y * canvas.width + x) + 1] = x < 19 ? 255 : 0;
            }
          }
        } else if (glyphs.at(-1)?.[1] === '縁') {
          for (let y = 0; y < canvas.height - 1; y++) {
            for (let x = 0; x < canvas.width; x++) {
              data[4 * (y * canvas.width + x) + 1] = 255;
            }
          }
        } else {
          for (let index = 0; index < data.length; index += 4) {
            data[index + 1] = 239;
            data[index + 3] = 255;
          }
        }
        return {data};
      },
      createImageData(width, height) {
        return {data: new Uint8ClampedArray(width * height * 4), width, height};
      },
      putImageData(image) {uploads.push(image);},
    })};
    surfaces.push(canvas);
    return canvas;
  };
  const context = {
    save() {}, restore() {}, translate() {}, scale() {},
    drawImage(texture, x, y) {draws.push([texture, x, y, this.imageSmoothingEnabled]);},
  };
  const paint = createJapaneseDialoguePainter(makeCanvas);
  const line = {text: '居Aる', font: 20, x: 182, y: 279, sx: 1, sy: 1, alpha: 1};
  paint(context, line);
  paint(context, {...line, y: 280, alpha: 0.5});
  assert.deepEqual(glyphs.map(([, character, x, y]) => [character, x, y]), [
    ['居', 0, 2], ['A', 40, 2], ['る', 60, 2],
  ]);
  assert.ok(glyphs.every(([font]) => /^400 40px .*MS Mincho/.test(font)));
  assert.deepEqual(sourceOptions, [[{alpha: false, willReadFrequently: true}, '#fff', 0, 0, 100, 44]]);
  assert.deepEqual(surfaces.map(({width,height}) => [width,height]), [[100,44],[50,20]]);
  assert.equal(uploads.length, 1);
  assert.ok(uploads[0].data.every((value, index) => {
    const x = Math.floor(index / 4) % uploads[0].width;
    return value === (index % 4 === 3 ? (x === 0 || x === 49 ? 238 : 255) : 0);
  }));
  assert.deepEqual(draws, [[surfaces[1],0,0,false],[surfaces[1],0,0,false]]);
  assert.equal(context.globalAlpha, 0.5);

  paint(context, {...line, sx: 504 / 512});
  assert.deepEqual(resamples, [[surfaces[2], true, surfaces[1], 0, 0, 50 * 504 / 512, 20]]);
  assert.deepEqual(draws[2], [surfaces[2], 0, 0, false]);

  paint(context, {...line, text: '・・・・', font: 8, rubyPitch: 18});
  assert.deepEqual(glyphs.slice(3).map(([, character, x, y]) => [character, x, y]), [
    ['・', 0, 2], ['・', 36, 2], ['・', 72, 2], ['・', 108, 2],
  ]);
  assert.ok(glyphs.slice(3).every(([font]) => /^700 15px .*MS Mincho/.test(font)));
  assert.equal(surfaces[3].height, 44);
  assert.deepEqual(draws[3], [surfaces[4], 0, 0, false]);
  const ruby = uploads[1];
  const rgbaAlpha = (x,y) => ruby.data[4 * (y * ruby.width + x) + 3] / 17;
  assert.deepEqual([3,4,5].map(y => [2,3,4,5].map(x => rgbaAlpha(x,y))), [
    [0,5,5,0], [1,13,13,1], [0,1,1,0],
  ]);

  paint(context, {...line, text: '半'});
  const half = uploads[2];
  const nibbleColumn = (image, x) => Array.from({length: image.height}, (_, y) =>
    image.data[4 * (y * image.width + x) + 3] / 17);
  // D3DX9_42 output for a vertical half-texel edge.
  assert.deepEqual(nibbleColumn(half, 9), [8,8,8,8,8,8,8,8,7,7,7,8,7,7,7,7,8,8,8,8]);

  paint(context, {...line, text: '・・・・', font: 8, rubyPitch: 18}, 'TH128OriginalMincho');
  assert.deepEqual(glyphs.slice(-2), [
    ['400 60px "TH128OriginalMincho"', '・', 432, 60],
    ['400 60px "TH128OriginalMincho"', '・', 436, 60],
  ]);
  assert.deepEqual([surfaces.at(-2).width,surfaces.at(-2).height], [576,176]);
  assert.deepEqual(uploads[3].data, ruby.data);

  paint(context, {...line, text: '縁'});
  // The original triangle sampler wraps source row 43 into destination row 0.
  assert.deepEqual(nibbleColumn(uploads[4], 9), [1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,6]);

  paint(context, line, 'TH128OriginalMincho');
  assert.deepEqual(glyphs.slice(-3), [
    ['400 160px "TH128OriginalMincho"', '居', 0, 144],
    ['400 160px "TH128OriginalMincho"', 'A', 160, 144],
    ['400 160px "TH128OriginalMincho"', 'る', 240, 144],
  ]);
  assert.deepEqual([surfaces[7].width, surfaces[7].height], [400,176]);

  paint(context, {...line, font: 18}, 'TH128OriginalMincho');
  assert.deepEqual(glyphs.slice(-3), [
    ['400 128px "TH128OriginalMincho"', '居', 0, 120],
    ['400 128px "TH128OriginalMincho"', 'A', 128, 120],
    ['400 128px "TH128OriginalMincho"', 'る', 192, 120],
  ]);
  assert.equal(uploads.at(-1).width, 40);
});
