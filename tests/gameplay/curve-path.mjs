import test from 'node:test';
import assert from 'node:assert/strict';
import { bits } from './ecl-fixtures.mjs';
export function testCurvePath(game, helpers, addresses) {
  const {
    core,
    oracle,
    memory,
    report,
    enableNativeMath
  } = helpers;
  test(game + ' curve laser paths preserve original direct and preceding-sample arithmetic', async () => {
    const c = await core(),
      m = await oracle(),
      s = c.curve_path_segment_create(),
      out = c.curve_path_sample_create(),
      newer = c.curve_path_sample_create(),
      ns = m.allocate(60),
      no = m.allocate(20),
      nn = m.allocate(20);
    enableNativeMath(m);
    let checks = 0,
      cases = 0;
    try {
      for (let i = 0; i < 4096; i++) {
        const mode = i % 4 === 3 ? 1 : i % 4,
          values = [[0, 8, (i % 7 - 3) * .25], [1, 12, 1000000], [2, 16, mode], [3, 20, Math.fround(Math.cos((i % 53 - 26) * .125))], [4, 32, (i % 71 - 35) * 2.125], [5, 44, (i % 53 - 26) * .125], [6, 48, (i % 31 - 15) * .125], [7, 52, (i % 13 - 6) * .03125], [8, 56, mode === 1 && i % 4 === 1 ? -991 : (i % 19 - 9) * .03125]];
        m.view(ns, 60).fill(0);
        for (const [field, off, v] of values) {
          const dv = new DataView(c.memory.buffer),
            p = c.curve_path_segment_field(s, field);
          if (field === 2) {
            dv.setInt32(p, v, true);
            m.i32(ns + off, v);
          } else {
            dv.setFloat32(p, v, true);
            m.f32(ns + off, v);
          }
        }
        for (const [field, off, arr] of [[3, 20, [Math.fround(Math.cos((i % 53 - 26) * .125)), Math.fround(Math.sin((i % 53 - 26) * .125)), (i % 5 - 2) * .125]], [4, 32, [(i % 71 - 35) * 2.125, (i % 29 - 14) * 3.75, (i % 11 - 5) * .25]]]) {
          for (let k = 0; k < 3; k++) {
            new DataView(c.memory.buffer).setFloat32(c.curve_path_segment_field(s, field) + k * 4, arr[k], true);
            m.f32(ns + off + k * 4, arr[k]);
          }
        }
        const time = Math.fround((i % 65 - 2) * .625),
          label = JSON.stringify({
            i,
            mode,
            time
          });
        memory(c, out, 20).fill(0x55);
        m.view(no, 20).fill(0x55);
        m.call(addresses.evaluate, {
          ecx: ns,
          args: [no, no + 16, no + 12, bits(time)]
        });
        assert.equal(c.curve_path_evaluate(s, time, out), 1);
        assert.deepEqual(Buffer.from(memory(c, out, 20)), Buffer.from(m.bytes(no, 20)), label + ' direct');
        checks++;
        const data = Buffer.alloc(20);
        [(i % 43 - 21) * 3.125, (i % 17 - 8) * 2.75, (i % 7 - 3) * .25, (i % 61 - 30) * .0625, (i % 23 - 11) * .25].forEach((v, k) => data.writeFloatLE(v, k * 4));
        memory(c, newer, 20).set(data);
        m.write(nn, data);
        memory(c, out, 20).fill(0x55);
        m.view(no, 20).fill(0x55);
        m.call(addresses.preceding, {
          ecx: ns,
          args: [no, no + 16, no + 12, nn, bits(data.readFloatLE(16)), bits(data.readFloatLE(12)), bits(time)]
        });
        assert.equal(c.curve_path_preceding(s, time, newer, out), 1);
        assert.deepEqual(Buffer.from(memory(c, out, 20)), Buffer.from(m.bytes(no, 20)), label + ' preceding');
        checks++;
        cases++;
      }
      report('curve-path-sampling', {
        passed: true,
        cases,
        checks,
        originalFunctions: addresses.functions,
        scope: 'Unchanged original direct and preceding curve-path sampling: linear, scalar/vector acceleration and angular motion, negative/fractional time, angle normalization, original scalar preceding-speed behavior, three-dimensional direction and origin. Not yet complete curve laser scene or world verification.'
      });
    } finally {
      c.curve_path_segment_delete(s);
      c.curve_path_sample_delete(out);
      c.curve_path_sample_delete(newer);
      m.close();
    }
  });
}
