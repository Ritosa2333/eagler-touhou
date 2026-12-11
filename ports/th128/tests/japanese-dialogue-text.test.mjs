import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createJapaneseDialoguePainter} from '../site/runtime/shared-text.mjs';

for (const variant of ['ja','zh']) test(`${variant} stage preparation waits for the shared fonts`, async () => {
  const source=readFileSync(new URL('../site/play.mjs',import.meta.url),'utf8');
  const start=source.indexOf('async function ensureOriginalStageTextFont(');
  const end=source.indexOf('function enemyAnimationBankLimit(',start);
  assert.ok(start>=0&&end>start);
  const bind=new Function('loadSharedFonts',`
    ${source.slice(start,end)}
    return ensureOriginalStageTextFont;
  `);
  const signal = new AbortController().signal;
  const settled = Promise.withResolvers();
  const load = bind(options => {
    assert.equal(options.signal, signal);
    return settled.promise;
  });
  let ready = false;
  const loading = load(variant,signal).then(() => {ready = true;});
  await Promise.resolve();
  assert.equal(ready, false);
  settled.resolve();
  await loading;
  assert.equal(ready, true);
});

test('Japanese dialogue keeps the native glyph pitch and four-bit coverage when cached', () => {
  const surfaces = [], glyphs = [], uploads = [], draws = [], resamples = [];
  const makeCanvas = () => {
    const canvas = {width: 0, height: 0, getContext: () => ({
      fillText(...args) {glyphs.push([this.font, ...args]);},
      drawImage(...args) {resamples.push([canvas, this.imageSmoothingEnabled, ...args]);},
      getImageData() {
        const data = new Uint8ClampedArray(canvas.width * canvas.height * 4);
        const character = glyphs.at(-1)?.[1];
        for (let y = 0; y < canvas.height / 4; y++) {
          for (let x = 0; x < canvas.width / 4; x++) {
            if (character === '・' && (y < 8 || y > 10 || x < 6 || x > 9)) continue;
            if (character === '半' && x < 19) continue;
            if (character === '縁' && y < 43) continue;
            const firstSample = (y * 4 * canvas.width + x * 4) * 4 + 3;
            data[firstSample] = 120;
            data[firstSample + 4] = 255;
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
    ['居', 0, 144], ['A', 160, 144], ['る', 240, 144],
  ]);
  const families = ' "TH128 MS Gothic", "TH128 Unifont", sans-serif';
  assert.ok(glyphs.every(([font]) => font === '160px' + families));
  assert.deepEqual(surfaces.map(({width,height}) => [width,height]), [[400,176],[50,20]]);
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
    ['・', 0, 60], ['・', 4, 60], ['・', 144, 60], ['・', 148, 60],
    ['・', 288, 60], ['・', 292, 60], ['・', 432, 60], ['・', 436, 60],
  ]);
  assert.ok(glyphs.slice(3).every(([font]) => font === '60px' + families));
  assert.deepEqual([surfaces[0].width,surfaces[0].height], [576,176]);
  assert.deepEqual(draws[3], [surfaces[3], 0, 0, false]);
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

  paint(context, {...line, text: '縁'});
  // The original triangle sampler wraps source row 43 into destination row 0.
  assert.deepEqual(nibbleColumn(uploads[3], 9), [1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,6]);

  paint(context, {...line, font: 18});
  assert.deepEqual(glyphs.slice(-3), [
    ['128px' + families, '居', 0, 120],
    ['128px' + families, 'A', 128, 120],
    ['128px' + families, 'る', 192, 120],
  ]);
  assert.equal(uploads.at(-1).width, 40);
});
