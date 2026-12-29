import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';

const root = resolve(import.meta.dirname, '../..');
for (const game of ['th01', 'th04']) {
  test(`${game} pc98 presentation: exercises the actual frame gate without a display-rate simulation claim`, async () => {
    if (game === 'th01') {
      const source = readFileSync(resolve(root, 'ports/th01/web/app.js'), 'utf8');
      const start = source.indexOf('function loop(now){'),
        end = source.indexOf('\nasync function startMusic', start);
      assert.ok(start >= 0 && end > start);
      for (const hz of [60, 120, 144]) {
        let ticks = 0,
          draws = 0;
        const context = {
          configuring: false,
          last: 0,
          accumulator: 0,
          paused: false,
          scene: null,
          solo: true,
          document: { hidden: false },
          tick: 1000 / 60,
          buttons: () => [],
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
        for (let n = 1; n <= hz * 10; n++) context.frame((n * 1000) / hz);
        assert.ok(Math.abs(ticks - 600) <= 2, `${hz} Hz: ${ticks} logic steps`);
        assert.ok(draws > 0 && draws <= 600, `${hz} Hz: ${draws} draws`);
        context.paused = true;
        context.needsDraw = true;
        context.frame(10020);
        const pauseDraws = draws;
        for (let n = 1; n <= hz; n++) context.frame(10020 + (n * 1000) / hz);
        assert.equal(draws, pauseDraws, 'a clean paused frame is not redrawn');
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
