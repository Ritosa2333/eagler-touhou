import test from 'node:test';
import assert from 'node:assert/strict';
import {textureOracle} from './texture-oracle.mjs';

// Entries follow the texture IDs accepted by the comparison module. The two
// optional SDK formats are A8R3G3B2 and A8, introduced after the first five.
const formats = [null, 21, 25, 23, 20, 26, 29, 28];
const stride = [0, 4, 2, 2, 3, 2, 2, 1];

export function testTexturePixels(game, {
  core, oracle, memory, report, graphicsOracle,
  release = (c, p) => c.release(p), formatCount = 7,
}) {
  assert.ok(formatCount === 5 || formatCount === 7);
  const ids = Array.from({length: formatCount}, (_, i) => i + 1);
  const packed = ids.filter(i => stride[i] === 2);

  test(game + ' texture channels match every packed 16-bit original pixel value', async () => {
    const c = await core(), m = await oracle();
    const input = c.allocate(131072), out = c.allocate(262144);
    try {
      const reference = textureOracle(m, graphicsOracle(m));
      const bytes = Buffer.alloc(131072);
      for (let i = 0; i < 65536; ++i) bytes.writeUInt16LE(i, i * 2);
      memory(c, input, bytes.length).set(bytes);
      let checks = 0;
      for (const id of packed) {
        const expected = reference.convert(bytes, 256, 256, formats[id], 21, 2, 4);
        assert.equal(c.texture_decode(id, 256, 256, input, bytes.length, out), 1);
        const actual = memory(c, out, 262144);
        for (let pixel = 0; pixel < 65536; ++pixel) {
          for (const channel of [0, 1, 2, 3]) {
            const original = [2, 1, 0, 3][channel];
            assert.equal(actual[pixel * 4 + channel], expected[pixel * 4 + original],
              'format=' + id + ' pixel=' + pixel.toString(16) + ' channel=' + channel);
            ++checks;
          }
        }
      }
      report('texture-pixels', {passed: true, checks, pixels: 65536 * packed.length, packed});
    } finally {
      m.close();
      release(c, input);
      release(c, out);
    }
  });

  test(game + ' texture storage conversion and padded rows match original surface writes', async () => {
    const c = await core(), m = await oracle();
    const p = c.allocate(262144), out = c.allocate(524288);
    try {
      const reference = textureOracle(m, graphicsOracle(m));
      const w = 128, h = 32;
      let checks = 0;
      for (const input of ids) for (const output of ids) {
        const bytes = Buffer.alloc(w * h * stride[input]);
        for (let i = 0; i < bytes.length; ++i) bytes[i] = (i * 47 + (i >>> 4) * 113) & 255;
        memory(c, p, bytes.length).set(bytes);
        const expected = reference.convert(bytes, w, h, formats[input], formats[output], stride[input], stride[output]);
        const size = c.texture_image(input, output, w, h, w, h, p, bytes.length, out);
        assert.equal(size, expected.length);
        assert.deepEqual(Buffer.from(memory(c, out, size)), expected, 'conversion ' + input + '->' + output);
        ++checks;
        const padded = c.texture_image(input, output, w, h, w + 7, h + 5, p, bytes.length, out);
        const rowSize = (w + 7) * stride[output];
        assert.equal(padded, rowSize * (h + 5));
        const actual = Buffer.from(memory(c, out, padded));
        for (let y = 0; y < h + 5; ++y) {
          const row = actual.subarray(y * rowSize, (y + 1) * rowSize);
          const used = y < h ? w * stride[output] : 0;
          if (used) assert.deepEqual(row.subarray(0, used), expected.subarray(y * used, (y + 1) * used));
          assert.ok(row.subarray(used).every(v => v === 0), 'nonzero padding at row ' + y);
        }
        ++checks;
      }
      report('texture-storage', {passed: true, checks, pairs: ids.length ** 2});
    } finally {
      m.close();
      release(c, p);
      release(c, out);
    }
  });
}
