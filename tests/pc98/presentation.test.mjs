import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { ordinaryFrame } from '../../ports/th01/web/ordinary-frame.mjs';
import { PC98_FRAME } from '../../ports/th01/web/pc98-palette.mjs';

const root = resolve(import.meta.dirname, '../..');
for (const game of ['th01', 'th04']) {
  test(`${game} pc98 presentation: exercises the actual frame gate without a display-rate simulation claim`, async () => {
    if (game === 'th01') {
      const source = readFileSync(resolve(root, 'ports/th01/web/app.js'), 'utf8');
      const start = source.indexOf('function loop(now){'),
        end = source.indexOf('\nasync function startMusic', start);
      assert.ok(start >= 0 && end > start);
      for (const hz of [60, 120, 144]) {
        let samples = 0,
          ticks = 0,
          draws = 0;
        const context = {
          configuring: false,
          last: undefined,
          accumulator: 0,
          paused: false,
          scene: null,
          solo: true,
          document: { hidden: false },
          tick: PC98_FRAME,
          ordinaryFrame,
          buttons() {
            samples++;
            return [0, 0, 0];
          },
          performance: { now: () => 0 },
          core: {
            th_get: () => 1,
            th_step() {
              ticks++;
              context.needsDraw = true;
            },
          },
          horizontalTouch: { consume() {} },
          pressed: new Set(),
          logicMs: 0,
          steps: 0,
          playEffects() {},
          lastDraw: 0,
          needsDraw: true,
          present() {
            draws++;
            context.needsDraw = false;
          },
          musicWanted: false,
          statsAt: 1e12,
          requestAnimationFrame() {},
        };
        runInNewContext(source.slice(start, end) + ';globalThis.frame=loop;', context);
        context.frame(0);
        for (let n = 1; n <= hz * 10; n++) context.frame((n * 1000) / hz);
        assert.equal(ticks, Math.floor(10000 / PC98_FRAME), `${hz} Hz`);
        assert.equal(samples, ticks);
        assert.ok(draws > 0 && draws <= 600, `${hz} Hz: ${draws} draws`);
        context.paused = true;
        context.needsDraw = true;
        context.frame(10020);
        const pauseDraws = draws;
        for (let n = 1; n <= hz; n++) context.frame(10020 + (n * 1000) / hz);
        assert.equal(draws, pauseDraws, 'a clean paused frame is not redrawn');
        context.paused = false;
        const advance = time => {
          const before = ticks;
          context.frame(time);
          assert.equal(samples, ticks);
          return ticks - before;
        };
        for (const gap of [100, 1000]) {
          context.accumulator = 0;
          const due = context.last + gap;
          assert.deepEqual([due, due, due + PC98_FRAME].map(advance), [1, 0, 1]);
        }
        context.document.hidden = true;
        assert.equal(advance(context.last + 1000), 0);
        context.document.hidden = false;
        assert.equal(advance(context.last), 0);
        assert.equal(advance(context.last + PC98_FRAME), 1);

        context.solo = false;
        context.accumulator = 0;
        const due = context.last + 100;
        assert.deepEqual([due, due, due + PC98_FRAME].map(advance), [5, 0, 1], 'local co-op keeps its budget');
      }
    } else {
      const { createFrameGate } = await import(
        new URL(`../../ports/${game}/web/frame-limit.js`, import.meta.url)
      );
      for (const hz of [60, 120, 144]) {
        const due = createFrameGate();
        let frames = 0;
        for (let n = 0; n < hz * 10; n++) if (due((n * 1000) / hz)) frames++;
        assert.equal(frames, 600);
        assert.equal(due(NaN), false);
        assert.equal(due(-1), true);
      }
    }
  });
}
