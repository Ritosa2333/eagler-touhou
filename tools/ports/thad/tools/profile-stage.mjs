/** Optional benchmark hooks, installed only in a fresh validation browser. */
import assert from 'node:assert/strict';

export function installProfileHooks() {
  window.__thadWorkSample = milliseconds => window.thadSamples?.work.push(milliseconds);
  window.__thadFrameSample = (start, duration, steps, presented, queued) => {
    const capture = window.thadSamples;
    if (!capture) return;
    const stage = window.ph3Diagnostics.stage;
    if (!stage) return;
    capture.frames.push([start, duration, steps, presented, queued, stage.frame, stage.enemies, stage.enemyShots]);
    // The runtime publishes stage state every 100 ms. Compare matching replay
    // ticks across builds, independently of each run's presentation cadence.
    if (stage.replay && capture.checkpoints.at(-1)?.[0] !== stage.frame) {
      capture.checkpoints.push([stage.frame, stage.x, stage.y, stage.lives, stage.spells,
        stage.score, stage.enemies, stage.enemyShots, stage.playerShots, stage.playerState]);
    }
  };
}

export async function recordRoute(page, frame) {
  await page.keyboard.down('ShiftLeft');
  try {
    // Keep firing while crossing the lower part of the playfield in both directions.
    for (let i = 0; i < 16; i++) {
      const key = i % 2 ? 'ArrowRight' : 'ArrowLeft';
      await page.keyboard.down(key);
      try {
        await frame.waitForFunction(target => window.ph3Diagnostics.stage?.frame >= target,
          365 + 95 * i, {timeout: 15_000});
      } finally {
        await page.keyboard.up(key);
      }
    }
  } finally {
    await page.keyboard.up('ShiftLeft');
  }
}

function distribution(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const quantile = p => sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];
  return {p50: quantile(0.5), p95: quantile(0.95), p99: quantile(0.99), max: sorted.at(-1)};
}

export async function profileStage(frame, {start = 120, end = 1650, replay = true} = {}) {
  const waitForTick = target => frame.waitForFunction(({target, replay}) => {
    const {phase, errors, stage} = window.ph3Diagnostics;
    if (phase === 'error') throw Error(errors.at(-1));
    return stage?.index === 1 && stage.replay === replay && stage.frame >= target;
  }, {target, replay}, {timeout: 120_000});
  await waitForTick(start);
  await frame.evaluate(() => { window.thadSamples = {work: [], frames: [], checkpoints: []}; });
  await waitForTick(end);
  const {work, frames, gpu, canvas, textureCache, checkpoints} = await frame.evaluate(() => {
    const capture = window.thadSamples;
    window.thadSamples = null;
    const canvas = document.querySelector('#canvas');
    const gl = canvas.getContext('webgl2');
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return {...capture, gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      canvas: [canvas.width, canvas.height], textureCache: window.ph3Diagnostics.textureCache};
  });
  assert.ok(work.length >= (end - start) * 0.85 && frames.length > 100);
  // Expand the compact browser samples after capture, outside the timed region.
  const callbacks = frames.map(([start, ms, ticks, presented, loadMs, stageFrame, enemies, enemyShots]) =>
    ({start, ms, ticks, presented, loadMs, stageFrame, enemies, enemyShots}));
  const first = callbacks[0], last = callbacks.at(-1);
  const presents = callbacks.filter(frame => frame.presented).map(frame => frame.start);
  const intervals = presents.slice(1).map((time, index) => time - presents[index]);
  const ticks = callbacks.slice(1).reduce((sum, frame) => sum + frame.ticks, 0);
  return {
    stageFrames: [first.stageFrame, last.stageFrame],
    logicTicks: work.length, canvas, gpu, textureCache,
    checkpoints,
    displayFps: 1000 * (presents.length - 1) / (presents.at(-1) - presents[0]),
    logicHz: 1000 * ticks / (last.start - first.start),
    logicMs: distribution(work),
    callbackMs: distribution(callbacks.map(frame => frame.ms)),
    presentGapMs: distribution(intervals),
    gapsAbove50Ms: intervals.filter(ms => ms > 50).length,
    maxQueuedLoadMs: Math.max(...callbacks.map(frame => frame.loadMs)),
    maxEnemies: Math.max(...callbacks.map(frame => frame.enemies)),
    maxEnemyShots: Math.max(...callbacks.map(frame => frame.enemyShots)),
    slowest: callbacks.sort((a, b) => b.ms - a.ms).slice(0, 6)
      .map(({stageFrame, ms, ticks}) => ({stageFrame, ms, ticks})),
  };
}
