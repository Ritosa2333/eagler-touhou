import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import puppeteer from 'puppeteer-core';
import {findChromiumExecutable} from '../../lib/chromium-executable.mjs';

const source = path => readFile(new URL('../../' + path, import.meta.url), 'utf8');
const [playerStyles, systemStyles, spectatorStyles, playbackStyles, replayStyles, view, caret] = await Promise.all([
  source('public/styles.css'), source('app/ui/system.css'),
  source('app/components/player/spectator-playback.css'), source('app/components/player/playback-fullscreen.css'),
  source('app/components/player/replay-workspace.css'), source('app/shared/spectator-timeline-view.mjs'),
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
      for (const content of [`@layer foundation {${playerStyles}}`, systemStyles, spectatorStyles, playbackStyles]) await page.addStyleTag({content});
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
  for (const replay of [false,true]) {
    await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true,isLandscape:false});
    await page.goto('about:blank');
    await page.setContent(`<!doctype html><html data-ui-app style="--kit-background:white"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=contain">
      <style>@layer properties,foundation,theme,base,components,utilities;</style>
      <body><main style="height:200vh;background:white"></main><section id="player" class="player open ${replay ? 'replay-workspace' : ''}">
      <div class="player-stage" ${replay ? '' : 'style="display:contents"'}><div id="gameViewport" class="game-viewport">
      <iframe id="gameFrame" srcdoc="&lt;body style='margin:0;background:#000'&gt;&lt;div style='position:absolute;inset:25% 30%;background:#346536'&gt;&lt;/div&gt;"></iframe>
      </div></div></section></body></html>`);
    for (const content of [`@layer foundation {${playerStyles}}`, systemStyles, replayStyles, playbackStyles]) await page.addStyleTag({content});
    await page.evaluate(async replay => {
      const player=document.getElementById('player');
      if (!replay) player.setAttribute('data-mobile-spectator-fullscreen','');
      window.playbackDocument=document.getElementById('gameFrame').contentDocument;
      await (replay ? document.getElementById('gameViewport') : player).requestFullscreen({navigationUI:'hide'});
    },replay);
    for (const [width,height] of [[390,844],[852,393],[390,844]]) {
      await page.setViewport({width,height,isMobile:true,hasTouch:true,isLandscape:width>height});
      await page.waitForFunction((w,h)=>innerWidth===w&&innerHeight===h,{},width,height);
      const state=await page.evaluate(()=>{
        const size=element=>{const {x,y,width,height}=element.getBoundingClientRect();return [x,y,width,height];};
        const colors=[document.documentElement,document.body,document.fullscreenElement,document.getElementById('gameViewport')].map(node=>getComputedStyle(node).backgroundColor);
        const frame=document.getElementById('gameFrame');
        return {target:document.fullscreenElement.id,fullscreen:size(document.fullscreenElement),frame:size(frame),sameDocument:frame.contentDocument===window.playbackDocument,colors};
      });
      assert.deepEqual(state,{target:replay?'gameViewport':'player',fullscreen:[0,0,width,height],frame:[0,0,width,height],sameDocument:true,colors:Array(4).fill('rgb(0, 0, 0)')});
      const screenshot=Buffer.from(await page.screenshot()).toString('base64');
      const corners=await page.evaluate(async base64=>{
        const image=new Image();image.src='data:image/png;base64,'+base64;await image.decode();
        const canvas=new OffscreenCanvas(image.width,image.height), context=canvas.getContext('2d');context.drawImage(image,0,0);
        return [[0,0],[image.width-1,0],[0,image.height-1],[image.width-1,image.height-1]].map(([x,y])=>Array.from(context.getImageData(x,y,1,1).data));
      },screenshot);
      assert.deepEqual(corners,Array(4).fill([0,0,0,255]),'the rotated frame and its letterbox stay opaque black');
    }
    await page.evaluate(()=>{document.querySelector('#player').removeAttribute('data-mobile-spectator-fullscreen');return document.exitFullscreen();});
    assert.equal(await page.$eval('html', root=>getComputedStyle(root).scrollbarGutter),'stable');
  }
  console.log('PASS: mobile spectator controls and portrait–landscape fullscreen coverage in live and replay');
} finally {
  await browser.close();
}
