import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join} from 'node:path';

const [base, zip, output, executablePath, playwrightPath = 'playwright', seats = '2', difficulty = '1'] = process.argv.slice(2);
assert(base && zip && output && executablePath, 'Usage: check-room.mjs URL ZIP REPORT_DIR CHROME PLAYWRIGHT [2|3] [0–4]');
const count = Number(seats);
const checkJitter = process.env.THAD_TEST_JITTER === '1';
const checkSpectator = process.env.THAD_TEST_SPECTATOR === '1';
const checkReplay = process.env.THAD_TEST_REPLAY === '1';
const checkBombs = process.env.THAD_TEST_BOMBS === '1';
const checkChallenge = process.env.THAD_TEST_CHALLENGE === '1';
const checkTransfers = process.env.THAD_TEST_TRANSFERS === '1';
assert(!checkChallenge || !checkBombs, 'Challenge forbids Bomb use');
assert(!checkChallenge || !checkTransfers, 'Run transfers with standard room stock');
assert(!checkReplay || difficulty === '1', 'The named replay fixture uses Normal');
assert(!checkReplay || !checkBombs, 'Run the replay and bomb scenarios in separate rooms');
assert([2, 3].includes(count) && /^[0-4]$/.test(difficulty));
const loadouts = [0, 3, 4].slice(0, count);
const stageIndex = difficulty === '4' ? 7 : 1;
const {chromium} = createRequire(import.meta.url)(playwrightPath);
const browser = await chromium.launch({executablePath, headless: true, args: [
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows', '--autoplay-policy=no-user-gesture-required',
]});
const pages = [];
const errors = [];
const report = {count, challenge: checkChallenge, difficulty: Number(difficulty), stageIndex, passed: false, errors};
await mkdir(output, {recursive: true});

function prepareChallengeFixture(edit, stage) {
  // Use real enemy bullets while keeping incidental Extra hits out of the fixture.
  edit('player/Player.dnh', [['Frame++;', `
    let testSeat = IntToString(GetThadSeatIndex);
    SetAreaCommonData("ThadChallengeTest", "x" ~ testSeat, GetPlayerX);
    SetAreaCommonData("ThadChallengeTest", "y" ~ testSeat, GetPlayerY);
    if (GetAreaCommonData("ThadChallengeTest", "hit" ~ testSeat, 0) == 1) {
        SetAreaCommonData("ThadChallengeTest", "hit" ~ testSeat, 0);
        SetPlayerInvincibilityFrame(0);
    } else {
        SetPlayerInvincibilityFrame(2);
    }
    Frame++;`]]);
  edit(stage, [
    ['@Initialize\n{', '@Initialize\n{\n    CreateCommonDataArea("ThadChallengeTest");'],
    ['@MainLoop\n{', `let challengeTestFrame = 0;
@MainLoop
{
    if (challengeTestFrame == 510) {
        ascent(seat in 0 .. GetThadSeatCount) {
            ChallengeTestHit(IntToString(seat));
        }
    }
    if (challengeTestFrame == 740 || challengeTestFrame == 970 || challengeTestFrame == 1200) {
        ChallengeTestHit("0");
    }
    challengeTestFrame++;
`],
    ['@Finalize', `function ChallengeTestHit(seat) {
    let x = GetAreaCommonData("ThadChallengeTest", "x" ~ seat, 0);
    let y = GetAreaCommonData("ThadChallengeTest", "y" ~ seat, 0);
    SetAreaCommonData("ThadChallengeTest", "hit" ~ seat, 1);
    CreateShotA1(x, y, 0, 0, DS_BALL_S_BLUE, 0);
}

@Finalize`],
  ]);
}

