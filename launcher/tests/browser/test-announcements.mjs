import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createServer} from 'vite';
import {findChromiumExecutable} from '../../lib/chromium-executable.mjs';

let server;
if (!process.argv[2]) {
  process.env.VITE_ACCOUNTS_ENABLED = 'true';
  process.env.VITE_FEEDBACK_INBOX_ENABLED = 'true';
  server = await createServer({root:resolve(import.meta.dirname,'../..'), configFile:false, optimizeDeps:{entries:['tests/visual/announcements.html']}, esbuild:{jsx:'automatic'}, server:{host:'127.0.0.1',port:0}});
  await server.listen();
}
const origin = new URL(process.argv[2] || server.resolvedUrls.local[0] + 'tests/visual/announcements.html');
const browser = await puppeteer.launch({headless:true, executablePath:await findChromiumExecutable(), args:['--no-proxy-server']});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(90000);
  page.setDefaultNavigationTimeout(90000);
  await page.evaluateOnNewDocument(() => localStorage.setItem('eagler-touhou-first-use-notice-seen-v1', '1'));
  let writes = 0, nativeReads = 0, deleted = false;
  const chinese = '## 游戏\n\n1. 东方灵异传 / th01\n    1. 恢复原版过场\n    2. 修复开球轨迹\n2. 东方梦时空 / th03\n    1. 进一步减弱白闪\n    2. 改善联机画面\n\n## 界面\n\n1. 调整手机设置入口\n2. 统一压缩游戏封面\n3. 补齐错误提示\n4. 最后一条完整内容';
  const english = '## Games\n\n1. Highly Responsive to Prayers / th01\n    1. Restored cutscenes\n\n## Interface\n\n1. Updated mobile navigation';
  await page.setRequestInterception(true);
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (!path.startsWith('/api/')) return request.continue();
    const headers = {'Access-Control-Allow-Origin':origin.origin, 'Access-Control-Allow-Credentials':'true',
      'Access-Control-Allow-Headers':'content-type', 'Access-Control-Allow-Methods':'GET, POST, OPTIONS'};
    if (request.method() === 'OPTIONS') return request.respond({status:204, headers});
    if (request.method() !== 'GET') writes++;
    let body = {items:[]};
    if (path === '/api/ready') body = {ready:true};
    if (path === '/api/auth/get-session') body = {user:{username:'writer', name:'Writer'}};
    if (path === '/api/v1/announcements') {nativeReads++; body = {canPublish:true, nextBefore:null, items:[]};}
    if (path === '/api/v1/feedback/updates') {
      const older = new URL(request.url()).searchParams.has('cursor');
      body = {data:older ? [{id:'01900000-0000-7000-8000-000000000002',content:'Older update to delete', contentEn:'Older update to delete',publishedAt:'2026-12-05T00:00:00Z',author:{name:'Actual author',username:null,image:null}}] : [{id:'01900000-0000-7000-8000-000000000001',title:'HIDDEN TITLE',content:chinese,contentEn:english,publishedAt:'2026-12-06T00:00:00Z',author:{name:'Actual author',username:null,image:null}}],pagination:{nextCursor:older || deleted ? null : 'older'}};
    }
    return request.respond({status:200, contentType:'application/json', headers, body:JSON.stringify(body)});
  });
  for (const width of [1280,390]) {
    deleted = false;
    await page.setViewport({width,height:844});
    await page.goto(new URL('?section=announcements&lang=zh-CN',origin).href,{waitUntil:'domcontentloaded'});
    await page.waitForSelector('.announcement-copy .feedback-markdown');
    await page.waitForFunction(() => document.querySelector('.announcement-copy')?.dataset.collapsed === 'true');
    assert.equal(await page.$('.message-announcements .message-composer'),null,'main site has no publishing controls even for an old canPublish response');
    assert.equal(await page.$('.announcement-entry article > h2'),null,'article title is hidden');
    assert.match(await page.$eval('.announcement-entry footer', e=>e.textContent),/Actual author/);
    assert.ok(await page.$('.announcement-site-avatar'),'missing author image uses website SVG');
    await page.locator('.announcement-more').click();
    await page.waitForFunction(() => {
      const clip=document.querySelector('.announcement-clip');
      return document.querySelector('.announcement-copy')?.dataset.collapsed==='false' && clip.clientHeight>=clip.scrollHeight-1;
    });
    assert.equal(await page.$eval('.feedback-markdown > ol:last-child > li:last-child', e=>e.textContent),'最后一条完整内容');
    await page.locator('.message-announcements > button').click();
    await page.waitForFunction(()=>document.querySelectorAll('.announcement-entry').length===2);
    deleted=true;
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await page.waitForFunction(()=>document.querySelectorAll('.announcement-entry').length===1);
    assert.equal(await page.$('.message-announcements > button'),null);
    if(process.env.ANNOUNCEMENT_SCREENSHOTS){
      await mkdir(process.env.ANNOUNCEMENT_SCREENSHOTS,{recursive:true});
      await page.screenshot({path:resolve(process.env.ANNOUNCEMENT_SCREENSHOTS,`announcements-${width}.png`),fullPage:true});
    }
  }
  await page.goto(new URL('?section=announcements&lang=en',origin).href,{waitUntil:'domcontentloaded'});
  await page.waitForSelector('.announcement-copy .feedback-markdown');
  assert.match(await page.$eval('.feedback-markdown',e=>e.textContent),/Updated mobile navigation/);
  assert.equal(writes,0);
  assert.equal(nativeReads,0);
  console.log('PASS announcements: read-only, no title, author, Chinese/English, nested list expansion and deletion refresh on desktop and mobile');
} finally { await browser.close(); await server?.close(); }
