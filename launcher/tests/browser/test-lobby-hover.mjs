import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true});
try {
  const page = await browser.newPage();
  await page.setViewport({width: 1440, height: 1000});
  await page.goto(new URL('lobby.html', process.argv[2] || 'http://127.0.0.1:5173/'), {waitUntil: 'networkidle2'});
  // Local style fixture: no live room or relay action is invoked.
  await page.$eval('.book-directory', el => {
    const fixture = document.createElement('section');
    fixture.innerHTML = '<div class="lobby-room-row lobby-room-initial"><button id="hoverJoin" class="ui-button ui-control lobby-button lobby-join" data-ui-variant="primary" data-entry="join">加入</button></div>';
    el.append(fixture);
  });
  const settle = () => page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await Promise.allSettled(document.getAnimations()
      .filter(animation => animation.effect.getTiming().iterations !== Infinity)
      .map(animation => animation.finished));
  });
  const style = selector => page.$eval(selector, el => {
    const s = getComputedStyle(el.matches('.book-category-choice') ? el.parentElement : el), r = el.getBoundingClientRect();
    const cover = el.querySelector('.book-lobby-cover');
    const railCover = el.querySelector('.book-category-game-cover');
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
    return {background: rgba(s.backgroundColor), color: rgba(s.color), transform: s.transform, width: r.width, height: r.height,
      pressed: el.getAttribute('aria-pressed'), coverScale: cover && getComputedStyle(cover).scale,
      railCover: offset(railCover),
      railMarker: railCover && offset(el.parentElement.querySelector('.book-lobby-sidebar-check')),
      railFavorite: railCover && offset(el.parentElement.querySelector('.book-favorite'))};
  });
  const toolbarFills = {};
  for (const theme of ['dark', 'light']) {
    await page.evaluate(theme => document.documentElement.dataset.bookTheme = theme, theme);
    await page.mouse.move(0, 0); await settle(); await settle();
    const toolbar = await page.$$eval('.lobby-actions .lobby-button, .book-room-filter-trigger', buttons => buttons
      .filter(button => button.getBoundingClientRect().width > 0).map(button => {
        const css = getComputedStyle(button), rect = button.getBoundingClientRect();
        return {background: css.backgroundColor, width: rect.width, height: rect.height};
      }));
    assert.ok(toolbar.length >= 3);
    assert.ok(toolbar.every(control => control.height === 44), 'main room controls retain their original touch targets');
    toolbarFills[theme] = toolbar[0].background;
    for (const selector of ['.book-room-filter-trigger', '#lobbyNetworkCheck', '.lobby-game-sidebar [data-book-category="original"]', '#refreshRooms', '.lobby-game-sidebar .book-rail-game', '#hoverJoin']) {
      await page.mouse.move(0, 0); await settle();
      const before = await style(selector);
      await page.hover(selector); await settle();
      const after = await style(selector);
      assert.ok(after.background !== before.background || after.coverScale !== before.coverScale, `${theme}/${selector}: visible hover`);
      assert.equal(after.width, before.width); assert.equal(after.height, before.height);
      assert.equal(after.pressed, before.pressed); assert.equal(after.transform, 'none');
      if (before.railCover !== null) {
        assert.ok(Math.abs(after.railCover - before.railCover - .75) < .02, 'the artwork follows the shared micro nudge');
        assert.equal(after.railMarker, before.railMarker, 'the separate selection target stays fixed');
        assert.equal(after.railFavorite, before.railFavorite, 'the favorite remains at the row edge');
      }
    }
    const selected = '.lobby-game-sidebar [data-selected="true"]';
    await page.mouse.move(0, 0); await settle(); const before = await style(selected);
    await page.hover(selected); await settle(); const after = await style(selected);
    assert.equal(after.background, before.background); assert.equal(after.color, before.color);
    if (await page.$eval('#createButton', button => button.disabled)) {
      await page.mouse.move(0, 0); await settle(); const disabled = await style('#createButton');
      await page.hover('#createButton'); await settle(); assert.deepEqual(await style('#createButton'), disabled);
    }
    await page.hover('#hoverJoin'); await page.mouse.down(); await settle();
    assert.equal((await style('#hoverJoin')).transform, 'none', 'No legacy scale on press');
    await page.mouse.up();
  }
  assert.notEqual(toolbarFills.dark, toolbarFills.light);
  const openFilters = async (columns) => {
    await page.click('.book-room-filter-trigger');
    const popup = await page.waitForSelector('.book-room-filter-popup[data-state="open"]', {visible:true});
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
  await page.focus(favoriteButton);
  await page.keyboard.press('Space');
  await page.waitForFunction((selector,id) => {
    const first = document.querySelector(selector);
    return first?.dataset.lobbyRailProduct === id && first.getAnimations().some(animation =>
      animation.effect.getKeyframes().some(frame => Math.abs(parseFloat(frame.translate?.split(' ')[1])) > 10));
  }, {}, originalRows, favoriteId);
  await settle();
  assert.equal(await page.$eval(favoriteButton, button => document.activeElement === button && button.getAttribute('aria-pressed') === 'true'), true,
    'the favorite slides to the front of its category without losing keyboard focus');
  await page.emulateMediaFeatures([{name: 'prefers-reduced-motion', value: 'reduce'}]);
  await page.keyboard.press('Space');
  const restored = await page.$$eval(originalRows, rows => ({order:rows.map(row => row.dataset.lobbyRailProduct),
    moving:rows.some(row => row.getAnimations().some(animation => animation.effect.getKeyframes().some(frame => frame.translate)))}));
  assert.deepEqual(restored, {order:railBefore, moving:false}, 'reduced motion preserves the order change without a slide');
  const row = '.lobby-game-sidebar .book-rail-game';
  await page.mouse.move(0, 0); await settle();
  const reduced = await style(row);
  await page.hover(row); await settle();
  assert.equal((await style(row)).railCover, reduced.railCover, 'reduced motion disables horizontal hover movement');
  await page.setViewport({width: 390, height: 844, isMobile: true, hasTouch: true});
  await page.waitForSelector('.book-lobby-picker-trigger', {visible:true});
  assert.ok(await page.$eval('[data-lobby-icon] .book-lobby-cover', el => parseFloat(getComputedStyle(el).transitionDuration) < .00001));
  const filterTrigger = '.book-room-filter-trigger';
  await page.mouse.move(0, 0); await settle();
  const idleFilter = await style(filterTrigger);
  await openFilters(2);
  await settle();
  assert.notEqual((await style(filterTrigger)).background, idleFilter.background, 'an open filter is highlighted');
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
  assert.notEqual((await style(filterTrigger)).background, idleFilter.background, 'an applied filter stays highlighted after closing');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  for (const width of [320, 390, 600, 780, 781, 850, 1440]) {
    await page.setViewport({width, height:844});
    await page.waitForSelector('.book-room-filter-trigger', {visible:true});
    const compact = width <= 780;
    await page.waitForSelector((compact ? '.lobby-intro' : '.lobby-room-tools') + ' > .lobby-support-links',{visible:true});
    const layout = await page.evaluate(compact => {
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      const links = box('.lobby-support-links'), toolbar = box('.lobby-room-tools');
      if (compact) {
        const games = box('.book-lobby-games');
        return links.bottom <= games.top && games.bottom <= toolbar.top && toolbar.right <= innerWidth + 1;
      }
      const filter = box('.book-room-filter-trigger');
      return filter.right < links.left && Math.abs((filter.top + filter.bottom) - (links.top + links.bottom)) < 1
        && links.right <= toolbar.right;
    }, compact);
    assert.equal(layout,true,`${width}px: desktop links sit beside the filter; mobile keeps its original order`);
  }
  console.log('PASS: lobby hover in both themes, favorite reorder, keyboard focus, reduced motion and narrow filtering');
} finally {await browser.close();}