async function installChallengeFixture(context) {
  const stage = difficulty === '4' ? 'stg/stageEx/StageEx.dnh' : 'stg/stage01/Stage01.dnh';
  await context.route('**/runtime/thad/multiplayer/room-scripts.mjs', async route => {
    const response = await route.fetch();
    let source = await response.text();
    const entry = '  const edit = editScript.bind(null, fs);';
    const drop = 'CreateItemU2(IT_POWER_S, px, py, px + cos(angle) * 300, py + sin(angle) * 300, 0);';
    assert(source.includes(entry) && source.includes(drop), 'The challenge fixture must observe the native drop call');
    source = source.replace(entry, `${entry}\n  (${prepareChallengeFixture.toString()})(edit, ${JSON.stringify(stage)});`);
    source = source.replace(drop, `let id = ${drop}
                if (id != ID_INVALID) { WriteLog("THAD CHALLENGE DROP " ~ IntToString(GetThadSeatIndex)); }`);
    await route.fulfill({response, body: source});
  });
}

async function installTransferFixture(context) {
  await context.route('**/runtime/thad/multiplayer/room-scripts.mjs', async route => {
    const response = await route.fetch();
    const source = await response.text();
    const entry = '  const edit = editScript.bind(null, fs);';
    const playerStock = `
    SetPlayerInvincibilityFrame(2);
    if (Frame == 10) {
        let seat = GetThadSeatIndex;
        let power = [100, 247, 400];
        SetPlayerPower(power[seat]);
        ascent(i in 0 .. seat) {
            RegisterThadResourceItem(2, 8, 5);
            RegisterThadResourceItem(3, 8, 5);
        }
    }
    Frame++;`;
    assert(source.includes(entry));
    const edit = `\n  edit('player/Player.dnh', ${JSON.stringify([['Frame++;', playerStock]])});`;
    await route.fulfill({response, body: source.replace(entry, entry + edit)});
  });
}

async function openPage(seat, spectator = false) {
  const context = await browser.newContext({viewport: {width: seat === 1 ? 500 : 1280, height: 900}});
  await context.addInitScript(() => {
    localStorage.setItem('eagler-touhou-first-use-notice-seen-v1', '1');
  });
  if (checkChallenge) await installChallengeFixture(context);
  if (checkTransfers) await installTransferFixture(context);
  const page = await context.newPage();
  if (checkJitter && seat === 1) await page.addInitScript(() => {
    const send = RTCDataChannel.prototype.send;
    const delay = globalThis.thadTestDelay = {delivered: 0, burstUntil: 0, burstPackets: 0};
    RTCDataChannel.prototype.send = function(data) {
      if (!['thad-input', 'thad-route-input'].includes(this.label) || !ArrayBuffer.isView(data)) return send.call(this, data);
      const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      if (bytes[0] !== 69 || bytes[1] !== 74 || bytes[2] !== 78 || bytes[3] !== 80 || bytes[5] !== 1)
        return send.call(this, data);
      const packet = bytes.slice();
      const burst = performance.now() < delay.burstUntil;
      if (burst) delay.burstPackets++;
      setTimeout(() => {
        if (this.readyState !== 'open') return;
        send.call(this, packet);
        delay.delivered++;
      }, burst ? 125 : 25 + (delay.delivered % 8) * 3);
    };
  });
  page.on('pageerror', error => errors.push({seat, message: error.message}));
  if (!spectator) pages.push(page);
  return page;
}

async function importPackage(page) {
  await page.goto(new URL('/?game=thad', base).href);
  await page.waitForFunction(() => window.__eaglerBoot?.done === true);
  await page.locator('#gamePackageImport').click();
  await page.locator('#gameDataImportWindow').waitFor();
  if (await page.locator('#transferImport').isVisible()) await page.locator('#transferImport').click();
  await page.locator('#gameDataImportInput').setInputFiles(zip);
  await page.waitForFunction(() => {
    const launch = document.querySelector('#launch')?.innerText;
    return launch && !/导入|安装中/.test(launch);
  }, null, {timeout: 60000});
}

async function enterRoom(page, code) {
  await page.goto(new URL('/lobby.html?game=thadmp', base).href);
  await page.locator(code ? '#codeButton' : '#createButton').click();
  await page.locator('#roomDialog[open]').waitFor();
  assert.equal(await page.locator('#gameSelect option[value="thadmp"]').count(), 1,
    'The author Launcher must expose a THAD cooperation room');
  await page.locator('#gameSelect').selectOption('thadmp', {force: true});
  if (code) {
    await page.locator('#roomCodeInput').fill(code);
  } else {
    await page.locator('#capacitySelect').selectOption(seats, {force: true});
    await page.locator('#difficultySelect').selectOption(difficulty, {force: true});
    await page.locator('#visibilitySelect').selectOption('private', {force: true});
  }
  return page.locator('#submitRoom').click().then(() => page.locator('#mpRoomCode').innerText({timeout: 20000}));
}

