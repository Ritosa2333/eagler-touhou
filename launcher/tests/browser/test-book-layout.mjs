import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import puppeteer from 'puppeteer-core';
import {findChromiumExecutable} from '../../lib/chromium-executable.mjs';

const origin = process.argv[2] || process.env.LAUNCHER_URL || 'http://127.0.0.1:5173/';
const pc98Cards = '#bookGameGrid :is([data-book-product="th01"],[data-book-product="th05"])';
const browser = await puppeteer.launch({headless: true, executablePath: await findChromiumExecutable()});
const communityGroup = '.masthead-community';
async function checkCommunityLinks(page, title, labels) {
  await page.waitForSelector(communityGroup, {visible:true});
  assert.equal(await page.$eval(communityGroup, group => group.getAttribute('aria-label')),title);
  assert.deepEqual(await page.$$eval(communityGroup + ' a', links => links.map(link => [link.textContent, link.href, link.target])), [
    ['Discord', 'https://discord.gg/D9HnWx4t86', '_blank'],
    [labels[0], 'https://qm.qq.com/q/XFO8KoiegU', '_blank'],
    [labels[1], 'https://qm.qq.com/q/eeUrxIltug', '_blank'],
  ]);
  assert.ok(await page.$eval(communityGroup, dialog => {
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
    await masthead.evaluate(() => document.fonts.ready);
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
  const helpPanel = '#mastheadHelpPanel[data-open]';
  await masthead.waitForSelector(helpPanel, {visible:true});
  const readHelpItems = (page, selector) => page.$$eval(selector, items => items.map(item => {
    if (!(item instanceof HTMLAnchorElement)) return item.id;
    const url = new URL(item.href);
    return url.origin === location.origin ? url.pathname : url.href;
  }));
  const desktopHelp = await readHelpItems(masthead, helpPanel + ' [role="menuitem"]');
  assert.match(desktopHelp[0], /^https:\/\/feedback\.[a-z0-9.-]+\/$/);
  assert.deepEqual(desktopHelp.slice(1,4), ['/faq.html','/docs/multiplayer','firstUseNoticeOpen']);
  await masthead.keyboard.press('Escape');
  await masthead.waitForFunction(() => document.activeElement.id === 'mastheadHelpToggle');
  await masthead.click('#mastheadMenuToggle[aria-label="設定"]');
  await masthead.waitForSelector('#mastheadMenuPanel[data-open][data-align="start"]',{visible:true});
  assert.ok(await masthead.$eval('#mastheadMenuPanel', menu => {
    const trigger = document.querySelector('#mastheadMenuToggle').getBoundingClientRect();
    const popup = menu.getBoundingClientRect();
    return Math.abs(popup.left - trigger.left) < 1 && popup.right > trigger.right;
  }), 'the Settings dropdown extends to the right of its trigger');
  assert.equal(await masthead.$('#mastheadMenuPanel :is(.masthead-community,.book-menu-donation)'), null);
  await masthead.keyboard.press('Escape');
  await masthead.waitForFunction(() => document.activeElement.id === 'mastheadMenuToggle');
  await masthead.click('#mastheadCommunityToggle');
  await checkCommunityLinks(masthead, 'コミュニティ', ['フィードバック用 QQ グループ', '雑談用 QQ グループ']);
  await masthead.keyboard.press('Escape');
  await masthead.waitForSelector(communityGroup,{hidden:true});
  await masthead.waitForFunction(() => document.activeElement.id === 'mastheadCommunityToggle');
  await masthead.click('#mastheadSiteToggle');
  await masthead.waitForSelector('#mastheadSitePanel .book-menu-donation',{visible:true});
  await masthead.click('#mastheadSitePanel .masthead-about-trigger');
  await masthead.waitForSelector('#mastheadSitePanel a[href*="privacy.html"]',{visible:true});
  await masthead.keyboard.press('Escape');
  await masthead.waitForSelector('#mastheadSitePanel .masthead-about-trigger:focus');
  await masthead.close();
  for (const width of [320,390]) {
    const page = await browser.newPage();
    await page.setViewport({width,height:844,isMobile:true,hasTouch:true});
    await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
    await page.evaluateOnNewDocument(() => localStorage.setItem('eagler-touhou-first-use-notice-seen-v1', '1'));
    await page.goto(new URL('?lang=zh-CN', origin),{waitUntil:'domcontentloaded'});
    await page.waitForSelector('#mastheadMenuToggle:not(:disabled)',{visible:true});
    await page.waitForSelector('.masthead-search-toggle:not(:disabled)',{visible:true});
    assert.ok(await page.$eval('#mastheadMenuToggle', button => {
      const menu = button.getBoundingClientRect();
      const brand = document.querySelector('.book-brand').getBoundingClientRect();
      const search = document.querySelector('.masthead-search-toggle').getBoundingClientRect();
      return [menu,search].every(r => r.width >= 44 && r.height >= 44 && r.left >= 0 && r.right <= innerWidth)
        && menu.right <= brand.left && brand.right <= search.left;
    }), 'Menu and search keep distinct 44px touch targets on either side of the wordmark');
    await page.tap('.masthead-search-toggle');
    await page.waitForSelector('.masthead-library-search input:focus',{visible:true});
    await page.keyboard.press('Escape');
    await page.waitForSelector('.masthead-search-toggle[aria-expanded="false"]:focus',{visible:true});
    await page.tap('#mastheadMenuToggle');
    const overview = '#mastheadMenuPanel[data-open]';
    const mobileHelp = overview + ' [aria-labelledby="masthead-overview-help"] :is(a,button)';
    await page.waitForSelector(mobileHelp,{visible:true});
    assert.deepEqual(await page.$$eval(overview + ' .masthead-help-copy small', nodes => nodes.map(node => node.textContent)),
      ['在留言板上提供你的建议','解决绝大部分疑难杂症']);
    assert.deepEqual((await readHelpItems(page,mobileHelp)).slice(0,4),desktopHelp.slice(0,4));
    assert.ok(await page.$eval(overview, menu => {
      const {left,right} = menu.getBoundingClientRect();
      return left >= 0 && right <= innerWidth;
    }), 'mobile Help menu fits its viewport');
    for (const [panel, field] of [['language','#uiLanguageSelect'],['developer','.settings-switch']]) {
      const toggle = overview + ' [data-overview-panel="' + panel + '"]';
      assert.equal(await page.$(overview + ' ' + field), null);
      await page.tap(toggle);
      await page.waitForSelector(overview + ' ' + field);
      await page.keyboard.press('Escape');
      await page.waitForSelector(toggle + ':focus');
    }
    await page.keyboard.press('Escape');
    await page.waitForSelector(overview,{hidden:true});
    await page.tap('#mastheadMenuToggle');
    await checkCommunityLinks(page, '社区', ['反馈 QQ 群', '闲聊 QQ 群']);
    await page.goBack();
    await page.waitForSelector(communityGroup,{hidden:true});
    assert.equal(await page.$('#mastheadMenuPanel[data-open]'), null);
    await page.close();
  }
  for (const path of ['lobby.html', 'about.html']) {
    const page = await browser.newPage();
    await page.setViewport({width:1440,height:900});
    await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
    await page.evaluateOnNewDocument(() => localStorage.setItem('eagler-touhou-first-use-notice-seen-v1', '1'));
    await page.goto(new URL(path + '?lang=en',origin),{waitUntil:'domcontentloaded'});
    await page.waitForSelector('html[data-ui-locale="en"] #mastheadMenuToggle:not(:disabled)',{visible:true});
    await page.focus('#mastheadCommunityToggle');
    await page.keyboard.press('ArrowDown');
    await checkCommunityLinks(page, 'Community', ['Feedback QQ group', 'Casual chat QQ group']);
    await page.keyboard.press('Escape');
    await page.waitForSelector(communityGroup,{hidden:true});
    await page.close();
  }
  console.log('PASS: masthead resize, Help menu and Community links | desktop keyboard and mobile touch');
  if (!process.argv.includes('--masthead-only')) {
  async function waitForHitTarget(page, element) {
    await page.waitForFunction(node => {
      const {x, y, width, height} = node.getBoundingClientRect();
      return node.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    }, {}, element);
  }
  async function checkCover(page, card, mobile) {
    if (!mobile) await card.hover();
    assert.ok(await card.evaluate(link => {
      const line = link.querySelector('.book-title-line');
      return line.innerText.trim() === line.querySelector('strong').innerText.trim() &&
        !link.closest('article').querySelector('button, [role="button"], .book-work-number');
    }), 'Only the game title appears below the cover');
    const product = await card.evaluate(link => link.dataset.bookProduct);
    if (mobile) {
      const {x, y} = await card.clickablePoint();
      await page.touchscreen.touchStart(x, y);
      await page.waitForSelector('.book-work-actions', {visible: true});
      await page.touchscreen.touchEnd();
    } else await card.click({button: 'right'});
    const favorite = '[data-book-favorite="' + product + '"]';
    await page.waitForSelector(favorite, {visible: true});
    await page.click(favorite);
    await page.waitForSelector('.book-work-actions', {hidden: true});
    await waitForHitTarget(page, card);
    assert.ok(!new URL(page.url()).searchParams.has('game'), 'Long press or right click stays on the shelf');
  }
  const lobby = await browser.newPage();
  const fixture = fileURLToPath(new URL('../visual/directory.html', import.meta.url)).replaceAll('\\', '/');
  await lobby.setViewport({width:1440, height:844});
  await lobby.goto(new URL('/@fs/' + fixture, origin), {waitUntil: 'domcontentloaded'});
  const search = '.lobby-game-sidebar input[type=search]';
  await lobby.waitForSelector('#roomList .lobby-room-row', {visible:true});
  assert.equal((await lobby.$$('.book-directory input[type=search]')).length, 1);
  await lobby.keyboard.press('/');
  await lobby.waitForSelector(search + ':focus');
  const games = await lobby.$$eval('[data-lobby-rail-product]', rows => rows.map(row => row.dataset.lobbyRailProduct));
  assert.ok(games.length);
  for (const [query, room] of [['th06', '4106'], ['等待同伴重连', '4115'], ['#4109', '4109']]) {
    await lobby.keyboard.sendCharacter(query);
    await lobby.waitForFunction(code => {
      const rows = document.querySelectorAll('#roomList .lobby-room-row');
      return rows.length === 1 && rows[0].textContent.includes(code);
    }, {}, room);
    assert.deepEqual(await lobby.$$eval('[data-lobby-rail-product]', rows => rows.map(row => row.dataset.lobbyRailProduct)), games);
    await lobby.click('.lobby-game-sidebar .book-search button');
    await lobby.waitForFunction(() => document.querySelectorAll('#roomList .lobby-room-row').length === 5);
  }
  for (const width of [1440, 430, 390, 320]) {
    await lobby.setViewport({width, height: 844, isMobile: width < 780, hasTouch: width < 780});
    for (const entry of ['join', 'spectate']) {
      const selector = '.lobby-room-row .lobby-join[data-entry="' + entry + '"]:enabled';
      await lobby.waitForSelector(selector, {visible: true});
      await lobby.$eval(selector, button => button.scrollIntoView({block: 'center', behavior: 'instant'}));
      assert.ok(await lobby.$eval(selector, button => {
        const room = button.closest('.lobby-room-row');
        const action = button.getBoundingClientRect();
        const row = room.getBoundingClientRect();
        const hitsButton = element => {
          const box = element.getBoundingClientRect();
          return button.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
        };
        const content = room.querySelectorAll('.lobby-room-code, .lobby-public-player[data-empty=false] :is(.lobby-seat, .lobby-seat-name), .book-room-score, .lobby-room-watchers');
        return action.width >= 44 && action.height >= 44 && action.left >= row.left - 1 && action.right <= row.right + 1 &&
          action.top >= row.top - 1 && action.bottom <= row.bottom + 1 && hitsButton(button) && ![...content].some(hitsButton);
      }), width + 'px | ' + entry + ' only covers its own control');
    }
    assert.ok(await lobby.$$eval('#roomList .directory-block', blocks => {
      const boxes = blocks.map(block => block.getBoundingClientRect());
      return boxes.length === 5 && boxes.every((a, index) => boxes.slice(0, index).every(b =>
        a.bottom <= b.top || b.bottom <= a.top || a.right <= b.left || b.right <= a.left));
    }), width + 'px | rooms stay separate after clearing search');
    assert.ok(await lobby.$eval('#roomList', list => {
      const line = list.querySelector(':scope > li > hr')?.getBoundingClientRect();
      const bounds = list.getBoundingClientRect();
      return list.dataset.view === 'mixed' && line?.width === bounds.width && line.height > 0 &&
        [...list.querySelectorAll('.directory-block')].every(block => {
          const rect = block.getBoundingClientRect();
          return block.querySelector('[data-at-seat]') ? rect.bottom <= line.top : rect.top >= line.bottom;
        });
    }), width + 'px | the divider spans the list and separates player and spectator entry');
    await lobby.click('.book-room-filter-trigger');
    await lobby.waitForSelector('.book-room-filter-popup[data-open]', {visible: true});
    if (width < 780) {
      const gap = await lobby.evaluate(() => {
        const bounds = selector => document.querySelector(selector).getBoundingClientRect();
        const popup = bounds('.book-room-filter-popup'), result = bounds('.directory-results'), create = bounds('#createButton');
        return [popup.left + popup.right - innerWidth, result.right - create.right, result.height - create.height];
      });
      assert.ok(gap.every(delta => Math.abs(delta) <= 2), width + 'px | filter gutters and actions: ' + gap);
    }
    await lobby.click('.directory-results');
    await lobby.waitForSelector('.book-room-filter-popup', {hidden: true});
  }
  // The fixture holds the refresh reply so the intermediate state is observable.
  await lobby.setViewport({width: 1600, height: 900});
  await lobby.waitForSelector('#refreshRooms', {visible: true});
  await lobby.click('button[data-view="grouped"]');
  await lobby.waitForSelector('#roomList[data-view="grouped"]');
  await lobby.evaluate(() => document.fonts.ready);
  const roomLayout = () => lobby.$$eval('#roomList .directory-block', blocks => blocks.map(block => {
    const {x, y, width, height} = block.getBoundingClientRect();
    const action = block.querySelector('.lobby-join');
    return [block.dataset.work, x, y, width, height, action.innerText, getComputedStyle(action.firstElementChild).backgroundColor];
  }));
  await lobby.waitForSelector('#roomList .directory-block:nth-child(5)', {visible: true});
  const roomsBefore = await roomLayout();
  assert.ok(await lobby.$$eval('.lobby-room-facts', facts => facts.length === 5 && facts.every(node =>
    node.querySelector('.lobby-room-state').getBoundingClientRect().width <= 1 &&
    (node.closest('[data-key="th15mp-4115"]') ? !node.querySelector('.lobby-room-watchers')
      : node.querySelector('.lobby-room-watchers').getBoundingClientRect().width > 1))),
    'Ordinary status labels and the zero spectator count are hidden');
  await lobby.click('#refreshRooms');
  await lobby.waitForSelector('#roomList[aria-busy="true"] .lobby-join:disabled');
  assert.deepEqual(await roomLayout(), roomsBefore, 'Refreshing keeps all five rooms and their actions in place');
  // Let the rules wrap after the initial layout, as they can with longer room names.
  await lobby.evaluate(() => {
    document.body.classList.remove('less-motion');
    document.querySelector('[data-work="th06mp"] .lobby-room-rules').style.flexBasis = '100%';
  });
  const lastGroup = '.directory-block[data-work="th15mp"]';
  // Pause during the same browser frame in which the animation is detected.
  const positions = await lobby.waitForFunction(selector => {
    const item = document.querySelector(selector);
    const move = item.getAnimations()[0];
    if (!move) return false;
    move.pause();
    return [0, .25, 1].map(progress => {
      move.currentTime = move.effect.getComputedTiming().duration * progress;
      return item.getBoundingClientRect().left;
    });
  }, {}, lastGroup);
  const [start, between, end] = await positions.jsonValue();
  assert.ok(Math.abs(start - roomsBefore.at(-1)[1]) < 1 && start < between && between < end,
    'When a rule wraps, the last group slides from its original column into the open space: ' +
    [roomsBefore.at(-1)[1], start, between, end]);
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
    await checkCover(page, card, true);
    await card.tap();
    const detail = '.tools[data-full-page][data-state="open"]';
    const settings = '.mobile-game-settings';
    const settingsControl = '#gameSettingsOpen';
    const back = detail + ' #libraryBack';
    const tapDetail = async selector => {
      const target = await page.waitForSelector(selector, {visible: true});
      await waitForHitTarget(page, target);
      await target.tap();
    };
    await page.waitForSelector(settingsControl, {visible: true});
    assert.equal(await page.$('.book-sidebar'), null, 'Mobile uses category tabs instead of the desktop sidebar');
    await page.waitForFunction(selector => {
      const node = document.querySelector(selector);
      if (!node) return false;
      const rect = node.getBoundingClientRect();
      const masthead = document.querySelector('.book-masthead').getBoundingClientRect();
      return Math.abs(rect.top - masthead.bottom) < 1 && Math.abs(rect.bottom - innerHeight) < 1;
    }, {}, detail);
    const actions = await page.$eval(detail, panel => ['#launch', '#gameFilesOpen', '#gameSettingsOpen'].map(selector => {
      const button = panel.querySelector(selector);
      const {left, right, top, bottom, height} = button.getBoundingClientRect();
      return left >= 0 && right <= innerWidth + 1 && top >= 0 && bottom <= innerHeight + 1 && height >= 44 && !button.closest('[inert]');
    }));
    assert.deepEqual(actions, [true, true, true], 'Detail actions fit with comfortable touch targets');
    await tapDetail(settingsControl);
    await page.waitForSelector(settings, {visible: true});
    assert.equal(await page.$eval(settings, node => node.scrollWidth <= node.clientWidth + 1), true);
    assert.equal(await page.$eval(detail + ' #launch', button => Boolean(button.closest('[hidden][inert]'))), true);
    await tapDetail(back);
    await page.waitForSelector(settingsControl, {visible: true});
    await page.emulateMediaFeatures([{name: 'prefers-reduced-motion', value: 'reduce'}]);
    await tapDetail(settingsControl);
    await page.waitForSelector(settings, {visible: true});
    assert.equal(await page.$eval('.mobile-game-pages', node => node.getAnimations().length), 0);
    await page.goBack();
    await page.waitForSelector(settings, {hidden: true});
    await page.waitForSelector(settingsControl, {visible: true});
    await tapDetail(back);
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
  await checkCover(resize, publishedCard, false);
  await resize.click(card);
  await resize.waitForSelector(`${detail} #launch`, {visible: true});
  await resize.waitForFunction(selector => !document.querySelector(selector).getAnimations().length, {}, detail);
  const desktopLayout = await resize.$eval(detail, node => {
    const bounds = selector => node.querySelector(selector).getBoundingClientRect();
    const hero = bounds('.book-game-detail-hero');
    const content = node.closest('.book-content').getBoundingClientRect();
    const launch = bounds('#launch'), files = bounds('#gameFilesOpen'), settings = bounds('#gameSettingsOpen');
    return {
      flush: hero.left === content.left && hero.right === content.right,
      actionHeight: [files.height, settings.height],
      actionColumn: [files.left, settings.left],
      actionOrder: launch.right <= files.left && files.bottom <= settings.top,
    };
  });
  assert.equal(desktopLayout.flush, true, 'Desktop hero reaches the sidebar and the viewport edge');
  assert.equal(new Set(desktopLayout.actionHeight).size, 1, 'Desktop buttons have the same height');
  assert.equal(new Set(desktopLayout.actionColumn).size, 1, 'Desktop page buttons share one column');
  assert.ok(desktopLayout.actionOrder, 'Launch precedes the vertical files and settings navigation');
  const selectedUrl = resize.url(), historyLength = await resize.evaluate(() => history.length);
  await resize.click('#gameProgressOpen');
  await resize.waitForSelector(`${detail} .clear-matrix[data-loadouts="true"] tbody [data-status="unread"]`, {visible: true});
  assert.equal(await resize.evaluate(() => history.length), historyLength + 1, 'Progress adds one navigation entry');
  await resize.click('#libraryBack');
  await resize.waitForSelector('#launch', {visible:true});
  await resize.click('#gameSettingsOpen');
  await resize.waitForSelector('.book-game-detail-settings', {visible: true});
  await resize.setViewport({width: 390, height: 540});
  await resize.waitForSelector('.mobile-game-settings', {visible: true});
  await resize.setViewport({width: 1440, height: 540});
  await resize.waitForSelector('.book-game-detail-settings', {visible: true});
  await resize.goBack();
  await resize.waitForSelector(`${detail} #launch`, {visible: true});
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
    assert.equal(state.historyLength, historyLength + 1, 'Settings replaces the forward entry and resize leaves history intact');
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
