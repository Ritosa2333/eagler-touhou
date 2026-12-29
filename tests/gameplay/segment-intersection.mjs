import test from 'node:test';
import assert from 'node:assert/strict';
export function testSegmentIntersection(game, helpers, addresses) {
  const {
    core,
    oracle,
    memory,
    report
  } = helpers;
  test(game + ' segment intersections preserve original reflection crossing and degenerate branches', async () => {
    const c = await core(),
      m = await oracle(),
      points = c.allocate(32),
      result = c.allocate(8),
      np = m.allocate(32),
      nr = m.allocate(8),
      wrapper = m.allocate(32);
    const code = Buffer.from([0xf3, 0x0f, 0x10, 0x15, 0, 0, 0, 0, 0xf3, 0x0f, 0x10, 0x1d, 0, 0, 0, 0, 0xe9, 0, 0, 0, 0]);
    code.writeUInt32LE(np, 4);
    code.writeUInt32LE(np + 4, 12);
    code.writeInt32LE(addresses.intersect - wrapper - code.length, 17);
    m.write(wrapper, code);
    const bits = f => {
      const b = Buffer.alloc(4);
      b.writeFloatLE(f);
      return b.readUInt32LE();
    };
    let cases = 0;
    try {
      for (let i = 0; i < 16384; i++) {
        const p = [(i % 31 - 15) * 17.125, (i % 23 - 11) * 21.5, (i % 7 - 3) * 128, (i % 19 - 9) * 54.25, (i % 43 - 21) * 7.625, (i % 29 - 14) * 13.875, (i % 37 - 18) * 9.25, (i % 17 - 8) * 32.125].map(Math.fround);
        if (i % 8 === 0) {
          p[0] = p[2] = 192;
          p[1] = -192;
          p[3] = 640;
        }
        if (i % 8 === 1) {
          p[0] = -256;
          p[2] = 256;
          p[1] = p[3] = 0;
        }
        if (i % 8 === 2) {
          p[0] = p[2] = -192;
          p[4] = p[6] = Math.fround(-192 + i % 3 * .0004);
        }
        if (i % 8 === 3) {
          p[0] = p[4];
          p[1] = p[5];
        }
        if (i % 8 === 4) {
          p[2] = p[6];
          p[3] = p[7];
        }
        if (i % 8 === 5) {
          p[1] = p[3] = p[5] = p[7] = 0;
        }
        if (i % 8 === 6) {
          p[2] = p[0];
          p[3] = p[1];
        }
        let dv = new DataView(c.memory.buffer);
        for (let k = 0; k < 8; k++) {
          dv.setFloat32(points + k * 4, p[k], true);
          m.f32(np + k * 4, p[k]);
        }
        memory(c, result, 8).fill(0x55);
        m.view(nr, 8).fill(0x55);
        const expected = m.call(wrapper, {
            ecx: nr,
            edx: nr + 4,
            args: p.slice(2).map(bits)
          }),
          actual = c.segment_intersection(points, points + 8, points + 16, points + 24, result);
        assert.equal(actual, expected, i + ' result ' + p);
        assert.deepEqual(Buffer.from(memory(c, result, 8)), Buffer.from(m.bytes(nr, 8)), i + ' crossing ' + p);
        cases++;
      }
      report('segment-intersection', {
        passed: true,
        cases,
        originalFunctions: addresses.functions,
        scope: 'Unchanged original segment crossing, float arithmetic order, collinear bounds, exact endpoints, near-vertical and degenerate segments and unchanged output on failure. Used by moving-laser boundary reflection.'
      });
    } finally {
      addresses.release(c, points);
      addresses.release(c, result);
      m.close();
    }
  });
}