async function enableChallenge(host) {
  await host.locator('#roomWorkspaceTab-game').click();
  const toggle = host.locator('#mpRoomChallengeToggle');
  assert(await toggle.isVisible(), 'The author room settings must expose the THAD Challenge switch');
  assert.equal(await toggle.getAttribute('aria-checked'), 'false', 'Rooms open with the standard rules');
  await toggle.click();
  await host.waitForFunction(() =>
    document.querySelector('#mpRoomChallengeToggle')?.getAttribute('aria-checked') === 'true');
  await host.keyboard.press('Escape');
}

async function selectSeat(page, seat) {
  const ownTarget = page.locator('[data-mp-seat-me="' + seat + '"]');
  const emptyTarget = page.locator('[data-mp-seat-drop="' + seat + '"] button');
  await page.waitForFunction(seat => {
    const own = document.querySelector('[data-mp-seat-me="' + seat + '"]');
    const open = document.querySelector('[data-mp-seat-drop="' + seat + '"] button');
    return (own && !own.hidden) || (open && !open.disabled && open.getClientRects().length);
  }, seat, {timeout: 25000});
  if (await ownTarget.evaluate(node => node.hidden)) await emptyTarget.click();
  if (!loadouts[seat]) return;
  await page.locator('.mp-seat-edit:visible').click();
  const next = page.locator('#mpLoadoutNextSeat');
  const role = page.locator('#mpLocalRoleLabel');
  for (let step = 0; step < loadouts[seat]; step++) {
    const previous = (await role.textContent()).trim();
    await next.click();
    await page.waitForFunction(value => document.querySelector('#mpLocalRoleLabel')?.textContent.trim() !== value,
      previous, {timeout: 5000});
  }
  await page.keyboard.press('Escape');
}

async function diagnostics(page) {
  return page.evaluate(() => {
    const frame = document.querySelector('#gameFrame')?.contentWindow;
    if (!frame?.ph3Diagnostics) return null;
    frame.ph3Runtime?._thad_coop_probe?.();
    const {coop, stage, errors, online, presentedFrames, phase, messages, spectator, performance, audioPeak} = frame.ph3Diagnostics;
    return {coop, stage, errors, online, presentedFrames, phase, spectator, performance, audioPeak,
      messages: messages?.slice(-16)};
  });
}

async function waitForBattle(page) {
  const deadline = Date.now() + 65000;
  while (Date.now() < deadline) {
    const confirm = page.locator('#decisionDialog[open]:not(.closing) #decisionConfirm');
    if (await confirm.isVisible()) await confirm.click();
    const state = await diagnostics(page);
    if (state?.errors?.length) throw new Error(state.errors.join('\n'));
    if (state?.coop?.frame > 145 && state.stage?.playerPresent) return state;
    await page.waitForTimeout(120);
  }
  throw new Error('The native shared battle did not start');
}

async function checkTitle(page) {
  return page.waitForFunction(() => {
    const frame = document.querySelector('#gameFrame')?.contentWindow;
    const stats = frame?.ph3Diagnostics;
    return !!(stats?.phase === 'running' && !stats.stage && stats.audioPeak > 0.001 &&
      stats.presentedFrames > frame.Module?.thadTitleReadyAfter &&
      document.querySelector('.room-workspace-preparation')?.hidden &&
      stats.messages.some(line => line.includes('script/bgm/1.ogg')));
  }, null, {timeout: 20000});
}

