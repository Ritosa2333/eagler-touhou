import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import {fileURLToPath} from 'node:url';

const browser = await puppeteer.launch({executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true});
try {
  const page = await browser.newPage();
  await page.setViewport({width: 1440, height: 1000});
  const fixture = fileURLToPath(new URL('../visual/directory.html', import.meta.url)).replaceAll('\\', '/');
  await page.goto(new URL('/@fs/' + fixture, process.argv[2] || 'http://127.0.0.1:5173/'), {waitUntil: 'domcontentloaded'});
  await page.waitForSelector('.room-pass .pass-stub:enabled', {visible: true});
  await page.evaluate(() => document.fonts.ready);
  const size = await page.$$eval('.room-pass', rows => {
    const first = rows[0].getBoundingClientRect();
    const thumb = rows[0].querySelector('.book-rail-thumb').getBoundingClientRect();
    return [first.height, rows[1].getBoundingClientRect().top - first.bottom, thumb.width, thumb.height];
  });
  assert.deepEqual(size, [82, 12, 54, 54]);
  const states = await page.$$eval('.room-pass .lobby-room-state', labels =>
    labels.map(el => [el.dataset.state, el.getBoundingClientRect().width > 1, !!el.closest('[data-long-wait]')]));
  assert.ok(states.some(([state]) => state === 'recruiting'));
  assert.ok(states.some(([, visible]) => visible));
  assert.ok(states.every(([state, visible, longWait]) => visible === (longWait || state !== 'recruiting')));
  const duel = await page.$eval('.room-pass:has(.book-room-score)', ticket => {
    const rect = selector => ticket.querySelector(selector).getBoundingClientRect();
    const score = rect('.book-room-score');
    const label = rect('.pass-action');
    const state = rect('.lobby-room-state');
    return {
      left: score.left - rect('.lobby-public-player:first-child .lobby-seat-text').right,
      right: rect('.lobby-public-player:last-child .lobby-avatar').left - score.right,
      stacked: state.top >= label.bottom && Math.abs(state.left + state.right - label.left - label.right) < 1,
    };
  });
  assert.ok(duel.stacked, 'state is centered below the action');
  assert.ok(duel.left >= 12 && Math.abs(duel.left - duel.right) < 1, 'score has equal breathing room on both sides');
  for (const width of [1100, 1440]) {
    await page.setViewport({width, height: 1000});
    const layout = await page.$eval('.pass-work', work => {
      const box = selector => work.querySelector(selector).getBoundingClientRect();
      const title = box('.book-category-game-title');
      const subtitle = work.querySelector('.book-category-game-subtitle');
      const code = box('.lobby-room-code');
      const watchers = box('.lobby-room-watchers');
      const clock = box('.lobby-room-duration');
      return {
        hidden: getComputedStyle(subtitle).display === 'none',
        ordered: title.right < code.left && code.left - title.right <= 13 && code.right < watchers.left && watchers.right < clock.left
          && [code, watchers, clock].every(item => item.top < title.bottom && item.bottom > title.top),
      };
    });
    assert.deepEqual(layout, {hidden: true, ordered: true});
    if (width === 1100) {
      assert.ok(await page.$eval('.pass-work .lobby-room-music', track =>
        track.getBoundingClientRect().top >= track.parentElement.querySelector('.lobby-difficulty').getBoundingClientRect().bottom
        && track.scrollWidth <= track.clientWidth), 'a long track moves below the difficulty without clipping');
    }
  }
  // Explicit desktop selection must not survive as a ticket on a phone.
  await page.click('button[data-view="mixed"]');
  await page.click('button[data-view="list"]');
  await page.setViewport({width: 780, height: 1000});
  await page.waitForSelector('#roomList[data-view="mixed"] .lobby-room-row');
  assert.equal(await page.$('button[data-view="list"], .room-pass'), null);
  await page.setViewport({width: 1440, height: 1000});
  await page.waitForSelector('.room-pass .pass-stub:enabled', {visible: true});
  const stub = '.room-pass [data-entry="join"]:enabled';
  await page.hover(stub);
  assert.equal(await page.$eval(stub, el => getComputedStyle(el.querySelector('span')).textDecorationLine), 'underline');
  await page.click('[data-view="mixed"]');
  const join = '.lobby-room-row .lobby-join[data-at-seat]:enabled';
  await page.waitForSelector(join, {visible: true});
  await page.waitForSelector('.directory-work-heading .book-category-game-subtitle', {visible: true});
  // The screenshot fixture starts with all motion disabled.
  await page.evaluate(() => document.body.classList.remove('less-motion'));
  await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'no-preference'}]);
  const settle = () => page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await Promise.allSettled(document.getAnimations()
      .filter(animation => animation.effect.getTiming().iterations !== Infinity)
      .map(animation => animation.finished));
  });
  const style = selector => page.$eval(selector, el => {
    const railCover = el.querySelector('.book-category-game-cover');
    const paint = el.querySelector('.lobby-seat[data-empty]') ?? (el.matches('.book-category-choice') ? el.parentElement : railCover ?? el);
    const s = getComputedStyle(paint), r = el.getBoundingClientRect();
    const offset = node => node ? node.getBoundingClientRect().x - r.x : null;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d');
    const rgba = value => {
      context.clearRect(0,0,1,1);
      context.fillStyle = value;
      context.fillRect(0,0,1,1);
      return context.getImageData(0,0,1,1).data.join(',');
    };
    return {background: rgba(s.backgroundColor), color: rgba(s.color), transform: getComputedStyle(el).transform, width: r.width, height: r.height,
      pressed: el.getAttribute('aria-pressed'),
      railCover: offset(railCover)};
  });
  const toolbarColors = {};
  for (const theme of ['dark', 'light']) {
    await page.click('.directory-specimen-note button');
    await page.waitForFunction(name => document.documentElement.dataset.bookTheme === name, {}, theme);
    await page.mouse.move(0, 0); await settle(); await settle();
    const toolbar = await page.$$eval('.lobby-actions .lobby-button, .book-room-filter-trigger', buttons => buttons
      .filter(button => button.getBoundingClientRect().width > 0).map(button => {
        const css = getComputedStyle(button), rect = button.getBoundingClientRect();
        return {id: button.id, color: css.color, height: rect.height};
      }));
    assert.ok(toolbar.length >= 3);
    assert.ok(toolbar.every(control => control.height === (control.id === 'createButton' ? 38 : 40)),
      'desktop actions line up with the compact create button');
    toolbarColors[theme] = toolbar.find(control => control.id === 'codeButton').color;
    for (const selector of ['.book-room-filter-trigger', 'a.lobby-support-link', '.lobby-game-sidebar [data-book-category="original"]', '#refreshRooms', '.lobby-game-sidebar .book-rail-game', join]) {
      await page.mouse.move(0, 0); await settle();
      const before = await style(selector);
      await page.hover(selector); await settle();
      const after = await style(selector);
      assert.ok(after.color !== before.color || after.background !== before.background || after.railCover !== before.railCover, `${theme}/${selector}: visible hover`);
      assert.equal(after.width, before.width); assert.equal(after.height, before.height);
      assert.equal(after.pressed, before.pressed); assert.equal(after.transform, 'none');
      if (before.railCover !== null) {
        assert.ok(Math.abs(after.railCover - before.railCover - 5) < .02, 'the bookmark slides five pixels on hover');
      }
    }
    const selected = '.lobby-game-sidebar [data-selected="true"]';
    await page.mouse.move(0, 0); await settle(); const before = await style(selected);
    await page.hover(selected); await settle(); const after = await style(selected);
    assert.equal(after.background, before.background); assert.equal(after.color, before.color);
    await page.mouse.move(0, 0); await settle();
    const disabled = await style('#lobbyNetworkCheck:disabled');
    await page.hover('#lobbyNetworkCheck'); await settle();
    assert.deepEqual(await style('#lobbyNetworkCheck'), disabled);
    await page.hover(join); await page.mouse.down(); await settle();
    assert.equal((await style(join)).transform, 'none', 'No legacy scale on press');
    await page.mouse.move(0, 0); await page.mouse.up();
  }
  assert.notEqual(toolbarColors.dark, toolbarColors.light);
  const openFilters = async (columns) => {
    await page.click('.book-room-filter-trigger');
    const popup = await page.waitForSelector('.book-room-filter-popup[data-open]', {visible:true});
    await popup.evaluate(element => Promise.allSettled(element.getAnimations().map(animation => animation.finished)));
    assert.equal(await popup.$eval('.book-room-filter-groups', el => getComputedStyle(el).gridTemplateColumns.split(' ').length), columns);
    assert.ok(await popup.evaluate(el => el.getBoundingClientRect().left >= 0 && el.getBoundingClientRect().right <= innerWidth));
  };
  await openFilters(3);
  await page.keyboard.press('Escape');
  await page.waitForSelector('.book-room-filter-popup', {hidden:true});
  const originalRows = '.lobby-game-sidebar [data-book-category-group="original"] [data-lobby-rail-product]';
  const railBefore = await page.$$eval(originalRows, rows => rows.map(row => row.dataset.lobbyRailProduct));
  assert.ok(railBefore.length > 1, 'the expanded category has games to reorder');
  const favoriteId = railBefore.at(-1);
  const favoriteButton = `[data-book-sidebar-favorite="${favoriteId}"]`;
  const favoriteRow = '.lobby-game-sidebar [data-book-rail-product="' + favoriteId + '"]';
  const toggleFavorite = async () => {
    await page.click(favoriteRow, {button: 'right'});
    await page.waitForSelector(favoriteButton, {visible: true});
    await page.click(favoriteButton);
  };
  await toggleFavorite();
  await page.waitForFunction((selector,id) => {
    const first = document.querySelector(selector);
    return first?.dataset.lobbyRailProduct === id && first.getAnimations().some(animation =>
      animation.effect.getKeyframes().some(frame => Math.abs(parseFloat(frame.translate?.split(' ')[1])) > 10));
  }, {}, originalRows, favoriteId);
  await settle();
  await page.waitForSelector(favoriteButton, {hidden:true});
  await page.emulateMediaFeatures([{name: 'prefers-reduced-motion', value: 'reduce'}]);
  await toggleFavorite();
  const restored = await page.$$eval(originalRows, rows => ({order:rows.map(row => row.dataset.lobbyRailProduct),
    moving:rows.some(row => row.getAnimations().some(animation => animation.effect.getKeyframes().some(frame => frame.translate)))}));
  assert.deepEqual(restored, {order:railBefore, moving:false}, 'reduced motion preserves the order change without a slide');
  const row = '.lobby-game-sidebar .book-rail-game';
  await page.mouse.move(0, 0); await settle();
  const reduced = await style(row);
  await page.hover(row); await settle();
  assert.equal((await style(row)).railCover, reduced.railCover, 'reduced motion disables horizontal hover movement');
  for (const [width, height] of [[390, 844], [844, 390], [390, 844]]) {
    await page.setViewport({width, height, isMobile: true, hasTouch: true});
    await page.waitForSelector('#roomList[data-view="mixed"] .lobby-room-row');
    assert.equal(await page.$('button[data-view="list"], .room-pass'), null);
    await page.click('button[data-view="grouped"]');
    await page.waitForSelector('#roomList[data-view="grouped"] .lobby-room-row');
    await page.click('button[data-view="mixed"]');
  }
  await page.waitForSelector('.lobby-extras-toggle', {visible:true});
  await page.click('.lobby-extras-toggle');
  await page.waitForSelector('.directory-bookmark-handle', {visible:true});
  assert.equal(await page.$('.lobby-library'), null);
  const filterTrigger = '.book-room-filter-trigger';
  await page.mouse.move(0, 0); await settle();
  const idleFilter = await style(filterTrigger);
  await openFilters(2);
  await settle();
  assert.notEqual((await style(filterTrigger)).color, idleFilter.color, 'an open filter is highlighted');
  const openOption = '[data-room-facet="status"][data-room-value="open"]';
  const waitingOption = '[data-room-facet="status"][data-room-value="waiting"]';
  await page.waitForSelector(openOption, {visible:true});
  await page.click(openOption);
  await page.click(waitingOption);
  assert.equal(await page.$eval(filterTrigger, el => el.getAttribute('aria-expanded')), 'true');
  for (const selector of [openOption, waitingOption]) {
    assert.equal(await page.$eval(selector, el => el.getAttribute('aria-checked')), 'true');
  }
  await page.keyboard.press('Escape');
  await page.waitForSelector('.book-room-filter-popup', {hidden:true});
  assert.equal(await page.$eval(filterTrigger, el => el.dataset.active), 'true');
  await page.mouse.move(0, 0); await settle();
  assert.notEqual((await style(filterTrigger)).color, idleFilter.color, 'an applied filter stays highlighted after closing');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  for (const width of [320, 390, 600, 780, 781, 850, 1440]) {
    await page.setViewport({width, height:844});
    await page.waitForSelector('.book-room-filter-trigger', {visible:true});
    const compact = width <= 780;
    if (compact && await page.$('.lobby-extras-toggle[aria-expanded="false"]')) await page.click('.lobby-extras-toggle');
    await page.waitForSelector('.lobby-intro > .lobby-support-links',{visible:true});
    const layout = await page.evaluate(compact => {
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      const links = box('.lobby-support-links'), toolbar = box('.lobby-room-tools');
      const handle = box('.directory-bookmark-handle');
      if ((handle.width > 0) !== compact) return false;
      if (compact) return links.bottom <= toolbar.top && toolbar.right <= innerWidth + 1;
      const refresh = box('#refreshRooms');
      return links.right <= refresh.left && Math.abs((refresh.top + refresh.bottom) - (links.top + links.bottom)) < 1
        && links.bottom <= toolbar.top;
    }, compact);
    assert.equal(layout,true,`${width}px: desktop tools align beside refresh and only compact layouts show the right handle`);
  }
  console.log('PASS: lobby hover in both themes, favorite reorder, keyboard focus, reduced motion and narrow filtering');
} finally {await browser.close();}
