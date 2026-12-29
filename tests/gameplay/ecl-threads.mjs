import test from 'node:test';
import assert from 'node:assert/strict';
import { ins, call, resource } from './ecl-fixtures.mjs';
export function testEclThreads(game, helpers, addresses) {
  const {
    core,
    oracle,
    memory,
    string,
    report
  } = helpers;
  function spawn(op, name, values, refs = 0, time = 0) {
    let b = call(name, values, refs);
    if (op === 16) {
      const start = 20 + b.readUInt32LE(16);
      b = Buffer.concat([b.subarray(0, start), b.subarray(start + 4)]);
      b.writeUInt16LE(b.length, 6);
    }
    b.writeUInt16LE(op, 4);
    b.writeInt32LE(time);
    return b;
  }
  test(game + ' concurrent scripts reproduce native list order, next-tick spawn, kill and completion', async () => {
    const c = await core(),
      m = await oracle(),
      owner = m.allocate(0x1210),
      native = owner + 16,
      prNative = m.allocate(0x90),
      defs = m.allocate(4 * 8),
      rate = m.allocate(4),
      wrapper = m.allocate(32);
    m.u32(native + 0x1018, owner);
    m.u32(owner + 12, native);
    m.u32(owner + 0x11f8, prNative);
    m.u32(prNative + 8, 4);
    m.u32(prNative + 0x8c, defs);
    const wrapperCode = Buffer.from([0xf3, 0x0f, 0x10, 0x0d, 0, 0, 0, 0, 0xe8, 0, 0, 0, 0, 0xc3]);
    wrapperCode.writeUInt32LE(rate, 4);
    wrapperCode.writeInt32LE(addresses.execute - wrapper - 13, 9);
    m.write(wrapper, wrapperCode);
    m.f32(rate, 1);
    let frames = 0,
      checks = 0;
    try {
      for (let sample = 0; sample < 64; sample++) for (const killAll of [0, 1]) {
        const scripts = {
          alpha: Buffer.concat([ins(40, [16]), ins(42, [0], 1), ins(42, [7]), ins(50), ins(43, [4], 1), spawn(16, 'beta', [['i', 'i', 17], ['i', 'i', 9]]), ins(10, [], 0, 4)]),
          beta: Buffer.concat([ins(40, [8]), ins(42, [0], 1), ins(42, [2]), ins(54), ins(43, [4], 1), ins(10, [], 0, 3)]),
          gamma: Buffer.concat([ins(40, [8]), ins(42, [sample + 17]), ins(43, [0], 1), ins(10, [], 0, 6)]),
          main: Buffer.concat([ins(40, [16]), spawn(16, 'alpha', [['i', 'i', 7], ['i', 'i', sample + 3]]), spawn(15, 'gamma', []), ins(20, [7, 6]), ins(18, [7]), ins(19, [7]), ins(killAll ? 21 : 17, killAll ? [] : [-1], 0, 2), ins(10, [], 0, 10)])
        };
        const {
            bytes,
            names
          } = resource(scripts),
          pr = c.program_create(),
          p = c.allocate(bytes.length),
          nr = m.allocate(bytes.length),
          name = c.allocate(5);
        memory(c, p, bytes.length).set(bytes);
        memory(c, name, 5).set(Buffer.from('main\0'));
        assert.equal(c.program_attach(pr, p, bytes.length), 0);
        m.write(nr, bytes);
        names.forEach((name, i) => {
          const text = m.allocate(name.length + 1);
          m.write(text, Buffer.from(name + '\0'));
          m.u32(defs + i * 8, text);
          m.u32(defs + i * 8 + 4, nr + bytes.readUInt32LE(36 + i * 4));
        });
        m.view(native, 0x11e8).fill(0);
        m.u32(native + 0x1018, owner);
        m.u32(owner + 12, native);
        m.u32(native + 4, 3);
        m.u32(native + 8, 0);
        m.view(native + 0x1020, 1)[0] = 255;
        m.u32(owner + 0x11fc, native);
        m.u32(owner + 0x1200, 0);
        m.u32(owner + 0x1204, 0);
        m.u32(owner + 0x1208, 0);
        const threads = c.ecl_threads_create(pr);
        assert.equal(c.ecl_threads_start(threads, name, 255), 1);
        for (let frame = 0; frame < 16; frame++) {
          const expected = m.call(wrapper, {
              ecx: owner
            }) | 0,
            actual = c.ecl_threads_step(threads, 1),
            label = JSON.stringify({
              sample,
              killAll,
              frame
            });
          assert.equal(actual, expected, label + ' return');
          const contexts = [];
          for (let node = owner + 0x11fc; node; node = m.u32(node + 4)) contexts.push(m.u32(node));
          assert.equal(c.ecl_threads_count(threads), contexts.length, label + ' count');
          contexts.forEach((np, index) => {
            const ctx = c.ecl_threads_at(threads, index);
            assert.equal(string(c, c.ecl_context_error(ctx)), '', label + ' error');
            assert.deepEqual(Buffer.from(memory(c, c.ecl_context_state(ctx), 12)), Buffer.from(m.bytes(np, 12)), label + ' cursor/time ' + index);
            assert.equal(c.ecl_context_field(ctx, 0), m.i32(np + 0x100c), label + ' stack cursor ' + index);
            assert.equal(c.ecl_context_field(ctx, 1), m.i32(np + 0x1010), label + ' local base ' + index);
            assert.deepEqual(Buffer.from(memory(c, c.ecl_context_stack(ctx), 4096)), Buffer.from(m.bytes(np + 12, 4096)), label + ' stack ' + index);
            assert.equal(c.ecl_thread_field(ctx, 0), m.i32(np + 0x1014), label + ' identifier ' + index);
            assert.equal(c.ecl_thread_field(ctx, 1), m.i32(np + 0x101c), label + ' state ' + index);
            assert.equal(c.ecl_thread_field(ctx, 2) >>> 0, m.u32(np + 0x11e4), label + ' flags ' + index);
            checks += 7;
          });
          frames++;
          if (actual === -1) break;
        }
        c.ecl_threads_delete(threads);
        c.program_delete(pr);
        addresses.release(c, name);
        addresses.release(c, p);
      }
      report('ecl-threads', {
        passed: true,
        checks,
        frames,
        originalFunctions: addresses.functions,
        scope: 'Script list ordering, lifecycle and context state. Rendering and enemy world updates remain unverified.'
      });
    } finally {
      m.close();
    }
  });
}