async function observeRoom(code, paused) {
  const viewer = await openPage(count, true);
  await importPackage(viewer);
  assert.equal((await enterRoom(viewer, code)).trim(), code);
  await waitForBattle(viewer);
  await viewer.waitForFunction(positions => {
    const {stage, coop, spectator} = document.querySelector('#gameFrame')?.contentWindow?.ph3Diagnostics ?? {};
    return spectator?.run && stage?.paused &&
      coop?.players.every((player, i) => player.x === positions[i][0] && player.y === positions[i][1]);
  }, paused.coop.players.map(({x, y}) => [x, y]), {timeout: 15000});
  const first = await diagnostics(viewer);
  await viewer.locator('#cooperativeSpectatorPause').click({timeout: 7000});
  await viewer.waitForFunction(() => document.querySelector('#gameFrame')?.contentWindow?.ph3Diagnostics?.spectator?.paused);
  const stopped = await diagnostics(viewer);
  await viewer.waitForFunction(received => {
    const view = document.querySelector('#gameFrame')?.contentWindow?.ph3Diagnostics?.spectator;
    return view?.paused && view.received > received + 12;
  }, stopped.spectator.received, {timeout: 7000});
  assert.equal((await diagnostics(viewer)).spectator.position, stopped.spectator.position);
  await viewer.locator('#cooperativeSpectatorLive').click({timeout: 7000});
  await viewer.waitForFunction(() => {
    const playback = document.querySelector('#gameFrame')?.contentWindow?.ph3Diagnostics?.spectator;
    return playback?.following && !playback.paused && !playback.seeking;
  }, null, {timeout: 15000});
  return {viewer, first};
}

async function waitForChallengeDeaths(page, first = false) {
  const expected = Array(count).fill(1);
  if (!first) expected[0] = 4;
  await page.waitForFunction(expected => {
    const {coop} = document.querySelector('#gameFrame')?.contentWindow?.ph3Diagnostics ?? {};
    return coop?.challenge && coop.players.length === expected.length &&
      coop.players.every((player, seat) => player.deaths === expected[seat] && player.state === 0 && player.bombs === 0);
  }, expected, {timeout: first ? 20000 : 35000});
  return diagnostics(page);
}

async function verifyChallenge(host, guests) {
  await host.frameLocator('#gameFrame').locator('#canvas').focus();
  await host.keyboard.press('x', {delay: 70});
  const after = await Promise.all([host, ...guests].map(page => waitForChallengeDeaths(page)));
  for (const state of after) {
    assert.equal(state.coop.specialStarts, 0, 'Challenge must reject Bomb');
    assert(state.coop.players.every(player => player.life === 2), 'Deaths must not consume lives');
  }
  const drops = await host.frameLocator('#gameFrame').locator('#canvas').evaluate(() => {
    const counts = Array(ph3Diagnostics.coop.players.length).fill(0);
    for (const line of ph3Diagnostics.messages) {
      const match = /THAD CHALLENGE DROP ([0-2])/.exec(line);
      if (match) counts[Number(match[1])]++;
    }
    return counts;
  });
  assert.deepEqual(drops, after[0].coop.players.map(player => player.deaths * 7),
    'Each death must drop exactly seven power items at the affected seat');
  await host.locator('#gameViewport').screenshot({path: join(output, 'challenge.png')});
  return {after, drops};
}

async function verifyBombs(host, guest) {
  const canvas = page => page.frameLocator('#gameFrame').locator('#canvas');
  const wait = (expected, protectedNow) => Promise.all([host, guest].map(page => page.waitForFunction(
    ({expected, protectedNow}) => {
      const coop = document.querySelector('#gameFrame')?.contentWindow?.ph3Diagnostics?.coop;
      return coop?.specialStarts === expected && coop.specialProtected === protectedNow;
    }, {expected, protectedNow}, {timeout: 9500})));
  const before = await diagnostics(host);
  await canvas(host).focus();
  await host.keyboard.press('x', {delay: 70});
  await wait(1, true);
  await canvas(guest).focus();
  await guest.keyboard.press('x', {delay: 70});
  await wait(1, false);
  const blocked = await diagnostics(host);
  assert.equal(blocked.coop.players[0].bombs, before.coop.players[0].bombs - 1);
  assert.equal(blocked.coop.players[1].bombs, before.coop.players[1].bombs);
  await guest.keyboard.press('x', {delay: 70});
  await wait(2, true);
  const next = await diagnostics(host);
  assert.equal(next.coop.specialSeat, 1);
  assert.equal(next.coop.players[1].bombs, before.coop.players[1].bombs - 1);
  return {before, blocked, next};
}

