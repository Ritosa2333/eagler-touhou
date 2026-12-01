import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import puppeteer from 'puppeteer-core';
import {findChromiumExecutable} from '../../lib/chromium-executable.mjs';

const source = path => readFile(new URL('../../' + path, import.meta.url), 'utf8');
const [playerStyles, systemStyles, spectatorStyles, view, caret] = await Promise.all([
  source('public/styles.css'), source('app/ui/system.css'),
  source('app/components/player/spectator-playback.css'), source('app/shared/spectator-timeline-view.mjs'),
  source('public/assets/room-caret-right.svg'),
]);
const viewUrl = 'data:text/javascript;base64,' + Buffer.from(view).toString('base64');
const caretUrl = 'data:image/svg+xml;base64,' + Buffer.from(caret).toString('base64');
const browser = await puppeteer.launch({executablePath: await findChromiumExecutable(), headless: true});
try {
  const page = await browser.newPage();
  for (const [width, height] of [[852, 393], [390, 844], [320, 568]]) {
    await page.setViewport({width, height, isMobile: true, hasTouch: true, isLandscape: width > height});
    for (const score of [true, false]) {
      await page.goto('about:blank');
      await page.setContent(`<!doctype html><html data-ui-app><head>
        <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=contain">
        <style>@layer properties,foundation,theme,base,components,utilities;</style></head>
        <body><main style="height:200vh">Room behind the fullscreen player</main>
        <section id="player" class="player open" data-mobile-spectator-fullscreen>
          <div id="gameViewport" class="game-viewport"><iframe id="gameFrame" srcdoc="&lt;body style='background:#000'&gt;"></iframe></div>
          <div class="player-information-column"><div class="${score ? 'th09-playback-host' : 'spectator-playback-host'}" data-compact-spectator></div></div>
        </section></body></html>`);
      for (const content of [`@layer foundation {${playerStyles}}`, systemStyles, spectatorStyles]) await page.addStyleTag({content});
      if (width > height) await page.$eval('#player', player => player.requestFullscreen({navigationUI:'hide'}));
      await page.mouse.wheel({deltaY: 500});
      await page.evaluate(async ({url, caretUrl, score}) => {
        const {createSpectatorTimelineView} = await import(url);
        const mount = document.querySelector('[data-compact-spectator]');
        const player = createSpectatorTimelineView({mount, idPrefix:score ? 'spectator' : 'cooperativeSpectator',
          icons:{toggle: caretUrl}, onAction: action => {window.lastSpectatorAction = action;}});
        window.lastSpectatorAction = null;
        player.update({key:'live', min:0, position:1800, edge:3600, received:3600, paused:false,
          seeking:false, following:false, ended:false, marks:[], durationText:'0:30 / 1:00',
          summaryText:score ? undefined : 'Stage 4'});
        if (score) {
          for (const [kind, text] of [['player','P1(Long player name)'], ['value','<1 : 0>'], ['player','P2(Another player)']]) {
            const span = document.createElement('span');
            span.className = 'spectator-score-' + kind;
            span.textContent = text;
            player.slots.summary.append(span);
          }
        }
      }, {url: viewUrl, caretUrl, score});
      const result = await page.evaluate(() => {
        const panel = document.querySelector('.spectator-timeline'), bounds = panel.getBoundingClientRect();
        const button = panel.querySelector('.spectator-toggle').getBoundingClientRect();
        const viewport = document.getElementById('gameViewport'), gameBounds = viewport.getBoundingClientRect();
        const rootStyle = getComputedStyle(document.documentElement);
        return {width: bounds.width, height: bounds.height, right: bounds.right,
          bottom: bounds.bottom, buttonWidth: button.width, gutter: rootStyle.scrollbarGutter,
          scrollbar: rootStyle.scrollbarWidth, fullscreen: document.fullscreenElement?.id,
          gameTop: gameBounds.top, gameLeft: gameBounds.left,
          scroll: window.scrollY, viewportHeight: viewport.clientHeight, viewportScroll: viewport.scrollHeight,
          durationDisplay: getComputedStyle(panel.querySelector('.spectator-duration-slot')).display,
          detailsDisplay: getComputedStyle(panel.querySelector('.spectator-details')).display,
          visibleSummary: panel.querySelector('.spectator-score-slot').innerText};
      });
      assert.ok(result.width < 120 && result.height === 44 && result.buttonWidth === result.width,
        `${width}×${height}: one compact, touch-sized target (${JSON.stringify(result)})`);
      assert.ok(result.right <= width && result.bottom <= height, 'portrait and landscape stay inside the viewport');
      assert.equal(result.durationDisplay, 'none');
      assert.equal(result.detailsDisplay, 'none');
      assert.equal(result.visibleSummary, score ? '<1 : 0>' : 'Stage 4');
      assert.equal(result.gutter, 'auto');
      assert.equal(result.scrollbar, 'none');
      assert.equal(result.fullscreen, width > height ? 'player' : undefined);
      assert.deepEqual([result.gameTop, result.gameLeft], [0, 0]);
      assert.equal(result.scroll, 0, 'the room behind fullscreen does not scroll');
      assert.equal(result.viewportScroll, result.viewportHeight, 'the iframe contributes no extra scrollable line box');
      await page.tap('.spectator-score-slot');
      await page.waitForSelector('.spectator-details', {visible:true});
      await page.waitForSelector('.spectator-duration-slot', {visible:true});
      if (score) await page.waitForSelector('.spectator-score-player', {visible:true});
      await page.tap('.spectator-pause-button');
      assert.equal(await page.evaluate(() => window.lastSpectatorAction), 'pause');
      await page.tap('.spectator-toggle');
      await page.waitForSelector('.spectator-details', {hidden:true});
      if (width > height) await page.evaluate(() => document.exitFullscreen());
      await page.$eval('#player', player => player.removeAttribute('data-mobile-spectator-fullscreen'));
      assert.equal(await page.$eval('html', root => getComputedStyle(root).scrollbarGutter), 'stable');
    }
  }
  console.log('PASS: mobile fullscreen spectator summary, controls, and viewport containment');
} finally {
  await browser.close();
}
