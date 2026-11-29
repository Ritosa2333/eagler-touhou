/** Exercise the original menus and play stage one using physical browser key events. */
import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {checkPresentation} from './check-presentation.mjs';
import {installProfileHooks, profileStage, recordRoute} from './profile-stage.mjs';
import {checkMidboss} from './check-midboss.mjs';
import {
  checkGameOverAudio, checkPauseAudio, checkResumedStageAudio, checkStageAudio, checkTitleAudio,
  installAudioProbe, setAudioLevels,
} from './check-audio.mjs';

const [url, playwrightModule, executablePath, output, offlinePackage, mode, fixture] = process.argv.slice(2);
const profile = mode === '--profile', midboss = mode === '--midboss';
const gameOver = mode === '--game-over-audio';
if (mode && (!offlinePackage || !(profile || midboss || gameOver))) {
  throw Error('Expected an import ZIP followed by --profile [REPLAY], --midboss SCORE or --game-over-audio');
}
if (midboss && !fixture) throw Error('--midboss requires a native score file with Stage 1 Lunatic practice unlocked');
const replayFixture = profile ? fixture : undefined;
if (!output) throw Error('Usage: node tools/check-browser.mjs URL PLAYWRIGHT_MODULE BROWSER OUTPUT [IMPORT_ZIP]');
const {chromium} = await import(pathToFileURL(resolve(playwrightModule)).href);
const browser = await chromium.launch({executablePath, headless: true, args: ['--enable-webgl']});
const viewport = offlinePackage ? {width: 1280, height: 960} : {width: 960, height: 720};
const page = await browser.newPage({viewport, locale: 'zh-CN'});
if (profile || midboss) await page.addInitScript(installProfileHooks);
const checkAudio = Boolean(offlinePackage && !profile && !midboss);
if (checkAudio) await page.addInitScript(installAudioProbe);
const errors = [];
page.on('pageerror', err => errors.push(String(err)));
let frame = page.mainFrame();
const report = {url, viewport};
await mkdir(output, {recursive: true});

async function enterLauncher() {
  await page.waitForFunction(() => window.__eaglerBoot?.done === true);
  const launch = page.locator('#launch');
  await launch.waitFor({state: 'visible'});
  const firstUse = page.locator('#firstUseNoticeDialog[open] #firstUseNoticeCloseHint');
  await firstUse.click({timeout: 15_000});
  const originalLabel = await launch.innerText();
  await page.locator('#gamePackageImport').click();
  await page.locator('#gameDataImportWindow').waitFor({state: 'visible'});
  if (await page.locator('#transferImport').isVisible()) await page.locator('#transferImport').click();
  await page.locator('#gameDataImportInput').setInputFiles(resolve(offlinePackage));
  await page.waitForFunction(label => {
    const current = document.querySelector('#launch')?.innerText;
    return current && current !== label;
  }, originalLabel, {timeout: 120_000});
  report.installedAction = await launch.innerText();
  await page.screenshot({path: resolve(output, 'imported.png')});
  await openInstalled();
}

async function openInstalled() {
  await page.locator('#launch').click();
  const player = page.locator('#player.open');
  const confirm = page.locator('#decisionDialog[open] #decisionConfirm');
  for (let i = 0; i < 3; i++) {
    await confirm.or(player).first().waitFor({state: 'visible', timeout: 20_000});
    if (await confirm.isVisible()) await confirm.click();
    else break;
  }
  const iframe = page.locator('#gameFrame');
  await iframe.waitFor({state: 'visible'});
  const handle = await iframe.elementHandle();
  frame = await handle.contentFrame();
  await frame.waitForURL(target => target.pathname.endsWith('/runtime/thad/thad.html') &&
    target.searchParams.get('managedData') === '1', {timeout: 30_000});
  report.runtime = frame.url();
}