async function verifyTransfers() {
  const tap = async (seat, key, progress) => {
    const page = pages[seat];
    await page.frameLocator('#gameFrame').locator('#canvas').focus();
    for (let i = 0; i < 5; ++i) {
      await page.keyboard.press(key, {delay: 54});
      if (i === 3) {
        await page.waitForFunction(({seat, progress}) =>
          document.querySelector('#gameFrame')?.contentWindow?.ph3Diagnostics?.coop?.players[seat]?.[progress] === 4,
        {seat, progress}, {timeout: 1300});
      }
      await page.waitForTimeout(68);
    }
  };
  const read = async (name, expected) => {
    await Promise.all(pages.map(page => page.waitForFunction(({name, expected}) => {
      const players = document.querySelector('#gameFrame')?.contentWindow?.ph3Diagnostics?.coop?.players;
      return players?.length === expected.length && players.every((player, seat) => player[name] === expected[seat]);
    }, {name, expected}, {timeout: 4000})));
    return Promise.all(pages.map(diagnostics));
  };
  const before = await diagnostics(pages[0]);
  const players = before.coop.players;
  const [one, two, three] = players;
  assert(one.power >= 100 && one.power < two.power && two.power >= 247 && two.power < 400);
  if (three) assert(three.power >= 400);
  assert.deepEqual(players.map(player => player.lifeFragments), [0, 1, 2].slice(0, count));
  assert.deepEqual(players.map(player => player.bombFragments), [0, 1, 2].slice(0, count));
  const lives = players.map(player => player.life);
  await tap(0, 'Shift', 'lifeTaps');
  lives[0]--;
  lives[1]++;
  const afterLife = await read('life', lives);
  report.transfers = {before, afterLife};

  const bombs = players.map(player => player.bombs);
  const donor = count - 1;
  const recipient = donor - 1;
  await tap(donor, 'c', 'bombTaps');
  bombs[donor]--;
  bombs[recipient]++;
  const afterBomb = await read('bombs', bombs);
  for (const state of afterBomb) {
    assert.deepEqual(state.coop.players.map(player => player.life), lives);
    assert.equal(state.coop.specialStarts, before.coop.specialStarts, 'A gift does not fire a Bomb');
  }
  report.transfers.afterBomb = afterBomb;
  await pages[0].locator('#gameViewport').screenshot({path: join(output, 'transfers.png')});
}

