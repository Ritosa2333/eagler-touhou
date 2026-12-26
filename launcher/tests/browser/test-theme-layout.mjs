import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.evaluateOnNewDocument(() => localStorage.setItem('eagler-touhou-first-use-notice-seen-v1', '1'));
  const member = {username: 'reimu', name: '博丽灵梦'};
  const session = {user: null};
  const responses = {
    '/api/ready': {ready: true},
    '/api/auth/get-session': session,
    '/api/v1/profiles/reimu': {
      username: member.username, nickname: member.name, joinedAt: '2026-01-01T00:00:00Z',
      details: {bio: '博丽神社', links: [], display: {gameDataDefault: 'all', order: [],
        visible: {friends: true, career: true, records: true, content: true}}},
    },
    '/api/v1/profiles/reimu/statistics': {career: true, records: true, playtimeSeconds: 0, games: []},
    '/api/v1/profiles/reimu/social': {visible: true, following: null, friends: [], followingUsers: [], followers: [],
      followingCount: 0, followerCount: 0, friendCount: 0},
    '/api/v1/me/cloud-saves': {products: [], saves: [], limits: {fileBytes: 1024, totalBytes: 1024, files: 1}},
  };
  await page.setRequestInterception(true);
  page.on('request', request => {
    const response = responses[new URL(request.url()).pathname];
    if (response) void request.respond({status: 200, contentType: 'application/json', body: JSON.stringify(response)});
    else void request.continue();
  });
  const base = process.argv[2] || 'http://127.0.0.1:5173/';
  // Secondary mobile views place the theme control in the home navigation.
  let home;
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewport({width, height: 900});
    for (const route of ['', 'lobby.html', 'profile.html', 'login.html']) {
      session.user = route === 'profile.html' ? member : null;
      await page.bringToFront();
      await page.goto(new URL(route, base).href, {waitUntil: 'networkidle2'});
      if (route === 'profile.html') {
        await page.waitForSelector('.player-profile #profile-name', {visible: true});
        assert.equal(new URL(page.url()).pathname, '/u/' + member.username);
      }
      await page.evaluate(() => document.fonts.ready);
      await page.waitForSelector('.book-theme-toggle:not(:disabled)');
      const visible = selector => page.evaluate(selector => !!document.querySelector(selector)?.offsetWidth, selector);
      let settings = page;
      let trigger = '.book-theme-toggle:not(:disabled)';
      if (!await visible(trigger)) {
        if (await visible('#mastheadMenuToggle')) {
          await page.locator('#mastheadMenuToggle').click();
          trigger = '.masthead-overview-theme:not(:disabled)';
        } else {
          if (!home) {
            home = await browser.newPage();
            home.on('pageerror', error => errors.push(error.message));
            await home.setViewport({width: 1280, height: 900});
            await home.goto(base, {waitUntil: 'networkidle2'});
          }
          settings = home;
          await settings.bringToFront();
        }
      }
      await settings.waitForSelector(trigger, {visible: true});
      const geometry = () => page.evaluate(() => [...document.querySelectorAll('.book-masthead,.book-library,.book-card,.book-directory,.profile-wrap,.account-shell')].map(el => {
        const rect = el.getBoundingClientRect();
        return [rect.x, rect.width];
      }));
      const before = await geometry();
      await settings.locator(trigger).click();
      const expected = await page.evaluate(() => document.documentElement.dataset.bookTheme === 'dark' ? 'light' : 'dark');
      const choice = '.custom-background-dialog [data-theme-value="' + expected + '"]';
      await settings.waitForSelector(choice, {visible: true});
      await settings.locator(choice).click();
      assert.deepEqual(await geometry(), before, `${width}/${route}: geometry during theme change`);
      await page.bringToFront();
      await page.waitForFunction(theme => document.documentElement.dataset.bookTheme === theme &&
        !document.documentElement.classList.contains('ui-theme-changing'), {}, expected);
      await settings.bringToFront();
      await settings.keyboard.press('Escape');
      await settings.waitForSelector('.custom-background-dialog', {hidden: true});
      await page.bringToFront();
      await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => {}))));
      assert.deepEqual(await geometry(), before, `${width}/${route}: geometry after theme change`);
      if (!route && width <= 768) {
        const icon = await page.$eval('.book-card .book-favorite', el => {
          el.style.fontSize = '8px';
          const rect = el.querySelector('svg').getBoundingClientRect();
          return [rect.width, rect.height, el.getBoundingClientRect().width];
        });
        assert.deepEqual(icon, [22, 22, 44], 'Star size is independent of text size');
      }
    }
  }
  await page.locator('.account-switch').click();
  await page.waitForSelector('[name=username]');
  assert.equal(await page.$eval('.account-mode-content', el => getComputedStyle(el).animationName), 'account-mode-enter');
  await page.emulateMediaFeatures([{name: 'prefers-reduced-motion', value: 'reduce'}]);
  assert.equal(await page.$eval('.account-mode-content', el => getComputedStyle(el).animationName), 'none');
  assert.deepEqual(errors, [], 'Page errors during theme changes');
  console.log('PASS: theme preserves page geometry, narrow stars keep fixed size, account transition respects reduced motion');
} finally {await browser.close();}
