import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import {findChromiumExecutable} from '../../lib/chromium-executable.mjs';

const origin = process.argv[2] || process.env.LAUNCHER_URL || 'http://127.0.0.1:5173/';
const browser = await puppeteer.launch({headless:true, executablePath:await findChromiumExecutable()});
const artwork = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="100"><rect x="150" width="300" height="100" fill="#203e80"/></svg>';
const details = {name:'Reimu', bio:'', avatar:'', cover:'', links:[], display:{}};
let signedIn = false;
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
      ? {username:'reimu',nickname:'Reimu',details,media:{cover:'/profile-masthead-test-cover.svg'}}
      : pathname === '/api/v1/me/profile' ? {draft:details,review:{}}
      : pathname === '/api/auth/get-session' ? {user:signedIn ? {username:'reimu',name:'Reimu'} : null}
      : pathname === '/api/ready' ? {ready:true} : {user:null};
    return request.respond({contentType:'application/json',body:JSON.stringify(body)});
  });
  await page.goto(new URL('u/reimu?lang=zh-CN',origin),{waitUntil:'domcontentloaded'});
  const header = '.book-masthead[data-profile-cover-overlap]';
  await page.waitForSelector(header,{visible:true});
  await page.waitForFunction(() => document.querySelector('#profile-overview .profile-cover-backdrop')?.naturalWidth > 0);
  const cover = await page.$('#profile-overview .profile-page-banner-art');
  const screenshot = await cover.screenshot({encoding:'base64'});
  const sideColors = await page.evaluate(async encoded => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + encoded;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width; canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return [20, image.width - 21].map(x => [...context.getImageData(x, Math.floor(image.height * .75), 1, 1).data]);
  }, screenshot);
  assert.deepEqual(sideColors, [[32,62,128,255],[32,62,128,255]], 'old transparent covers fill both sides of the profile banner');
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

  signedIn = true;
  await page.goto(new URL('u/reimu?lang=en#edit',origin),{waitUntil:'domcontentloaded'});
  await page.waitForSelector('#settings-cover');
  await page.$eval('#settings-cover', async input => {
    const canvas = document.createElement('canvas');
    canvas.width = 900; canvas.height = 600;
    const context = canvas.getContext('2d');
    context.fillStyle = '#203e80'; context.fillRect(0, 0, 900, 600);
    context.fillStyle = '#bf3b24'; context.fillRect(300, 0, 300, 600);
    const blob = await new Promise(resolve => canvas.toBlob(resolve));
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], 'cover.png', {type:'image/png'}));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', {bubbles:true}));
  });
  const coverPreviews = '.profile-image-crop-cover-previews canvas';
  await page.waitForFunction(selector => document.querySelector(selector)?.getContext('2d').getImageData(0,0,1,1).data[3] === 255, {}, coverPreviews);
  const crops = await page.$$eval(coverPreviews, ([mobile, desktop]) => {
    const read = (canvas,x) => [...canvas.getContext('2d').getImageData(x, canvas.height / 2, 1, 1).data];
    const offset = (desktop.width - mobile.width) / 2;
    return {sizes:[mobile.width / mobile.height, desktop.width / desktop.height],
      alphas:[read(desktop,0)[3],read(desktop,desktop.width - 1)[3]],
      centerMatches:[1, Math.floor(mobile.width / 2), mobile.width - 2].every(x =>
        read(mobile,x).join(',') === read(desktop,x + offset).join(','))};
  });
  assert.deepEqual(crops, {sizes:[3,6], alphas:[255,255], centerMatches:true});
  await page.locator('::-p-text(Use image)').click();
  const stagedCover = '.settings-artwork .profile-cover-frame > img[src^="data:image/"]';
  await page.waitForFunction(selector => document.querySelector(selector)?.naturalWidth > 0, {}, stagedCover);
  const staged = await page.$eval(stagedCover, image => {
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(image,0,0);
    return {ratio:canvas.width / canvas.height,
      alphas:[0,canvas.width - 1].map(x => context.getImageData(x,Math.floor(canvas.height / 2),1,1).data[3])};
  });
  assert.deepEqual(staged, {ratio:6, alphas:[255,255]}, 'the prepared upload contains the same completed sides as the preview');
  console.log('PASS: profile cover fills legacy gaps, preserves masthead access, and previews the complete desktop image');
} finally {await browser.close();}
