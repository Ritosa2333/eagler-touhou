import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import {findChromiumExecutable} from '../../lib/chromium-executable.mjs';

const origin = new URL(process.argv[2] || 'http://127.0.0.1:5173/');
const browser = await puppeteer.launch({headless:true, executablePath:await findChromiumExecutable()});
try {
  const page = await browser.newPage();
  await page.setViewport({width:1280, height:860});
  await page.evaluateOnNewDocument(() => localStorage.setItem('eagler-touhou-first-use-notice-seen-v1', '1'));
  let canPublish = true;
  const items = [];
  const posts = [];
  await page.setRequestInterception(true);
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (!path.startsWith('/api/')) return request.continue();
    const headers = {'Access-Control-Allow-Origin':origin.origin, 'Access-Control-Allow-Credentials':'true',
      'Access-Control-Allow-Headers':'content-type', 'Access-Control-Allow-Methods':'GET, POST, OPTIONS'};
    if (request.method() === 'OPTIONS') return request.respond({status:204, headers});
    let body = {items:[]};
    if (path === '/api/ready') body = {ready:true};
    if (path === '/api/auth/get-session') body = {user:{username:'editor-fixture', name:'Editor fixture'}};
    if (path === '/api/v1/announcements') {
      body = {canPublish, nextBefore:null, items};
      if (request.method() === 'POST') {
        assert.ok(canPublish);
        const payload = JSON.parse(request.postData());
        posts.push(payload);
        items.push({id:1, author:'Editor fixture', body:payload.body, publishedAt:Date.now()});
        body = {ok:true};
      }
    }
    return request.respond({status:200, contentType:'application/json', headers, body:JSON.stringify(body)});
  });
  const url = new URL('?section=announcements&lang=zh-CN', origin).href;
  await page.goto(url, {waitUntil:'domcontentloaded'});
  const field = '.announcement-editor textarea';
  const tool = label => `.announcement-editor-tools button[aria-label="${label}"]`;
  const edit = async (value, selection = value) => {
    await page.locator(field).fill(value);
    await page.$eval(field, (node, selection) => {
      const start = node.value.indexOf(selection);
      node.focus();
      node.setSelectionRange(start, start + selection.length);
    }, selection);
  };
  const current = () => page.$eval(field, node => ({value:node.value,
    selection:node.value.slice(node.selectionStart, node.selectionEnd), focused:document.activeElement === node}));
  const shortcut = async key => {
    const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
    await page.keyboard.down(modifier);
    await page.keyboard.press(key);
    await page.keyboard.up(modifier);
  };
  await edit('A notice today', 'notice');
  await page.locator(tool('粗体')).click();
  assert.deepEqual(await current(), {value:'A **notice** today', selection:'notice', focused:true});
  await shortcut('z');
  assert.equal((await current()).value, 'A notice today', 'formatting is undoable');
  await edit('公告', '');
  await page.locator(tool('粗体')).click();
  await page.keyboard.type('Hello');
  assert.equal((await current()).value, '**Hello**公告', 'typing uses the inserted markers');
  await edit('这条公告', '公告');
  await shortcut('i');
  assert.equal((await current()).value, '这条*公告*');
  for (const [label, before, after] of [
    ['标题', '公告', '## 公告'], ['无序列表', '第一条\n第二条', '- 第一条\n- 第二条'],
    ['有序列表', '甲\n乙', '1. 甲\n2. 乙'], ['引用', '公告', '> 公告'],
    ['行内代码', 'code', '`code`'], ['行内代码', '`code`', '`` `code` ``'], ['代码块', 'code', '```\ncode\n```'],
  ]) {
    await edit(before);
    await page.locator(tool(label)).click();
    assert.equal((await current()).value, after, label);
  }
  await edit('站点');
  await shortcut('k');
  assert.equal((await current()).selection, 'https://');
  await page.keyboard.type('https://touhouonline.com/');
  assert.equal((await current()).value, '[站点](https://touhouonline.com/)');
  const long = 'a'.repeat(4000);
  await edit(long);
  await page.locator(tool('粗体')).click();
  assert.equal((await current()).value, long, 'formatting cannot exceed the existing announcement limit');

  const draft = '## 公告\n\n**粗体**和*斜体*\n\n- 第一条\n- 第二条\n\n> 一段引用\n\n[站点](https://touhouonline.com/)\n\n```\ncode\n```';
  await edit(draft);
  await page.locator(tool('预览')).click();
  await page.waitForSelector('.announcement-editor-preview .feedback-markdown h2', {visible:true});
  const rendered = await page.$eval('.announcement-editor-preview .feedback-markdown', node => node.innerHTML);
  for (const tag of ['h2','strong','em','ul','blockquote','a','code']) assert.match(rendered, new RegExp(`<${tag}[ >]`));
  assert.equal(await page.$eval(field, node => getComputedStyle(node).display), 'none');
  assert.equal(posts.length, 0, 'preview never publishes');
  await page.locator(tool('预览')).click();
  assert.equal((await current()).value, draft);
  await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});
  await page.goto(url, {waitUntil:'domcontentloaded'});
  await edit(draft);
  await page.waitForSelector(tool('预览'), {visible:true});
  assert.ok(await page.$eval('.announcement-editor', node => node.scrollWidth <= node.clientWidth), 'tools fit mobile');
  await page.locator(tool('预览')).click();
  await page.locator('.message-composer button[type="submit"]').click();
  await page.waitForSelector('.announcement-copy-content .feedback-markdown h2', {visible:true});
  assert.equal(await page.$eval('.announcement-copy-content .feedback-markdown', node => node.innerHTML), rendered);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].body, draft);
  assert.ok(posts[0].requestId);
  await page.waitForSelector(field, {visible:true});
  assert.equal((await current()).value, '');
  canPublish = false;
  await page.goto(url, {waitUntil:'domcontentloaded'});
  await page.waitForSelector('.announcement-copy-content .feedback-markdown h2', {visible:true});
  assert.equal(await page.$('.announcement-editor'), null, 'readers do not see publishing tools');
  console.log('PASS: announcement formatting, undo, shortcuts, preview, publishing, mobile layout and reader access');
} finally {await browser.close();}
