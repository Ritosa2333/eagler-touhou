import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import {findChromiumExecutable} from '../../lib/chromium-executable.mjs';

const origin = process.env.LAUNCHER_URL || 'http://127.0.0.1:8131/';
const browser = await puppeteer.launch({headless:true, executablePath:await findChromiumExecutable()});
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage();
    const compact = width < 780;
    const surface = '.launcher-page-surface';
    const primaryNav = compact ? '.launcher-bottom-navigation' : '.book-main-nav';
    const linkFor = game => '#bookGameGrid [data-book-product="' + game + '"]';
    const detailBack = compact ? '.mobile-game-view #libraryBack' : '.book-sidebar [data-book-category="all"]';
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewport({width, height:900});
    const url = new URL(origin);
    url.searchParams.set('lang','zh-CN');
    await page.evaluateOnNewDocument(() => localStorage.setItem('eagler-touhou-first-use-notice-seen-v1', '1'));
    await page.goto(url.href, {waitUntil:'domcontentloaded'});
    await page.waitForFunction(() => window.__eaglerBoot?.done && document.querySelector('.launcher-page-surface[data-page="library"]'));
    // Sample what is visible during the route commit, including the first frame.
    // A cold or flat shelf need not have rendered a single 3D case.
    await page.evaluate(() => {
      const one = selector => document.querySelector(selector);
      const covers = () => [...document.querySelectorAll('#bookGameGrid .jewel-cover')].filter(node => {
        const rect = node.getBoundingClientRect();
        return rect.bottom > 0 && rect.top < innerHeight;
      });
      const ready = node => node.hasAttribute('data-rendered') && !!node.querySelector('canvas')?.width;
      const key = node => node.closest('[data-book-product]').dataset.bookProduct;
      const warm = new Set(covers().filter(ready).map(key));
      const probe = window.navigationProbe = {failures:[], snapshots:0};
      if (document.startViewTransition) {
        const start = document.startViewTransition.bind(document);
        document.startViewTransition = (...args) => {probe.snapshots++; return start(...args);};
      }
      let prior;
      function sample() {
        const shelf = one('.launcher-page-surface[data-page="library"] .book-content-main');
        if (shelf) {
          const opacity = shelf.getClientRects().length ? Number(getComputedStyle(shelf).opacity) : 0;
          const detail = one('.game-detail-cover img');
          if (detail) {
            const backgrounds = document.querySelectorAll('.game-detail-hero .game-detail-backdrop');
            if (backgrounds.length !== 1 || backgrounds[0].src !== detail.src)
              probe.failures.push('Wrong background on entering ' + detail.alt);
            if (prior && prior.src === detail.src && opacity > prior.opacity + .02)
              probe.failures.push('Shelf flashed over ' + detail.alt);
          } else if (opacity > 0) {
            if (opacity < 1 && Number(getComputedStyle(shelf.parentElement).opacity) < 1)
              probe.failures.push('A second fade dimmed the whole shelf');
            for (const node of covers()) {
              if (warm.has(key(node)) && !ready(node)) probe.failures.push('Lost cover ' + key(node));
              if (ready(node)) warm.add(key(node));
            }
          }
          prior = {opacity,src:detail?.src};
        } else prior = undefined;
        if (!probe.failures.length) requestAnimationFrame(sample);
      }
      sample();
    });
    const click = selector => page.locator(selector).click();
    const settle = () => page.evaluate(async () => {
      await new Promise(requestAnimationFrame);
      await Promise.allSettled(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity &&
        a.effect?.target?.closest?.('.book-content,.mobile-game-pages,.game-detail-return,.lobby-rooms-column'))
        .map(a => a.finished));
      await new Promise(requestAnimationFrame);
    });
    async function navigate(destination) {
      const index = destination === 'library' ? 1 : 2;
      await click(primaryNav + ' a:nth-child(' + index + ')');
      await page.waitForSelector(surface + '[data-page="' + destination + '"]');
    }
    async function openOverview() {
      await page.waitForFunction(() => getComputedStyle(document.body).pointerEvents !== 'none');
      await click('#mastheadMenuToggle');
      await page.waitForSelector('#mastheadMenuPanel[data-open]', {visible:true});
    }
    if (compact) {
      const url = page.url();
      await openOverview();
      assert.equal(page.url(), url);
      await page.goBack();
      await page.waitForSelector('#mastheadMenuPanel', {hidden:true});
      assert.equal(page.url(), url);
      await openOverview();
      await click('#mastheadMenuPanel ::-p-aria(支持我们)');
      await page.waitForSelector('#donationDialog[open]', {visible:true});
      await page.waitForSelector('#mastheadMenuPanel', {hidden:true});
      await page.goBack();
      await page.waitForSelector('#donationDialog:not([open])');
      assert.equal(page.url(), url);
    }
    await navigate('lobby');
    await navigate('library');
    await settle();
    if (compact) {
      // A scroll round trip must not put already drawn covers back into loading.
      for (const top of ['end','start']) {
        await page.evaluate(edge => window.scrollTo(0, edge === 'end' ? document.body.scrollHeight : 0), top);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      }
    } else {
      const appearance = () => page.evaluate(() => {
        const row = document.querySelector('[data-book-sidebar-product="th06"] .book-category-game-cover');
        const title = document.querySelector('#bookGameGrid [data-book-product="th06"] .book-title-line');
        return [getComputedStyle(row,'::before').opacity, getComputedStyle(title).color];
      });
      const normal = await appearance();
      await page.hover(linkFor('th06') + ' .book-art');
      await settle();
      assert.deepEqual(await appearance(), normal, 'Hovering the cover does not select its bookmark or recolor its title');
      await page.focus(linkFor('th05'));
      await page.keyboard.press('Tab');
      await page.waitForFunction(() => document.activeElement.matches('#bookGameGrid [data-book-product="th06"]:focus-visible') &&
        getComputedStyle(document.querySelector('[data-book-sidebar-product="th06"] .book-category-game-cover'),'::before').opacity === '1');
      assert.notEqual((await appearance())[1], normal[1], 'Keyboard focus identifies the matching title and bookmark');
    }
    for (const [game, exit] of [['th06','button'], ['th07','browser Back']]) {
      const gameLink = linkFor(game);
      await click(gameLink);
      await page.waitForSelector('.game-detail-hero #gameSettingsOpen', {visible:true});
      await settle();
      await click('#gameSettingsOpen');
      await page.waitForSelector('.game-settings-page:not([hidden])', {visible:true});
      if (exit === 'button') await click('#libraryBack');
      else await page.goBack();
      await page.waitForSelector('#gameSettingsOpen', {visible:true});
      await page.waitForSelector('.game-settings-page:not([hidden])', {hidden:true});
      assert.equal(await page.evaluate(() => document.activeElement.id), 'gameSettingsOpen');

      if (exit === 'button') await click(detailBack);
      else await page.goBack();
      await page.waitForFunction(() => !new URLSearchParams(location.search).has('game'));
      await page.waitForSelector(gameLink, {visible:true});
      await settle();
      const focused = await page.evaluate(() => document.activeElement.outerHTML.slice(0,140));
      assert.equal(await page.evaluate(selector => document.activeElement.matches(selector), gameLink),true,
        width + ' | ' + exit + ' | ' + game + ' | ' + focused);
      assert.equal(await page.$eval('.book-content-main', node => getComputedStyle(node).opacity), '1');
    }
    // The same controls remain usable on rapid reversals and without View Transitions.
    await page.evaluate(() => {document.startViewTransition = undefined;});
    for (const destination of ['lobby', 'library', 'lobby', 'library']) await navigate(destination);
    await settle();
    assert.deepEqual(await page.evaluate(() => window.navigationProbe),{failures:[], snapshots:0});
    assert.deepEqual(errors, []);
    await page.close();
    console.log('PASS ' + width + 'px: primary navigation and local settings returns');
  }
} finally {await browser.close();}
