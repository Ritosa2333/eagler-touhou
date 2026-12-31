import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import {findChromiumExecutable} from '../../lib/chromium-executable.mjs';

const origin = process.argv[2] || process.env.LAUNCHER_URL || 'http://127.0.0.1:5173/';
const pc98Cards = '#bookGameGrid :is([data-book-product="th01"],[data-book-product="th05"])';
const browser = await puppeteer.launch({headless: true, executablePath: await findChromiumExecutable()});
const communityDialog = '#communityDialog[open]';
async function checkCommunityDialog(page, title, labels) {
  await page.waitForSelector(communityDialog, {visible:true});
  await page.waitForSelector('#mastheadMenuPanel', {hidden:true});
  assert.equal(await page.$eval('#communityTitle', heading => heading.textContent),title);
  assert.deepEqual(await page.$$eval(communityDialog + ' a', links => links.map(link => [link.textContent, link.href, link.target])), [
    ['Discord', 'https://discord.gg/D9HnWx4t86', '_blank'],
    [labels[0], 'https://qm.qq.com/q/XFO8KoiegU', '_blank'],
    [labels[1], 'https://qm.qq.com/q/eeUrxIltug', '_blank'],
  ]);
  assert.ok(await page.$eval(communityDialog, dialog => {
    const {left,right} = dialog.getBoundingClientRect();
    return left >= 0 && right <= innerWidth;
  }), 'Community card fits its viewport');
}
try {
  const masthead = await browser.newPage();
  await masthead.evaluateOnNewDocument(() => localStorage.setItem('eagler-touhou-first-use-notice-seen-v1', '1'));
  for (const locale of ['zh-CN', 'en', 'ja']) {
    const url = new URL(origin); url.searchParams.set('lang', locale);
    await masthead.setViewport({width: 1440, height: 900});
    await masthead.goto(url, {waitUntil: 'domcontentloaded'});
    await masthead.waitForFunction(() => window.__eaglerBoot?.done);
    for (const theme of ['dark', 'light']) {
      await masthead.evaluate(theme => document.documentElement.dataset.bookTheme = theme, theme);
      for (const width of [1440, 1001, 1000, 900, 800, 781]) {
        await masthead.setViewport({width, height: 900});
        const bounds = await masthead.evaluate(() => {
          const box = selector => {const r = document.querySelector(selector).getBoundingClientRect();return {left:r.left,right:r.right,width:r.width};};
          const links = [...document.querySelectorAll('.masthead-links > .masthead-text-action')].map(el=>el.getBoundingClientRect()).filter(r=>r.width&&r.height);
          const nav = [...document.querySelectorAll('.book-main-nav > *')].map(el=>el.getBoundingClientRect()).filter(r=>r.width&&r.height);
          return {brand:box('.book-brand'),first:links[0].left,last:links.at(-1).right,navLeft:nav[0].left,navRight:nav.at(-1).right,trailing:box('.masthead-trailing')};
        });
        const state = `${locale} ${theme} ${width}px`;
        assert.ok(bounds.brand.width > 0, `Wordmark remains visible | ${state}`);
        assert.ok(bounds.brand.left >= 0 && bounds.brand.right <= bounds.first, `Wordmark and actions do not overlap | ${state}`);
        assert.ok(bounds.last <= bounds.navLeft && bounds.navRight <= bounds.trailing.left, `Header groups do not overlap | ${state}`);
        assert.ok(bounds.trailing.right <= width, `Header fits the viewport | ${state}`);
      }
    }
  }
  await masthead.setViewport({width:1440,height:900});
  await masthead.focus('#mastheadHelpToggle');
  await masthead.keyboard.press('ArrowDown');
  const helpPanel = '#mastheadHelpPanel[data-state="open"]';
  await masthead.waitForSelector(helpPanel, {visible:true});
  const readHelpItems = page => page.$$eval(helpPanel + ' [role="menuitem"]', items => items.map(item => {
    if (!(item instanceof HTMLAnchorElement)) return item.id;
    const url = new URL(item.href);
    return url.origin === location.origin ? url.pathname : url.href;
  }));
  const desktopHelp = await readHelpItems(masthead);
  assert.match(desktopHelp[0], /^https:\/\/feedback\.[a-z0-9.-]+\/$/);
  assert.deepEqual(desktopHelp.slice(1,4), ['firstUseNoticeOpen','/faq.html','/docs/multiplayer']);
  await masthead.keyboard.press('Escape');
  await masthead.waitForFunction(() => document.activeElement.id === 'mastheadHelpToggle');
  await masthead.click('#mastheadMenuToggle[aria-label="その他"]');
  await masthead.waitForSelector('#mastheadMenuPanel[data-state="open"][data-align="start"]',{visible:true});
  assert.ok(await masthead.$eval('#mastheadMenuPanel', menu => {
    const trigger = document.querySelector('#mastheadMenuToggle').getBoundingClientRect();
    const popup = menu.getBoundingClientRect();
    return Math.abs(popup.left - trigger.left) < 1 && popup.right > trigger.right;
  }), 'the More dropdown extends to the right of its trigger');
  await masthead.focus('#communityOpen');
  await masthead.keyboard.press('Enter');
  await checkCommunityDialog(masthead, 'コミュニティ', ['フィードバック用 QQ グループ', '雑談用 QQ グループ']);
  await masthead.keyboard.press('Escape');
  await masthead.waitForSelector(communityDialog,{hidden:true});
  await masthead.waitForFunction(() => document.activeElement.id === 'mastheadMenuToggle');
  await masthead.close();
  for (const width of [320,390]) {
    const page = await browser.newPage();
    await page.setViewport({width,height:844,isMobile:true,hasTouch:true});
    await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
    await page.evaluateOnNewDocument(() => localStorage.setItem('eagler-touhou-first-use-notice-seen-v1', '1'));
    await page.goto(new URL('?lang=zh-CN', origin),{waitUntil:'domcontentloaded'});
    await page.waitForSelector('#mastheadHelpToggle:not(:disabled)',{visible:true});
    await page.waitForSelector('.masthead-library-search input',{visible:true});
    assert.ok(await page.$eval('#mastheadHelpToggle', button => {
      const {right,width,height} = button.getBoundingClientRect();
      return width >= 44 && height >= 44 && right <= document.querySelector('.masthead-library-search').getBoundingClientRect().left;
    }), 'Help keeps a 44px touch target without overlapping search');
    await page.tap('#mastheadHelpToggle');
    await page.waitForSelector(helpPanel,{visible:true});
    assert.deepEqual((await readHelpItems(page)).slice(0,4),desktopHelp.slice(0,4));
    assert.ok(await page.$eval(helpPanel, menu => {
      const {left,right} = menu.getBoundingClientRect();
      return left >= 0 && right <= innerWidth;
    }), 'mobile Help menu fits its viewport');
    await page.keyboard.press('Escape');
    await page.waitForSelector(helpPanel,{hidden:true});
    await page.tap('#mastheadMenuToggle');
    const community = await page.waitForSelector('#communityOpen',{visible:true});
    await community.tap();
    await checkCommunityDialog(page, '社区', ['反馈 QQ 群', '闲聊 QQ 群']);
    await page.goBack();
    await page.waitForSelector(communityDialog,{hidden:true});
    assert.equal(await page.$('#mastheadMenuPanel[data-state="open"]'), null);
    await page.close();
  }
  for (const path of ['lobby.html', 'about.html']) {
    const page = await browser.newPage();
    await page.setViewport({width:1440,height:900});
    await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
    await page.evaluateOnNewDocument(() => localStorage.setItem('eagler-touhou-first-use-notice-seen-v1', '1'));
    await page.goto(new URL(path + '?lang=en',origin),{waitUntil:'domcontentloaded'});
    await page.waitForSelector('html[data-ui-locale="en"] #mastheadMenuToggle:not(:disabled)',{visible:true});
    await page.focus('#mastheadMenuToggle');
    await page.keyboard.press('ArrowDown');
    const community = await page.waitForSelector('#communityOpen',{visible:true});
    await community.click();
    await checkCommunityDialog(page, 'Community', ['Feedback QQ group', 'Casual chat QQ group']);
    await page.click('#communityClose');
    await page.waitForSelector(communityDialog,{hidden:true});
    await page.close();
  }
  console.log('PASS: masthead resize, Help menu and Community dialog | desktop keyboard and mobile touch');
  if (!process.argv.includes('--masthead-only')) {
  const lobby = await browser.newPage();
  await lobby.setViewport({width: 1440, height: 900});
  await lobby.goto(new URL('lobby.html', origin), {waitUntil: 'domcontentloaded'});
  await lobby.waitForSelector('.book-directory');
  await lobby.$eval('.book-directory', directory => {
    // Match the directory's layout classes without joining a live room.
    const list = document.createElement('ul');
    list.className = 'lobby-room-list';
    list.innerHTML = ['join', 'spectate'].map(entry => `
      <li class="lobby-room-row directory-room-grid lobby-room-initial">
        <div class="lobby-room-identity">
          <span class="lobby-cover"></span>
          <div class="lobby-room-title">
            <h2>TH03</h2>
            <div class="lobby-room-meta"><span class="lobby-room-code">#TEST</span></div>
            <div class="lobby-room-facts">2/2</div>
          </div>
        </div>
        <div class="lobby-room-rules"><span>Normal</span><span>Standard</span></div>
        <div class="lobby-party">1P vs 2P</div>
        <button id="layout-${entry}" class="ui-control lobby-button lobby-join" data-entry="${entry}">${entry}</button>
      </li>`).join('');
    directory.append(list);
  });
  for (const entry of ['join', 'spectate']) {
    const offset = await lobby.$eval(`#layout-${entry}`, button => {
      const action = button.getBoundingClientRect(), row = button.parentElement.getBoundingClientRect();
      return action.top + action.height / 2 - (row.top + row.height / 2);
    });
    assert.ok(Math.abs(offset) < 1, `Desktop ${entry} button must center within the room row (offset: ${offset}px)`);
  }
  await lobby.setViewport({width: 390, height: 844});
  for (const entry of ['join', 'spectate']) {
    assert.equal(await lobby.$eval(`#layout-${entry}`, el => getComputedStyle(el).gridRowStart), '5', `Mobile ${entry} button must stay in the bottom row`);
  }
  await lobby.close();

  for (const [width, theme] of [[320, 'light'], [390, 'dark']]) {
    const page = await browser.newPage();
    await page.setViewport({width, height: 780, isMobile: true, hasTouch: true});
    await page.evaluateOnNewDocument(() => localStorage.setItem('eagler-touhou-first-use-notice-seen-v1', '1'));
    await page.goto(origin, {waitUntil: 'domcontentloaded'});
    await page.waitForFunction(() => window.__eaglerBoot?.done);
    await page.evaluate(theme => document.documentElement.dataset.bookTheme = theme, theme);
    assert.match(await page.$eval('meta[name="viewport"]', node => node.content), /viewport-fit=contain/);
    if (width === 390) {
      const chromeBounds = () => page.evaluate(() => {
        const header = document.querySelector('.book-masthead');
        const nav = document.querySelector('.launcher-bottom-navigation');
        const surface = document.querySelector('.launcher-page-surface');
        return [header.offsetHeight, nav.offsetHeight, getComputedStyle(surface).paddingBottom];
      });
      const baseline = await chromeBounds();
      const cdp = await page.createCDPSession();
      await cdp.send('Emulation.setSafeAreaInsetsOverride', {insets: {top: 40, bottom: 16}});
      assert.deepEqual(await chromeBounds(), baseline, 'Forwarded Android system bars must not enlarge the browser chrome');
      await cdp.send('Emulation.setSafeAreaInsetsOverride', {insets: {top: 0, bottom: 0}});
      await cdp.detach();
    }
    const card = await page.waitForSelector(pc98Cards, {visible: true});
    await card.tap();
    const detail = '.tools[data-full-page][data-state="open"]';
    const settings = '.mobile-game-settings';
    const settingsControl = '#gameSettingsOpen';
    const back = detail + ' #libraryBack';
    await page.waitForSelector(settingsControl, {visible: true});
    assert.equal(await page.$('.book-sidebar'), null, 'Mobile uses category tabs instead of the desktop sidebar');
    await page.waitForFunction(selector => {
      const node = document.querySelector(selector);
      if (!node) return false;
      const rect = node.getBoundingClientRect();
      return Math.abs(rect.top) < 1 && Math.abs(rect.bottom - innerHeight) < 1;
    }, {}, detail);
    const actions = await page.$eval(detail, panel => ['#launch', '#gamePackageImport', '#gameSettingsOpen'].map(selector => {
      const button = panel.querySelector(selector);
      const {left, right, top, bottom, height} = button.getBoundingClientRect();
      return left >= 0 && right <= innerWidth + 1 && top >= 0 && bottom <= innerHeight + 1 && height >= 44 && !button.closest('[inert]');
    }));
    assert.deepEqual(actions, [true, true, true], 'Detail actions fit with comfortable touch targets');
    await page.tap(settingsControl);
    await page.waitForSelector(settings, {visible: true});
    assert.equal(await page.$eval(settings, node => node.scrollWidth <= node.clientWidth + 1), true);
    assert.equal(await page.$eval(detail + ' #launch', button => Boolean(button.closest('[hidden][inert]'))), true);
    await page.tap(back);
    await page.waitForSelector(settingsControl, {visible: true});
    await page.emulateMediaFeatures([{name: 'prefers-reduced-motion', value: 'reduce'}]);
    await page.tap(settingsControl);
    await page.waitForSelector(settings, {visible: true});
    assert.equal(await page.$eval('.mobile-game-pages', node => node.getAnimations().length), 0);
    await page.goBack();
    await page.waitForSelector(settings, {hidden: true});
    await page.waitForSelector(settingsControl, {visible: true});
    await page.tap(back);
    await page.waitForSelector(detail, {hidden: true});
    await page.close();
  }

  const resize = await browser.newPage();
  await resize.setViewport({width: 1440, height: 540});
  await resize.evaluateOnNewDocument(() => {
    localStorage.setItem('eagler-touhou-first-use-notice-seen-v1', '1');
    localStorage.setItem('eagler.book.recent', JSON.stringify(['th01','th05']));
  });
  await resize.goto(origin, {waitUntil: 'domcontentloaded'});
  await resize.waitForFunction(() => window.__eaglerBoot?.done);
  await resize.waitForSelector('#bookRecentTitle', {visible:true});
  assert.equal(await resize.evaluate(() => {
    const recent = document.querySelector('#bookRecentTitle'), all = document.querySelector('.book-current h2');
    return recent.getBoundingClientRect().left === all.getBoundingClientRect().left &&
      getComputedStyle(recent).font === getComputedStyle(all).font && !recent.querySelector('svg');
  }),true,'shelf headings use the same typography and left edge');
  const publishedCard = await resize.waitForSelector(pc98Cards, {visible: true});
  const product = await publishedCard.evaluate(link => link.dataset.bookProduct);
  const card = `#bookGameGrid [data-book-product="${product}"]`;
  const detail = `[data-game-detail="${product}"]`;
  const mobileDetail = '.tools[data-full-page][data-state="open"]';
  const categoryToggle = '[data-book-category-disclosure="pc98"]';
  const categoryPanel = '#bookCategory-pc98';
  await resize.focus(categoryToggle);
  await resize.keyboard.press('Enter');
  await resize.waitForFunction(selector => {
    const node = document.querySelector(selector);
    return node?.dataset.open === 'true' && node.clientHeight > 0 && !node.getAnimations().length;
  }, {}, categoryPanel);
  assert.equal(await resize.$eval(categoryToggle, el => el.getAttribute('aria-controls')), categoryPanel.slice(1));
  assert.equal(await resize.$eval(categoryPanel, el => el.inert), false);
  await resize.keyboard.press('Space');
  await resize.waitForFunction(selector => {
    const node = document.querySelector(selector);
    return node?.inert && node.clientHeight === 0 && getComputedStyle(node).visibility === 'hidden';
  }, {}, categoryPanel);
  await resize.click(card);
  await resize.waitForSelector(`${detail} #launch`, {visible: true});
  await resize.waitForFunction(selector => !document.querySelector(selector).getAnimations().length, {}, detail);
  const desktopLayout = await resize.$eval(detail, node => {
    const bounds = selector => node.querySelector(selector).getBoundingClientRect();
    const hero = bounds('.book-game-detail-hero');
    const content = node.closest('.book-content').getBoundingClientRect();
    const launch = bounds('#launch'), importButton = bounds('#gamePackageImport'), settings = bounds('#gameSettingsOpen');
    return {
      flush: hero.left === content.left && hero.right === content.right,
      actionHeight: [launch.height, importButton.height, settings.height],
      actionRow: [launch.top, importButton.top, settings.top],
      actionOrder: launch.right <= importButton.left && importButton.right <= settings.left,
    };
  });
  assert.equal(desktopLayout.flush, true, 'Desktop hero reaches the sidebar and the viewport edge');
  assert.equal(new Set(desktopLayout.actionHeight).size, 1, 'Desktop buttons have the same height');
  assert.equal(new Set(desktopLayout.actionRow).size, 1, 'Desktop actions share one row');
  assert.ok(desktopLayout.actionOrder, 'Desktop Start is left of Import and Settings');
  await resize.waitForSelector(`${detail} .clear-matrix[data-loadouts="true"] tbody [data-status="unread"]`, {visible: true});
  const selectedUrl = resize.url(), historyLength = await resize.evaluate(() => history.length);
  await resize.click('#gameSettingsOpen');
  await resize.waitForSelector('.book-game-detail-settings', {visible: true});
  await resize.setViewport({width: 390, height: 540});
  await resize.waitForSelector('.mobile-game-settings', {visible: true});
  await resize.setViewport({width: 1440, height: 540});
  await resize.waitForSelector('.book-game-detail-settings', {visible: true});
  await resize.goBack();
  await resize.waitForSelector(`${detail} #gameSettingsOpen`, {visible: true});
  for (const width of [390, 1440, 390, 1440, 390]) {
    await resize.setViewport({width, height: 540});
    const compact = width === 390;
    const surface = compact ? mobileDetail : detail;
    await resize.waitForSelector(`${surface} #launch`, {visible: true});
    const state = await resize.$eval(surface, node => {
      const rect = node.getBoundingClientRect();
      return {
        bottomOffset: Math.abs(rect.bottom - innerHeight),
        animations: [...node.getAnimations(), ...node.parentElement.getAnimations()].map(animation => ({
          id: animation.id, frames: animation.effect.getKeyframes(),
        })),
        launchCount: document.querySelectorAll('#launch').length,
        grid: !!document.querySelector('#bookGameGrid')?.getClientRects().length,
        libraryInert: document.querySelector('.game-library').inert,
        focus: document.activeElement.id,
        historyLength: history.length,
      };
    });
    assert.deepEqual(state.animations, [], `${width}px resize must not start a navigation animation`);
    if (compact) assert.ok(state.bottomOffset <= 1, 'The first mobile detail frame is already pinned to the viewport');
    assert.equal(state.launchCount, 1, 'Only the active surface owns the game controls');
    assert.equal(state.grid, compact);
    assert.equal(state.libraryInert, compact);
    assert.equal(state.focus, compact ? 'libraryBack' : 'gameTitle');
    assert.equal(state.historyLength, historyLength + 1, 'Only opening Settings adds a history entry');
    assert.equal(resize.url(), selectedUrl);
  }
  await resize.goBack();
  await resize.waitForFunction(() => !new URLSearchParams(location.search).has('game'));
  await resize.setViewport({width: 1440, height: 540});
  await resize.waitForSelector('.book-sidebar', {visible: true});
  await resize.waitForSelector(card, {visible: true});
  assert.equal(await resize.evaluate(() =>
    document.querySelector('.game-library').inert ||
    document.body.classList.contains('library-tools-closing') ||
    !!document.querySelector('[data-game-detail]')), false, 'Resize must retire an exiting mobile detail');
  await resize.close();

  const handbook = await browser.newPage();
  await handbook.setViewport({width: 1280, height: 800});
  await handbook.goto(new URL('ui-review.html#page-room-settings', origin), {waitUntil: 'domcontentloaded'});
  const sample = '#page-room-settings #mpRoomSettings';
  await handbook.waitForSelector(`${sample} #mpRoomVisibility-trigger`, {visible: true});
  assert.equal(await handbook.$eval(sample, el => !!el.querySelector('#mpRoomName')), true);
  await handbook.close();
  console.log('PASS: room action alignment, shared disclosure, desktop/mobile detail handoff, and room settings specimen');
  }
} finally {
  await browser.close();
}