async function saveAndPlayReplay(host, guest) {
  if (checkChallenge) await waitForChallengeDeaths(host, true);
  const path = '/savethadmp/replay/Package_replay01.dat';
  const hostRuntime = host.frameLocator('#gameFrame');
  const guestRuntime = guest.frameLocator('#gameFrame');
  const start = await diagnostics(host);
  await guestRuntime.locator('#canvas').focus();
  await guest.keyboard.down('ArrowLeft');
  try {
    await host.waitForFunction(x => {
      const coop = document.querySelector('#gameFrame')?.contentWindow?.ph3Diagnostics?.coop;
      return coop?.players[1]?.x < x - 45;
    }, start.coop.players[1].x, {timeout: 6000});
  } finally {
    await guest.keyboard.up('ArrowLeft');
  }
  const movedAt = (await diagnostics(host)).coop.frame;
  await host.waitForFunction(frame =>
    document.querySelector('#gameFrame')?.contentWindow?.ph3Diagnostics?.coop?.frame >= frame + 24,
  movedAt, {timeout: 6000});
  await hostRuntime.locator('#canvas').focus();
  const tap = async key => {
    await host.keyboard.press(key, {delay: 70});
    await host.waitForTimeout(150);
  };
  await tap('Escape');
  await waitForTeam([host, guest], 'paused');
  const recorded = await diagnostics(host);
  await host.waitForTimeout(600);
  // Original pause menu: Save replay and end, Yes, slot 01, name A, End.
  for (const key of ['ArrowDown', 'ArrowDown', 'z', 'ArrowUp', 'z']) await tap(key);
  await host.waitForFunction(() =>
    document.querySelector('#gameFrame')?.contentWindow?.ph3Runtime?._thad_coop_finished() === 1,
    null, {timeout: 8000});
  await host.waitForTimeout(1500);
  for (const key of ['z', 'z', 'ArrowLeft', 'ArrowUp', 'z']) await tap(key);
  await host.waitForFunction(path => {
    const fs = document.querySelector('#gameFrame')?.contentWindow?.ph3Runtime?.FS;
    return fs?.analyzePath(path).exists;
  }, path, {timeout: 8000});
  const bytes = await hostRuntime.locator('#canvas').evaluate((_, path) => ph3Runtime.FS.stat(path).size, path);
  assert(bytes > 500, 'The original named-save menu must write the room Replay');
  report.replay = {path, bytes, recorded};
  await hostRuntime.locator('#canvas').evaluate((_, path) => new Promise((resolve, reject) => {
    const request = indexedDB.open('/savethadmp');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const stored = db.transaction('FILE_DATA').objectStore('FILE_DATA').get(path);
      stored.onsuccess = () => { db.close(); resolve(stored.result?.contents?.length); };
      stored.onerror = () => { db.close(); reject(stored.error); };
    };
  }), path).then(length => assert.equal(length, bytes, 'The browser must persist the named Replay'));
  await tap('x');
  await tap('x');
  await host.waitForFunction(() => {
    const runtime = document.querySelector('#gameFrame')?.contentWindow;
    return runtime?.ph3Runtime?._thad_coop_finished() === 1 && !runtime.ph3Diagnostics?.stage;
  }, null, {timeout: 10000});
  const titleFrames = await hostRuntime.locator('#canvas').evaluate(() => ph3Diagnostics.presentedFrames);
  await host.waitForFunction(frame => {
    const stats = document.querySelector('#gameFrame')?.contentWindow?.ph3Diagnostics;
    return stats?.presentedFrames >= frame + 240;
  }, titleFrames, {timeout: 15000});
  await hostRuntime.locator('#canvas').click();
  for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'z']) await tap(key);
  await host.waitForTimeout(1600);
  await tap('z');
  await host.waitForFunction(({frame, x, deaths, challenge, stocks}) => {
    const runtime = document.querySelector('#gameFrame')?.contentWindow;
    runtime?.ph3Runtime?._thad_coop_probe?.();
    const {stage, coop} = runtime?.ph3Diagnostics ?? {};
    return stage?.replay && coop?.frame >= frame - 24 && coop.players[1]?.x === x && coop.challenge === challenge &&
      coop.players.every((player, seat) => player.deaths === deaths[seat] &&
        (!stocks || (player.life === stocks[seat][0] && player.bombs === stocks[seat][1])));
  }, {frame: recorded.coop.frame, x: recorded.coop.players[1].x, challenge: checkChallenge,
    deaths: recorded.coop.players.map(player => player.deaths),
    stocks: checkTransfers ? recorded.coop.players.map(player => [player.life, player.bombs]) : null},
  {timeout: Math.max(22000, recorded.coop.frame * 1000 / 60 + 12000)});
  const playback = await diagnostics(host);
  assert.deepEqual(playback.coop.players.map(player => player.type), loadouts);
  if (checkChallenge) assert(playback.coop.players.every(player => player.bombs === 0));
  await host.waitForFunction(() => {
    const stats = document.querySelector('#gameFrame')?.contentWindow?.ph3Diagnostics;
    return stats?.phase === 'running' && !stats.stage && stats.errors.length === 0;
  }, null, {timeout: 9000});
  const endedAt = await hostRuntime.locator('#canvas').evaluate(() => ph3Diagnostics.presentedFrames);
  await host.waitForFunction(frame => {
    const stats = document.querySelector('#gameFrame')?.contentWindow?.ph3Diagnostics;
    return stats?.presentedFrames >= frame + 50;
  }, endedAt, {timeout: 6000});
  await host.locator('#gameViewport').screenshot({path: join(output, 'replay-list.png')});
  await tap('z');
  await host.waitForFunction(() =>
    document.querySelector('#gameFrame')?.contentWindow?.ph3Diagnostics?.stage?.replay === true,
  null, {timeout: 8000});
  return {path, bytes, recorded, playback, returnedToReplayList: true};
}

