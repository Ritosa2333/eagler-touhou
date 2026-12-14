import assert from 'node:assert/strict';
import {test} from 'node:test';
import {PC98_FRAME, pc98Palette, fadePixels, fadeStep} from './pc98-palette.mjs';

test('PC-98 packed palette applies tone, then clips in four-bit DAC space', () => {
  const rgb = new Uint8Array(48);
  rgb.set([15, 9, 2], 3);
  assert.equal(pc98Palette(rgb)[1], 0xff2299ff);
  assert.equal(pc98Palette(rgb, 50, 5)[1], 0xff114455);
});

test('PC-98 fade supports an in-place RGBA frame and holds the terminal level', () => {
  const frame = Uint8ClampedArray.of(255, 136, 16, 0, 17, 34, 51, 128);
  fadePixels(frame, frame, fadeStep(4.5 * PC98_FRAME), false);
  assert.deepEqual([...frame], [187, 68, 0, 255, 0, 0, 0, 255]);
  assert.equal(fadeStep(-1), 0);
  assert.equal(fadeStep(17 * PC98_FRAME), 15);
});
