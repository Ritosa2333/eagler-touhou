/** Probe the signal immediately before the browser's output in a fresh test profile. */
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

export function installAudioProbe() {
  const {connect, disconnect} = AudioNode.prototype;
  const meters = new Map();
  AudioNode.prototype.connect = function (target, ...rest) {
    if (target !== this.context.destination) return connect.call(this, target, ...rest);
    let meter = meters.get(this.context);
    if (!meter) {
      meter = this.context.createAnalyser();
      meter.fftSize = 4096;
      connect.call(meter, target);
      meters.set(this.context, meter);
    }
    connect.call(this, meter, ...rest);
    return target;
  };
  AudioNode.prototype.disconnect = function (...args) {
    if (args[0] === this.context.destination && meters.has(this.context)) args[0] = meters.get(this.context);
    return disconnect.apply(this, args);
  };
  window.thadAudioMeters = meters;
}

export async function setAudioLevels(page, frame, music, effects) {
  const toggle = page.locator('.game-settings-toggle:visible').first();
  await toggle.click();
  const sliders = page.locator('.game-settings-popover:visible').getByRole('slider');
  for (const [i, value] of [music, effects].entries()) {
    const slider = sliders.nth(i);
    await slider.press(value ? 'End' : 'Home');
    assert.equal(Number(await slider.getAttribute('aria-valuenow')), value);
  }
  await toggle.click();
  await frame.locator('#canvas').click();
  await page.waitForTimeout(320); // Drain samples queued under the previous gain.
}

async function capture(frame, seconds = 0.65) {
  return frame.evaluate(async seconds => {
    const meters = [...window.thadAudioMeters, ...((parent !== window && parent.thadAudioMeters) || [])];
    let peak = 0, pcm, sampleRate, running = false;
    const end = performance.now() + 1000 * seconds;
    do {
      for (const [context, meter] of meters) {
        if (context.state !== 'running') continue;
        running = true;
        const data = new Float32Array(meter.fftSize);
        meter.getFloatTimeDomainData(data);
        let maximum = 0;
        for (const sample of data) maximum = Math.max(maximum, Math.abs(sample));
        if (maximum > peak) { peak = maximum; pcm = Array.from(data); sampleRate = context.sampleRate; }
      }
      await new Promise(resolve => setTimeout(resolve, 16));
    } while (performance.now() < end);
    return {peak, pcm, sampleRate, running};
  }, seconds);
}

export async function checkPauseAudio(frame) {
  const {peak} = await capture(frame);
  assert.ok(peak < 0.00001, 'Paused stage must stop the music, peak ' + peak);
  return peak;
}

export function checkResumedStageAudio(frame, output) {
  return musicSample(frame, output, 'stage1-resumed');
}

async function musicSample(frame, output, track) {
  const {peak, pcm, sampleRate, running} = await capture(frame);
  assert.ok(running && peak > 0.002, track + ' music must reach the browser output, peak ' + peak);
  await writeFile(resolve(output, track + '-' + sampleRate + '.f32'), Buffer.from(new Float32Array(pcm).buffer));
  return peak;
}

export async function checkTitleAudio(page, frame, output) {
  // The Launcher start button must unlock the title, even before clicking in the game.
  const title = await musicSample(frame, output, 'title');
  await setAudioLevels(page, frame, 0, 100);
  const mutedTitle = (await capture(frame)).peak;
  assert.ok(mutedTitle < 0.00001, 'Muting music must silence the idle title, peak ' + mutedTitle);
  const cursor = capture(frame);
  await page.keyboard.press('ArrowDown', {delay: 85});
  const cursorPeak = (await cursor).peak;
  assert.ok(cursorPeak > 0.002, 'Menu cursor must remain audible with music muted');
  await setAudioLevels(page, frame, 0, 0);
  const mutedCursor = capture(frame);
  await page.keyboard.press('ArrowUp', {delay: 85});
  assert.ok((await mutedCursor).peak < 0.00001, 'Muting effects must silence the menu cursor');
  await setAudioLevels(page, frame, 100, 0);
  const musicOnly = await musicSample(frame, output, 'title');
  await frame.evaluate(() => window.ph3Runtime.SDL3.audioContext.suspend());
  await frame.locator('#canvas').click();
  await frame.waitForFunction(() => window.ph3Runtime.SDL3.audioContext.state === 'running');
  const resumed = (await capture(frame)).peak;
  assert.ok(resumed > 0.002, 'Title music must return after the browser resumes audio');
  await setAudioLevels(page, frame, 100, 100);
  return {title, mutedTitle, cursor: cursorPeak, musicOnly, resumed};
}

