import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import {findChromiumExecutable} from '../../lib/chromium-executable.mjs';

const origin = process.argv[2] || process.env.LAUNCHER_URL || 'http://127.0.0.1:5173/';
const browser = await puppeteer.launch({headless:true, executablePath:await findChromiumExecutable()});
const artwork = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="120"><rect width="600" height="120" fill="#203e80"/></svg>';
try {
  const page = await browser.newPage();
  await page.setViewport({width:1440,height:900});
  await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
  await page.evaluateOnNewDocument(() => localStorage.setItem('eagler-touhou-first-use-notice-seen-v1','1'));
  await page.setRequestInterception(true);
  page.on('request', request => {
    const {pathname} = new URL(request.url());
    if (pathname === '/profile-masthead-test-cover.svg' || pathname === '/assets/donation.webp') {
      return request.respond({contentType:'image/svg+xml',body:artwork});
    }
    if (!pathname.startsWith('/api/')) return request.continue();
    const body = pathname === '/api/v1/profiles/reimu'
      ? {username:'reimu',nickname:'Reimu',details:null,media:{cover:'/profile-masthead-test-cover.svg'}}
      : pathname === '/api/ready' ? {ready:true} : {user:null};
    return request.respond({contentType:'application/json',body:JSON.stringify(body)});
  });
  await page.goto(new URL('u/reimu?lang=zh-CN',origin),{waitUntil:'domcontentloaded'});
  const header = '.book-masthead[data-profile-cover-overlap]';
  await page.waitForSelector(header,{visible:true});
  await page.waitForFunction(() => document.querySelector('#profile-overview .profile-page-banner-cover img')?.naturalWidth > 0);
  const actions = [
    ['#mastheadHelpToggle','#mastheadHelpPanel[data-state="open"]'],
    ['#mastheadMenuToggle','#mastheadMenuPanel[data-state="open"]'],
    ['.book-theme-toggle','.custom-background-dialog[data-state="open"]'],
    ['.book-top-donation','#donationDialog[open]'],
  ];
  for (const [trigger, panel] of actions) {
    const control = await page.waitForSelector(`${header} ${trigger}:not(:disabled)`,{visible:true});
    assert.equal(await control.evaluate(button => {
      const {left,top,width,height} = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(left+width/2,top+height/2));
    }), true, `${trigger} receives pointer input while the masthead overlaps the cover`);
    await control.click();
    await page.waitForSelector(panel,{visible:true});
    await page.keyboard.press('Escape');
    await page.waitForSelector(panel,{hidden:true});
  }
  assert.equal(await page.$eval(header, node => getComputedStyle(node).pointerEvents), 'none',
    'the transparent masthead itself does not intercept pointer input');
  await page.click(`${header} #launcherLink`);
  await page.waitForSelector('.launcher-page-surface[data-page="library"] .book-library',{visible:true});
  assert.equal(await page.$(header), null, 'leaving the profile clears the cover overlap state');
  console.log('PASS: profile cover preserves pointer access to masthead menus, dialogs and home link');
} finally {await browser.close();}
