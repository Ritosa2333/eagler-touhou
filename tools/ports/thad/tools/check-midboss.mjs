/** Run the original Lunatic practice route through the first midboss at 4x CPU slowdown. */
import assert from 'node:assert/strict';
import {profileStage} from './profile-stage.mjs';

async function flyRoute(page, frame) {
  const bombs = new Set([9, 17, 23, 27, 30]);
  await page.keyboard.down('z');
  await page.keyboard.down('ShiftLeft');
  try {
    for (let wave = 0; wave < 33; wave++) {
      const direction = wave % 2 ? 'ArrowRight' : 'ArrowLeft';
      await page.keyboard.down(direction);
      try {
        await frame.waitForFunction(target => {
          const {phase, errors, stage} = window.ph3Diagnostics;
          if (phase === 'error') throw Error(errors.at(-1));
          return stage?.frame >= target;
        }, 260 + wave * 96, {timeout: 15_000});
      } finally {
        await page.keyboard.up(direction);
      }
      if (bombs.has(wave)) await page.keyboard.press('x', {delay: 100});
    }
  } finally {
    await page.keyboard.up('ShiftLeft');
    await page.keyboard.up('z');
  }
}

export async function checkMidboss(page, frame, tap, tick) {
  await frame.locator('#canvas').click();
  await tap('ArrowDown'); // Extra is locked in this native save. Practice is the next selectable item.
  await tap('z');
  await frame.waitForFunction(() => window.ph3Diagnostics.messages.some(line => line.includes('rank_select00.png')));
  await tick(80);
  await tap('ArrowDown');
  await tap('ArrowDown'); // Normal to Lunatic.
  for (let attempt = 0; attempt < 45; attempt++) {
    if (await frame.evaluate(() => window.ph3Diagnostics.stage?.frame >= 150)) break;
    await page.keyboard.press('z', {delay: 90});
    await page.waitForTimeout(450);
  }
  const stage = await frame.evaluate(() => window.ph3Diagnostics.stage);
  assert.ok(stage?.index === 1 && stage.lives >= 7, 'Expected Stage 1 Lunatic Practice with the original practice lives');
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Emulation.setCPUThrottlingRate', {rate: 4});
    const [timing] = await Promise.all([
      profileStage(frame, {start: 2100, end: 3340, replay: false}), flyRoute(page, frame),
    ]);
    const result = await frame.evaluate(() => {
      const {errors, stage, messages} = window.ph3Diagnostics;
      return {errors, stage, midbossLoaded: messages.some(line => line.includes('boss01/MidNormal01.dnh'))};
    });
    assert.ok(result.midbossLoaded && result.stage.frame >= 3340, 'Original midboss script must run past its timer initialization');
    assert.deepEqual(result.errors, []);
    return {...result, timing};
  } finally {
    await cdp.send('Emulation.setCPUThrottlingRate', {rate: 1});
    await cdp.detach();
  }
}