async function tick(count) {
  const start = await frame.evaluate(() => window.ph3Diagnostics.frames);
  await frame.waitForFunction(target => window.ph3Diagnostics.frames >= target, start + count, {timeout: 12_000});
}

async function importTestSave(path, file) {
  const bytes = Array.from(await readFile(file));
  await frame.evaluate(async ({path, bytes}) => {
    const fs = window.ph3Runtime.FS;
    fs.writeFile(path, new Uint8Array(bytes));
    await new Promise((yes, no) => fs.syncfs(false, err => err ? no(err) : yes()));
  }, {path, bytes});
}

async function reopenTitle() {
  await page.reload({waitUntil: 'domcontentloaded'});
  await page.waitForFunction(label => document.querySelector('#launch')?.innerText === label, report.installedAction);
  await openInstalled();
  await frame.waitForFunction(() => window.ph3Diagnostics?.frames >= 540, null, {timeout: 60_000});
}

async function tap(key) {
  await page.keyboard.press(key, {delay: 100});
  await tick(8);
}

async function saveReplay() {
  await tap('Escape');
  await frame.waitForFunction(() => window.ph3Diagnostics.stage?.paused);
  await tick(35);
  // Pause > Save replay and end > Yes, then enter A in slot 01 and select End.
  for (const key of ['ArrowDown', 'ArrowDown', 'z', 'ArrowUp', 'z']) await tap(key);
  await tick(90);
  for (const key of ['z', 'z', 'ArrowLeft', 'ArrowUp', 'z']) await tap(key);
  const path = '/savethad/replay/Package_replay01.dat';
  await frame.waitForFunction(path => window.ph3Runtime.FS.analyzePath(path).exists, path, {timeout: 8000});
  const bytes = await frame.evaluate(path => window.ph3Runtime.FS.stat(path).size, path);
  assert.ok(bytes > 0);
  return {path, bytes};
}

async function selectRecordedReplay() {
  await frame.locator('#canvas').click();
  // The original menu skips the locked Extra Start on a new profile.
  for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'z']) await tap(key);
  await tick(70);
  await tap('z');
}

