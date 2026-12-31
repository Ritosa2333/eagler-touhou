import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import {findChromiumExecutable} from '../../lib/chromium-executable.mjs';

// Point LAUNCHER_URL at the launcher configured with a local room relay.
const lobby = new URL('lobby.html?lang=zh-CN', process.env.LAUNCHER_URL || 'http://127.0.0.1:4179/');
const th08Portraits = [
  ['reimu', 'yukari'], ['marisa', 'alice'], ['sakuya', 'remilia'], ['youmu', 'yuyuko'],
  ['reimu'], ['yukari'], ['marisa'], ['alice'], ['sakuya'], ['remilia'], ['youmu'], ['yuyuko'],
];
const th11Supports = [['紫', '萃香', '文'], ['爱丽丝', '帕秋莉', '荷取']];
const browser = await puppeteer.launch({headless: true, executablePath: await findChromiumExecutable()});
try {
  for (const [width, height, touch] of [[1200, 850, false], [390, 844, true]]) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewport({width, height, isMobile: touch, hasTouch: touch});
    await page.emulateMediaFeatures([{name:'prefers-reduced-motion', value:'reduce'}]);
    await page.evaluateOnNewDocument(() => {
      localStorage.setItem('eagler-touhou-first-use-notice-seen-v1', '1');
    });
    await page.goto(lobby.href, {waitUntil:'domcontentloaded'});
    await page.waitForSelector('#eaglerPreload', {hidden:true});

    async function click(selector) {
      try {
        if (touch) {
          const target = await page.waitForSelector(selector, {visible:true, timeout:12000});
          await target.tap();
        } else await page.locator(selector).setTimeout(12000).click();
      } catch (cause) {
        throw new Error(`${width}px ${page.url()} ${selector}: ${await page.evaluate(() => document.body.innerText.slice(-900))}`, {cause});
      }
    }

    async function verifyPortraits(game, selector, expected) {
      const sources = await page.$$eval(selector + ' img', async images => {
        await Promise.all(images.map(image => image.decode()));
        return images.map(image => [image.naturalWidth, new URL(image.currentSrc).origin, new URL(image.currentSrc).pathname.split('/').pop()]);
      });
      assert.equal(sources.length, expected.length);
      for (const [index, [portraitWidth, origin, filename]] of sources.entries()) {
        assert.equal(portraitWidth, 96);
        assert.equal(origin, lobby.origin);
        const stem = game + '-' + expected[index];
        assert.ok(filename === stem + '.webp' || filename.startsWith(stem + '-'), filename);
      }
    }

    const guidePanel = '#mpRoomPanel[open]';
    async function step(selector, direction, next) {
      await click(selector + direction + ':not([disabled])');
      await page.waitForFunction((id, selected) => document.querySelector(id).textContent.trim() === selected, {}, selector, next);
    }
    for (const product of ['th11mp', 'th08mp', 'th10mp', 'th17mp']) {
      await click('#createButton:not([disabled])');
      await click('#gameSelect-trigger');
      await click('.book-product-menu [data-book-rail-product="' + product + '"]');
      await click('#submitRoom:not([disabled])');
      // Room creation starts resource preparation. On a room-only host, close
      // the import prompt after that attempt so it doesn't cover the test.
      await page.waitForSelector('#gameDataImportWindow[data-state="open"], [data-mp-seat="0"]:is([data-card-state="unready"],[data-card-state="failed"],[data-card-state="cancelled"])', {visible:true});
      if (await page.$('#gameDataImportWindow[data-state="open"]')) {
        await click('#gameDataImportClose');
        await page.waitForSelector('#gameDataImportWindow', {hidden:true});
      }
      await click('.mp-seat-edit:not([hidden])');
      await page.waitForSelector(guidePanel, {visible:true});

      const guide = '.room-loadout-guide-copy p:first-child';
      assert.equal(await page.$('.room-loadout-guide a'), null);
      const characterField = '#mpLoadoutField0', supportField = '#mpLoadoutField1';

      if (product === 'th11mp') {
        assert.equal(await page.$('#mpLoadoutNextSeat'), null);
        assert.ok(await page.$('.mp-loadout-fields + .room-loadout-guide'));
        assert.equal(await page.$('.mp-loadout-fields select'), null);
        assert.equal(await page.$eval(characterField, node => node.textContent), '灵梦');
        assert.equal(await page.$eval(supportField, node => node.textContent), '[A] 紫');
        await verifyPortraits('th11', characterField, ['reimu']);
        for (const [character, supports] of th11Supports.entries()) {
          if (character === 1) {
            await step(characterField, 'Next', '魔理沙');
            assert.equal(await page.$eval(supportField, node => node.textContent), '[C] 荷取', 'switching character preserves the A/B/C slot');
            await verifyPortraits('th11', characterField, ['marisa']);
          }
          for (const [shot, support] of supports.entries()) {
            const label = `[${'ABC'[shot]}] ${support}`;
            if (await page.$eval(supportField, node => node.textContent) !== label) await step(supportField, 'Next', label);
            await page.waitForFunction((selector, name) => document.querySelector(selector).textContent.startsWith(name + '支援：'), {}, guide, support);
          }
        }
        assert.match(await page.$eval('.room-loadout-guide-coop', node => node.textContent), /40 帧无敌/);
        await step(supportField, 'Prev', '[B] 帕秋莉');
        await step(characterField, 'Prev', '灵梦');
        assert.equal(await page.$eval(supportField, node => node.textContent), '[B] 萃香');
      } else if (product === 'th08mp') {
        const selection = '#mpLocalRoleLabel', texts = new Set(), labels = new Set();
        const first = await page.$eval(guide, node => node.textContent);
        for (const expected of th08Portraits) {
          const label = await page.$eval(selection, node => node.textContent);
          texts.add(await page.$eval(guide, node => node.textContent));
          labels.add(label);
          await verifyPortraits('th08', selection, expected);
          await click('#mpLoadoutNextSeat');
          await page.waitForFunction(previous => document.querySelector('#mpLocalRoleLabel').textContent !== previous, {}, label);
        }
        assert.equal(texts.size, th08Portraits.length);
        assert.equal(labels.size, th08Portraits.length);
        assert.equal(await page.$eval(guide, node => node.textContent), first);
      } else if (product === 'th10mp') {
        const initial = await page.$eval(guide, node => node.textContent);
        assert.equal(await page.$eval(characterField, node => node.textContent), '灵梦');
        assert.equal(await page.$eval(supportField, node => node.textContent), '[A] 诱导');
        await verifyPortraits('th10', characterField, ['reimu']);
        await step(supportField, 'Next', '[B] 前方集中');
        await step(supportField, 'Next', '[C] 封印');
        await step(characterField, 'Next', '魔理沙');
        assert.equal(await page.$eval(supportField, node => node.textContent), '[C] 固定子机');
        await verifyPortraits('th10', characterField, ['marisa']);
        assert.match(await page.$eval(guide, node => node.textContent), /低速固定子机/);
        await step(characterField, 'Prev', '灵梦');
        await step(supportField, 'Next', '[A] 诱导');
        assert.equal(await page.$eval(guide, node => node.textContent), initial);
      } else {
        assert.equal(await page.$('.mp-loadout-fields select'), null);
        assert.equal(await page.$eval(characterField, node => node.textContent), '灵梦');
        assert.equal(await page.$eval(supportField, node => node.textContent), '狼灵');
        const notes = () => page.$$eval('.room-loadout-guide-copy p', nodes => nodes.map(node => node.textContent));
        const [reimu, wolf] = await notes();
        assert.match(reimu, /灵梦.*封魔针/);
        assert.match(wolf, /狼灵.*低速/);
        await verifyPortraits('th17', characterField, ['reimu']);
        await step(characterField, 'Next', '魔理沙');
        await step(characterField, 'Next', '妖梦');
        await verifyPortraits('th17', characterField, ['youmu']);
        const [youmu, stillWolf] = await notes();
        assert.match(youmu, /妖梦.*斩击/);
        assert.equal(stillWolf, wolf);
        await step(supportField, 'Next', '水獭灵');
        const [stillYoumu, otter] = await notes();
        assert.equal(stillYoumu, youmu);
        assert.match(otter, /水獭灵.*消弹/);
        await step(supportField, 'Next', '鹰灵');
        await step(characterField, 'Prev', '魔理沙');
        assert.equal(await page.$eval(supportField, node => node.textContent), '鹰灵');
        await step(supportField, 'Prev', '水獭灵');
      }
      assert.ok(await page.$eval('#mpRoomPanel', panel =>
        panel.scrollWidth <= panel.clientWidth + 1 && panel.getBoundingClientRect().width <= innerWidth));
      await click('#mpRoomPanelClose');
      await page.waitForSelector('#mpRoomPanel[open]', {hidden:true});
      await click('#mpLeaveRoom');
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('PASS: TH08, TH10, TH11 and TH17 portraits, selectors and guides on desktop and mobile');
} finally {
  await browser.close();
}