async function waitForTeam(pages, event, previous = 0) {
  await Promise.all(pages.map(page => page.waitForFunction(({event, previous}) => {
    const state = document.querySelector('#gameFrame')?.contentWindow?.ph3Diagnostics;
    if (event === 'paused') return state?.stage?.paused === true;
    return state?.coop?.tick > previous && state.coop.frame > 20 && state.coop.frame < 130 && !state.stage?.paused;
  }, {event, previous}, {timeout: 18000})));
}

try {
  const host = await openPage(0);
  await host.goto(new URL('/lobby.html?game=thadmp', base).href);
  await host.locator('#createButton').click();
  await host.locator('#roomDialog[open]').waitFor();
  assert.equal(await host.locator('#gameSelect option[value="thadmp"]').count(), 1,
    'The author Launcher must expose a THAD cooperation room');
  await importPackage(host);
  const code = (await enterRoom(host)).trim();
  await checkTitle(host);
  await host.locator('#gameViewport').screenshot({path: join(output, 'title.png')});
  for (let seat = 1; seat < count; seat++) {
    const guest = await openPage(seat);
    await importPackage(guest);
    assert.equal((await enterRoom(guest, code)).trim(), code);
  }
  if (checkChallenge) await enableChallenge(host);
  console.log('Room created and joined:', code);
  for (const [seat, page] of pages.entries()) await selectSeat(page, seat);
  await Promise.all(pages.map(async page => {
    await page.locator('#mpReady').click({timeout: 60000});
    await page.waitForFunction(() => document.querySelector('#mpReady')?.getAttribute('aria-pressed') === 'true',
      null, {timeout: 60000});
  }));
  await host.locator('#mpStartGame').click({timeout: 25000});
  console.log('Room started');
  const initial = report.initial = await Promise.all(pages.map(waitForBattle));
  for (const state of initial) {
    assert.match(state.stage.path, difficulty === '4' ? /\/stageEx\/StageEx\.dnh$/i : /\/stage01\/Stage01\.dnh$/i);
    assert.equal(state.coop.seed, initial[0].coop.seed);
    assert.deepEqual(state.coop.players.map(player => player.type), loadouts);
    assert.equal(state.coop.challenge, checkChallenge);
    if (checkChallenge) {
      assert(state.coop.players.every(player => player.bombs === 0 && player.deaths === 0));
    }
    assert.deepEqual(state.coop.players.map(({x,y}) => [x,y]), initial[0].coop.players.map(({x,y}) => [x,y]));
    assert(['rtc', 'relay'].includes(state.online.path));
  }
  await Promise.all(pages.map(page => page.goBack({timeout: 5000})));
  await Promise.all(pages.map(page => page.waitForFunction(() =>
    document.querySelector('#player.room-workspace .room-workspace-preparation')?.hidden === true,
    null, {timeout: 10000})));
  if (checkJitter) {
    assert(initial.every(state => state.online.path === 'rtc'));
    await pages[1].frameLocator('#gameFrame').locator('#canvas').evaluate(() => {
      const delay = globalThis.thadTestDelay;
      if (delay.delivered < 10) throw new Error('RTC input delay was not injected');
      delay.burstUntil = performance.now() + 375;
    });
  }
  for (const [index, page] of pages.entries()) {
    if (!index) continue;
    const key = index === 1 ? 'ArrowRight' : 'ArrowUp';
    await page.frameLocator('#gameFrame').locator('#canvas').focus();
    await page.keyboard.down(key);
    await page.keyboard.down('z');
    try {
      await host.waitForFunction(({index, before}) => {
        const state = document.querySelector('#gameFrame')?.contentWindow?.ph3Diagnostics;
        const player = state?.coop?.players[index];
        return player && state.stage?.playerShots > 0 &&
          (index === 1 ? player.x > before.x + 32 : player.y < before.y - 32);
      }, {index, before: initial[0].coop.players[index]}, {timeout: 12000});
    } finally {
      await page.keyboard.up('z');
      await page.keyboard.up(key);
    }
  }
  if (checkJitter) {
    await host.waitForFunction(() => {
      const prediction = document.querySelector('#gameFrame')?.contentWindow?.ph3Diagnostics?.online?.prediction;
      return prediction?.corrections > 0 || prediction?.error;
    }, null, {timeout: 12000});
    report.prediction = (await diagnostics(host)).online.prediction;
    assert(report.prediction.presented > 0 && report.prediction.corrections > 0);
    assert.equal(report.prediction.error, undefined);
  }
  if (checkChallenge) report.challengeRules = await verifyChallenge(host, pages.slice(1));
  await pages[1].frameLocator('#gameFrame').locator('#canvas').focus();
  await pages[1].keyboard.press('Escape', {delay: 70});
  await waitForTeam(pages, 'paused');
  const paused = report.paused = await Promise.all(pages.map(diagnostics));
  for (const state of paused) {
    assert.equal(state.coop.frame, paused[0].coop.frame);
    assert.deepEqual(state.coop.players, paused[0].coop.players);
    if (!checkChallenge) {
      assert.equal(state.coop.players[0].x, initial[0].coop.players[0].x, 'A guest must move their own seat');
    }
  }
  const watching = checkSpectator ? await observeRoom(code, paused[0]) : null;
  await pages[1].frameLocator('#gameFrame').locator('#canvas').focus();
  await pages[1].keyboard.press('r', {delay: 70});
  await waitForTeam(pages, 'restart', paused[0].coop.tick);
  report.restarted = await Promise.all(pages.map(diagnostics));
  for (const state of report.restarted) {
    assert.match(state.stage.path, difficulty === '4' ? /\/stageEx\/StageEx\.dnh$/i : /\/stage01\/Stage01\.dnh$/i);
    assert.equal(state.coop.seed, initial[0].coop.seed);
    assert.deepEqual(state.coop.players.map(player => player.type), loadouts);
    assert.equal(state.coop.challenge, checkChallenge);
    if (checkChallenge) {
      assert(state.coop.players.every(player => player.bombs === 0 && player.deaths === 0));
    }
  }
  if (watching) {
    const {viewer, first} = watching;
    await viewer.waitForFunction(run => {
      const status = document.querySelector('#gameFrame')?.contentWindow?.ph3Diagnostics;
      return status?.spectator?.run && status.spectator.run !== run && !status.stage?.paused && status.coop?.frame > 15;
    }, first.spectator.run, {timeout: 15000});
    report.viewer = {first, afterRetry: await diagnostics(viewer)};
    assert.equal(report.viewer.first.coop.challenge, checkChallenge);
    assert.equal(report.viewer.afterRetry.coop.challenge, checkChallenge);
    if (checkChallenge) {
      assert.deepEqual(first.coop.players.map(player => player.deaths), paused[0].coop.players.map(player => player.deaths));
      assert(report.viewer.afterRetry.coop.players.every(player => player.deaths === 0 && player.bombs === 0));
    }
    await viewer.locator('#gameViewport').screenshot({path: join(output, 'spectator.png')});
  }
  await host.waitForFunction(() =>
    document.querySelector('#gameFrame')?.contentWindow?.ph3Diagnostics?.stage?.frame >= 175,
    null, {timeout: 10000});
  await host.locator('#gameViewport').screenshot({path: join(output, 'battle.png')});
  if (checkTransfers) await verifyTransfers();
  if (checkReplay) report.replay = await saveAndPlayReplay(host, pages[1]);
  if (checkBombs) report.bombs = await verifyBombs(host, pages[1]);
  assert.deepEqual(errors, []);
  report.passed = true;
  console.log(`THAD shared Stage ${stageIndex}, ${count} seats, synchronized pause and retry`);
} catch (error) {
  report.failure = error.stack;
  await pages[0]?.locator('#gameViewport').screenshot({path: join(output, 'failure.png'), timeout: 2000}).catch(() => {});
  report.runtime = await Promise.all(pages.map(page => diagnostics(page).catch(() => null)));
  report.pages = await Promise.all(pages.map(async page => ({
    url: page.url(), text: (await page.locator('body').innerText()).slice(-1400),
  })));
  throw error;
} finally {
  await writeFile(join(output, 'room-report.json'), JSON.stringify(report, null, 2) + '\n');
  await browser.close();
}