const snapshot = () => frame.evaluate(() => {
  const d = window.ph3Diagnostics;
  const c = document.querySelector('canvas');
  const rect = c?.getBoundingClientRect();
  return {phase: d?.phase, frames: d?.frames ?? 0, presented: d?.presentedFrames ?? 0,
    stage: d?.stage, audioPeak: d?.audioPeak, audioSamples: d?.audioSamples, errors: d?.errors,
    canvas: c && [c.width, c.height], display: rect && [rect.width, rect.height], title: document.title,
    messages: d?.messages?.slice(-18)};
});
try {
  await page.goto(url, {waitUntil: 'domcontentloaded'});
  if (offlinePackage) await enterLauncher();
  else {
    await page.waitForFunction(() => window.ph3Runtime?.FS);
    await page.locator('#start').click();
  }
  await frame.waitForFunction(() => {
    const d = window.ph3Diagnostics;
    return d?.phase === 'error' || (d?.frames >= 425 && d.messages.some(m => /title00_d\.png/i.test(m)));
  }, null, {timeout: 120_000});
  report.title = await snapshot();
  assert.equal(report.title.phase, 'running', JSON.stringify(report.title.errors));
  assert.match(report.title.title, /Assassination Dictatorship/);
  assert.ok(report.title.presented > 100);
  if (offlinePackage) {
    const timing = await frame.evaluate(() => window.ph3Diagnostics.performance);
    assert.ok(timing.presentIntervalCount > 0 && timing.presentGapMsMax >= 10,
      'Runtime must measure the interval between presentations at the 60 Hz title');
    await page.waitForFunction(() =>
      Number(document.querySelector('#runtimeGapDiag')?.textContent.match(/gap (\d+)ms/)?.[1]) >= 10,
    null, {timeout: 5000});
  }
  assert.ok(await frame.evaluate(() => window.ph3Diagnostics.messages.some(m =>
    /フォント読み込み：.*Gabriola\.ttf/i.test(m))), 'The original menu font was not registered');
  report.logicalSize = await frame.evaluate(() => {
    const def = new TextDecoder('shift_jis').decode(window.ph3Runtime.FS.readFile('/game/th_dnh.def'));
    return ['width', 'height'].map(key => Number(def.match(new RegExp('^screen\\.' + key + '\\s*=\\s*(\\d+)', 'm'))?.[1]));
  });
  assert.deepEqual(report.logicalSize, [1280, 960]);
  await page.screenshot({path: resolve(output, 'title.png')});
  if (checkAudio) report.titleAudio = await checkTitleAudio(page, frame, output);
  if (!profile) report.presentation = await checkPresentation(page, frame, Boolean(offlinePackage));
  await frame.locator('#canvas').click();
  const until = Date.now() + 100_000;
  while (Date.now() < until) {
    const state = await snapshot();
    assert.equal(state.phase, 'running', JSON.stringify(state.errors));
    if (state.stage?.playerPresent && state.stage.frame >= 150) break;
    await page.keyboard.press('z', {delay: 100});
    await page.waitForTimeout(450);
  }
  const entered = await snapshot();
  assert.equal(entered.stage?.index, 1, JSON.stringify(entered.stage));
  assert.match(entered.stage.path, /stage01[\\/]stage01\.dnh$/i);
  assert.ok(entered.stage.playerPresent && entered.stage.frame >= 150);
  if (checkAudio) report.stageAudio = await checkStageAudio(page, frame, output);
  await page.keyboard.down('z');
  await page.keyboard.down('ArrowRight');
  try {
    await frame.waitForFunction(start => {
      const s = window.ph3Diagnostics?.stage;
      return s?.x > start + 25 && s.playerShots > 0 && s.enemies > 0;
    }, entered.stage.x, {timeout: 12_000});
    report.firing = await snapshot();
  } finally {
    await page.keyboard.up('ArrowRight');
  }
  try {
    await frame.waitForFunction(() => {
      const d = window.ph3Diagnostics;
      return d?.stage?.frame > 270 && d.stage.playerShots > 0 && d.audioPeak > 0 && d.audioSamples > 0;
    }, null, {timeout: 15_000});
    report.stage = await snapshot();
    await page.screenshot({path: resolve(output, 'stage1.png')});
    if (profile && !replayFixture) await recordRoute(page, frame);
  } finally {
    await page.keyboard.up('z');
  }
  assert.ok(report.stage.frames > report.title.frames);
  assert.ok(report.stage.canvas.every(x => x > 0));
  assert.ok(Math.abs(report.stage.display[0] / report.stage.display[1] - 4 / 3) < 0.01);
  if (!offlinePackage) assert.deepEqual(report.stage.canvas, [viewport.width, viewport.height]);
  assert.deepEqual(report.stage.errors, []);
  assert.deepEqual(errors, []);
  const emptyTextureFailures = await frame.evaluate(() =>
    window.ph3Diagnostics.messages.filter(line => /テクスチャ読み込み失敗\[\]/.test(line)));
  assert.deepEqual(emptyTextureFailures, []);
  // The original pause sound lasts longer than the pre-pause audio queue.
  // Mute effects to measure only the stage music during pause and resume.
  if (checkAudio) await setAudioLevels(page, frame, 100, 0);
  await page.keyboard.press('Escape', {delay: 100});
  await frame.waitForFunction(() => window.ph3Diagnostics.stage?.paused === true, null, {timeout: 5000});
  const pausedFrame = (await snapshot()).stage.frame;
  await page.waitForTimeout(650);
  assert.equal((await snapshot()).stage.frame, pausedFrame);
  if (checkAudio) report.pausedAudioPeak = await checkPauseAudio(frame);
  await page.screenshot({path: resolve(output, 'pause.png')});
  await page.keyboard.press('x', {delay: 100});
  await frame.waitForFunction(previous => {
    const s = window.ph3Diagnostics.stage;
    return s && !s.paused && s.frame > previous + 5;
  }, pausedFrame, {timeout: 8000});
  report.resumed = (await snapshot()).stage.frame;
  if (checkAudio) {
    report.resumedAudioPeak = await checkResumedStageAudio(frame, output);
    await setAudioLevels(page, frame, 100, 100);
  }
  if (offlinePackage) {
    report.replay = await saveReplay();
    if (profile && !replayFixture) {
      const bytes = await frame.evaluate(path => Array.from(window.ph3Runtime.FS.readFile(path)), report.replay.path);
      await writeFile(resolve(output, 'stage1-profile.dat'), Buffer.from(bytes));
    }
    await reopenTitle();
    report.installRetained = true;
    assert.equal(await frame.evaluate(path => window.ph3Runtime.FS.stat(path).size, report.replay.path), report.replay.bytes);
    if (replayFixture) await importTestSave(report.replay.path, replayFixture);
    await selectRecordedReplay();
    await frame.waitForFunction(() => {
      const s = window.ph3Diagnostics.stage;
      return s?.replay && s.index === 1 && s.frame >= 100;
    }, null, {timeout: 25_000});
    report.replay.playback = (await snapshot()).stage;
    await page.screenshot({path: resolve(output, 'replay.png')});
    if (profile) {
      const cdp = await page.context().newCDPSession(page);
      report.cpu = {};
      for (const rate of [1, 4]) {
        await reopenTitle();
        await cdp.send('Emulation.setCPUThrottlingRate', {rate});
        await selectRecordedReplay();
        const trace = rate === 4 && process.env.THAD_CPU_TRACE === '1';
        if (trace) {
          await cdp.send('Profiler.enable');
          await cdp.send('Profiler.setSamplingInterval', {interval: 1500});
          await cdp.send('Profiler.start');
        }
        report.cpu[rate] = await profileStage(frame);
        if (trace) {
          const response = await cdp.send('Profiler.stop');
          await writeFile(resolve(output, 'stage1.cpuprofile'), JSON.stringify(response.profile));
          await cdp.send('Profiler.disable');
        }
        await cdp.send('Emulation.setCPUThrottlingRate', {rate: 1});
        const {checkpoints, ...timing} = report.cpu[rate];
        console.log('CPU ' + rate + 'x', JSON.stringify(timing));
      }
      await cdp.detach();
    }
    if (midboss) {
      await importTestSave('/savethad/scoremg5.dat', fixture);
      await reopenTitle();
      report.midboss = await checkMidboss(page, frame, tap, tick);
      await page.screenshot({path: resolve(output, 'midboss.png')});
    }
    if (gameOver) {
      await reopenTitle();
      report.gameOverAudio = await checkGameOverAudio(page, frame, output, tap, tick);
    }
  }
  assert.deepEqual(errors, []);
  await writeFile(resolve(output, 'result.json'), JSON.stringify(report, null, 2));
  console.log('PASS', {logical: report.logicalSize, frame: report.stage.stage.frame,
    enemies: report.firing.stage.enemies, shots: report.firing.stage.playerShots, audioPeak: report.stage.audioPeak});
} catch (error) {
  const failure = {error: String(error), errors, state: await snapshot().catch(() => null),
    report, host: (await page.locator('body').innerText({timeout: 2500}).catch(() => '')).slice(-3500)};
  await writeFile(resolve(output, 'failure.json'), JSON.stringify(failure, null, 2));
  await page.screenshot({path: resolve(output, 'failure.png'), timeout: 4000}).catch(() => {});
  console.error(failure.error, failure.state?.phase, failure.state?.errors, failure.errors);
  process.exitCode = 1;
} finally {
  await browser.close();
}
