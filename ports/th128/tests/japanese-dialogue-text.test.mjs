import test from 'node:test';
import assert from 'node:assert/strict';
import {createJapaneseDialoguePainter} from '../site/runtime/shared-text.mjs';

test('Japanese dialogue keeps the native glyph pitch and four-bit coverage when cached', () => {
  const surfaces = [], glyphs = [], uploads = [], draws = [];
  const makeCanvas = () => {
    const canvas = {width: 0, height: 0, getContext: () => ({
      measureText: () => ({width: 72}),
      fillText(...args) {glyphs.push([this.font, ...args]);},
      drawImage() {},
      getImageData() {
        const data = new Uint8ClampedArray(canvas.width * canvas.height * 4);
        for (let index = 3; index < data.length; index += 4) data[index] = 128;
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
  assert.ok(glyphs.every(([font]) => /^600 40px .*MS Mincho/.test(font)));
  assert.deepEqual(surfaces.map(({width,height}) => [width,height]), [[100,40],[50,20]]);
  assert.equal(uploads.length, 1);
  assert.ok(uploads[0].data.every((value,index) => value === (index % 4 === 3 ? 136 : 0)));
  assert.deepEqual(draws, [[surfaces[1],0,-1,false],[surfaces[1],0,-1,false]]);
  assert.equal(context.globalAlpha, 0.5);
});
