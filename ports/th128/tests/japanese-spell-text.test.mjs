import assert from 'node:assert/strict';
import test from 'node:test';
import {createJapaneseSpellPainter} from '../site/runtime/shared-text.mjs';

test('Japanese spell names are drawn from a cached 320 by 17 texture at the native anchor', () => {
  const calls = [];
  const surfaces = [];
  const texturePixels = [];
  const makeCanvas = () => {
    const canvas = {getContext: () => ({
      fillText(character, x, y) {calls.push([character, x, y, this.font]);},
      getImageData() {
        const data = new Uint8ClampedArray(canvas.width * canvas.height * 4);
        for (let y = 36; y < 52; y++) {
          for (let x = 1160; x < 1176; x++) data[4 * (y * canvas.width + x) + 3] = 255;
        }
        return {data};
      },
      createImageData(width, height) {return {width, height, data: new Uint8ClampedArray(width * height * 4)};},
      putImageData(image) {texturePixels.push(image);},
    })};
    surfaces.push(canvas);
    return canvas;
  };
  const drawn = [];
  const target = {
    save() {}, restore() {}, translate() {}, scale() {},
    drawImage(source, x, y) {drawn.push([source, x, y, this.globalAlpha]);},
  };
  const paint = createJapaneseSpellPainter(makeCanvas);
  const pose = {x: 512, y: 42, sx: 1, sy: 1, color: 0xffffffff};
  paint(target, '月A', pose, 'Original Mincho');
  paint(target, '月A', {...pose, color: 0x80ffffff}, 'Original Mincho');

  assert.deepEqual(calls, [
    ['月', 2368, 120, '400 128px "Original Mincho"'],
    ['A', 2496, 120, '400 128px "Original Mincho"'],
  ]);
  assert.deepEqual(texturePixels.map(({width, height}) => [width, height]), [[320, 17]]);
  const pixels = texturePixels[0].data;
  assert.ok(pixels.some((channel, i) => i % 4 === 3 && channel > 0 && channel < 255));
  assert.ok(pixels.every(channel => channel % 17 === 0));
  assert.deepEqual(drawn, [[surfaces[1], -320, 0, 1], [surfaces[1], -320, 0, 128 / 255]]);

  // A grant during gameplay must replace the cached texture for this same spell.
  let scans = 0;
  const reference = text => {
    assert.equal(text, '月A');
    scans++;
    return new Uint8Array(662 * 36);
  };
  paint(target, '月A', pose, 'Original Mincho', reference);
  paint(target, '月A', pose, 'Original Mincho', reference);
  assert.equal(scans, 1);
  assert.equal(calls.length, 2);
  assert.equal(texturePixels.length, 2);
});