export async function checkStageAudio(page, frame, output) {
  await setAudioLevels(page, frame, 100, 0);
  const music = await musicSample(frame, output, 'stage1');
  await setAudioLevels(page, frame, 0, 100);
  await page.keyboard.down('z');
  let shots;
  try { shots = (await capture(frame)).peak; }
  finally { await page.keyboard.up('z'); }
  assert.ok(shots > 0.002, 'Firing must produce audio with stage music muted');
  await setAudioLevels(page, frame, 0, 0);
  await page.keyboard.down('z');
  let muted;
  try { muted = (await capture(frame)).peak; }
  finally { await page.keyboard.up('z'); }
  assert.ok(muted < 0.00001, 'Muting both channels must silence firing, peak ' + muted);
  await setAudioLevels(page, frame, 100, 100);
  return {music, shots, muted};
}

export async function checkGameOverAudio(page, frame, output, tap, tick) {
  await setAudioLevels(page, frame, 100, 0);
  await frame.evaluate(() => {
    // Give the isolated browser test a way to trigger the original death flow.
    // Only the test browser's in-memory Stage 1 script is edited.
    const fs = window.ph3Runtime.FS;
    const path = '/game/script/stg/stage01/Stage01.dnh';
    const bytes = fs.readFile(path);
    const wide = bytes[0] === 0xff && bytes[1] === 0xfe;
    const encode = text => wide
      ? Uint8Array.from([...text].flatMap(char => [char.charCodeAt(0), 0]))
      : new TextEncoder().encode(text);
    const mainLoop = encode('@MainLoop');
    const start = bytes.findIndex((byte, index) => byte === mainLoop[0] &&
      mainLoop.every((value, offset) => bytes[index + offset] === value));
    const brace = start < 0 ? -1 : bytes.indexOf(123, start + mainLoop.length);
    if (brace < 0) throw Error('Could not locate the Stage 1 main loop');
    const insertion = brace + (wide ? 2 : 1);
    const death = encode('\nif (GetKeyState(KEY_H) == KEY_PUSH) { SetPlayerLife(0);' +
      ' CreateShotA1(GetPlayerX(), GetPlayerY(), 0, 0, 1, 0); }\n');
    const updated = new Uint8Array(bytes.length + death.length);
    updated.set(bytes.subarray(0, insertion));
    updated.set(death, insertion);
    updated.set(bytes.subarray(insertion), insertion + death.length);
    fs.writeFile(path, updated);
  });

  for (let attempt = 0; attempt < 22; attempt++) {
    if (await frame.evaluate(() => window.ph3Diagnostics.stage?.playerPresent)) break;
    await tap('z');
    await tick(20);
  }
  const waitForStageMusic = () => frame.waitForFunction(() => {
    const {stage, errors} = window.ph3Diagnostics;
    if (errors.length) throw Error(errors.at(-1));
    return stage?.index === 1 && stage.playerState === 0 && stage.frame >= 130 && stage.frame < 475;
  }, null, {timeout: 20_000});
  const loseStage = async () => {
    await tap('h');
    await frame.waitForFunction(() => window.ph3Diagnostics.stage?.playerState === 3,
      null, {timeout: 10_000}); // Native STATE_END.
    await tick(135);
  };
  const record = async name => ({
    peak: await musicSample(frame, output, name),
    voices: await frame.evaluate(() => window.ph3Diagnostics.audioMusicVoices),
  });

  await waitForStageMusic();
  await loseStage();
  const defeated = await record('game-over');
  await tap('ArrowUp'); // Continue wraps to Retry.
  await tap('z');
  await waitForStageMusic();
  const retry = await record('stage1-retry');
  await loseStage();
  await tap('ArrowDown'); // Continue to End.
  await tap('z');
  await tick(160);
  const title = await record('title-returned');
  await page.screenshot({path: resolve(output, 'title-after-game-over.png')});

  assert.deepEqual([defeated.voices, retry.voices, title.voices], [1, 1, 1],
    'Game Over music must stop on both Retry and End');
  return {defeated, retry, title};
}
