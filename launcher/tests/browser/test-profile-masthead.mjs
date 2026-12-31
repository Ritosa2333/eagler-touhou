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
  const header = '.book-masthead';
  await page.waitForSelector(header,{visible:true});
  await page.waitForFunction(() => document.querySelector('#profile-overview .profile-cover > img')?.naturalWidth > 0);
  const navigationInsets = () => page.$eval(header, node => {
    const {left,right} = node.getBoundingClientRect();
    return [node.querySelector('.book-brand').getBoundingClientRect().left - left,
      right - node.querySelector('.account-ticket').getBoundingClientRect().right];
  });
  const assertTicketCorners = async selector => {
    assert.ok(await page.$eval(selector, node => {
      const print = getComputedStyle(node.querySelector('.ticket-print'));
      return getComputedStyle(node).borderRadius === '0px' && print.borderRadius === '0px' &&
        !print.clipPath.includes('round') && print.maskImage !== 'none';
    }), selector + ' has square corners and perforation cutouts');
  };
  const ticketSize = async trigger => {
    await page.waitForSelector(trigger, {visible:true});
    await page.evaluate(() => document.fonts.ready);
    await assertTicketCorners(trigger);
    const small = await page.$eval(trigger, button => {
      const box = selector => button.querySelector(selector).getBoundingClientRect();
      const label = button.querySelector('.account-ticket-name');
      const paper = box('.ticket-print');
      return {left:box('.account-avatar, :scope > svg').left - paper.left,
        right:box('.ticket-print svg:last-child').left - label.getBoundingClientRect().right,
        height:paper.height, width:paper.width, clipped:label.scrollWidth > label.clientWidth};
    });
    await page.click(trigger);
    await page.waitForSelector('.account-ticket-panel', {visible:true});
    await assertTicketCorners('.account-ticket-panel');
    const large = await page.$eval('.account-ticket-panel', panel => [panel.offsetWidth,panel.offsetHeight]);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.account-ticket-panel', {hidden:true});
    return {small,large};
  };
  const profileInsets = await navigationInsets();
  const cover = await page.$('#profile-overview .profile-page-banner-art');
  const mastheadBottom = await page.$eval(header, node => node.getBoundingClientRect().bottom);
  const coverBounds = await cover.boundingBox();
  assert.ok(Math.abs(coverBounds.y) < 1 && coverBounds.height > mastheadBottom, 'the cover extends behind the desktop masthead');
  assert.equal(await page.$eval(header, node => getComputedStyle(node).backgroundColor), 'rgba(0, 0, 0, 0)');
  const identity = await page.$eval('#profile-overview .profile-identity', node => node.getBoundingClientRect().toJSON());
  assert.equal(coverBounds.x, identity.left, 'cover starts at the profile content edge');
  assert.equal(coverBounds.width, identity.width, 'cover stays within the profile column');
  assert.ok(coverBounds.width < 1440);
  assert.ok(Math.abs(coverBounds.width / coverBounds.height - 3) < .01, 'the banner matches the shared crop');
  assert.equal(identity.bottom, coverBounds.y + coverBounds.height, 'desktop identity stays on the artwork');
  assert.equal(await page.$eval('#profile-overview', node => node.offsetHeight), coverBounds.height, 'no separate desktop strip');
  assert.ok(await page.$eval('#profile-overview', node => {
    const art = node.querySelector('.profile-page-banner-art').getBoundingClientRect();
    return ['.profile-avatar','.profile-name','.profile-action-buttons'].every(selector => {
      const bounds = node.querySelector(selector).getBoundingClientRect();
      return bounds.width > 0 && bounds.top >= art.top && bounds.bottom <= art.bottom;
    });
  }));
  const screenshot = await cover.screenshot({encoding:'base64'});
  const sideColors = await page.evaluate(async encoded => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + encoded;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width; canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return [20, image.width - 21].map(x => [...context.getImageData(x, Math.floor(image.height * .45), 1, 1).data]);
  }, screenshot);
  assert.deepEqual(sideColors, [[32,62,128,255],[32,62,128,255]], 'old transparent covers fill both sides of the profile banner');
  await page.setViewport({width:390,height:844});
  const phone = await page.$eval('#profile-overview', node => {
    const art = node.querySelector('.profile-page-banner-art').getBoundingClientRect();
    return {ratio:art.width / art.height, below:node.querySelector('.profile-identity').getBoundingClientRect().top >= art.bottom};
  });
  assert.ok(Math.abs(phone.ratio - 3) < .001 && phone.below, 'the same crop sits above the mobile identity');
  await page.setViewport({width:1440,height:900});
  const actions = [
    ['#mastheadHelpToggle','#mastheadHelpPanel[data-open]'],
    ['#mastheadMenuToggle','#mastheadMenuPanel[data-open]'],
    ['#mastheadMenuToggle','.custom-background-dialog[data-open]','.book-theme-toggle'],
    ['#mastheadSiteToggle','#donationDialog[open]','.book-menu-donation'],
  ];
  for (const [trigger, panel, item] of actions) {
    const control = await page.waitForSelector(`${header} ${trigger}:not(:disabled)`,{visible:true});
    assert.equal(await control.evaluate(button => {
      const {left,top,width,height} = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(left+width/2,top+height/2));
    }), true, `${trigger} receives pointer input on the profile`);
    await control.click();
    if (item) await page.locator(`:is(#mastheadMenuPanel,#mastheadSitePanel)[data-open] ${item}`).click();
    await page.waitForSelector(panel,{visible:true});
    await page.keyboard.press('Escape');
    await page.waitForSelector(panel,{hidden:true});
  }
  await page.click(`${header} #launcherLink`);
  await page.waitForSelector('.launcher-page-surface[data-page="library"] .book-library',{visible:true});
  assert.equal(await page.$('#profile-overview'), null, 'leaving the profile clears the banner');

  assert.deepEqual(profileInsets, await navigationInsets(), 'profile controls stay at the same edges as the library');
  const guest = await ticketSize('.account-login-link');
  await page.setViewport({width:390,height:844});
  await page.waitForSelector('.account-login-link', {visible:true});
  const rightInset = await page.$eval('.account-login-link', button => document.documentElement.clientWidth - button.getBoundingClientRect().right);
  await page.click('.account-login-link');
  await page.waitForSelector('.account-login-panel', {visible:true});
  await page.type('.account-login-panel [name="identity"]', 'sample');
  await page.type('.account-login-panel [name="password"]', 'sample');
  const mobile = await page.$eval('.account-login-panel', panel => {
    const {left,right} = panel.getBoundingClientRect();
    const labels = [...panel.querySelectorAll('.account-identity-field > span, .account-password-field > label')];
    return {left, right:document.documentElement.clientWidth - right,
      visible:labels.filter(label => label.offsetWidth > 1 && getComputedStyle(label).clipPath === 'none').length};
  });
  assert.ok(Math.abs(mobile.left - rightInset) < 1 && Math.abs(mobile.right - rightInset) < 1, 'mobile ticket fills the masthead between its gutters');
  assert.equal(mobile.visible, 2, 'both login labels remain visible after typing');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.account-login-panel', {hidden:true});
  await page.setViewport({width:1440,height:900});
  signedIn = true;
  await page.reload({waitUntil:'domcontentloaded'});
  const member = await ticketSize('.masthead-account-entry');
  const {width:guestWidth,...guestSpacing} = guest.small;
  const {width:memberWidth,...memberSpacing} = member.small;
  assert.ok(memberWidth > guestWidth && !member.small.clipped, 'the small ticket fits the sample nickname');
  assert.deepEqual(memberSpacing, guestSpacing, 'ticket height and gutters stay the same');
  assert.deepEqual(member.large, guest.large, 'the nickname does not widen the expanded ticket');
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
  await page.waitForSelector('.profile-image-crop-stage .reactEasyCrop_CropArea', {visible:true});
  const crop = await page.$eval('.profile-image-crop-stage .reactEasyCrop_CropArea', area => area.offsetWidth / area.offsetHeight);
  assert.ok(Math.abs(crop - 3) < .02, 'one 3:1 crop applies to every surface');
  await page.locator('::-p-text(Use image)').click();
  const stagedCover = '.settings-artwork .profile-cover > img[src^="data:image/"]';
  await page.waitForFunction(selector => document.querySelector(selector)?.naturalWidth > 0, {}, stagedCover);
  const staged = await page.$eval(stagedCover, image => {
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(image,0,0);
    const box = image.parentElement.getBoundingClientRect();
    return {ratio:canvas.width / canvas.height, preview:box.width / box.height,
      samples:[.1,.25,.5,.75,.9].map(fraction => {
        const [r,,b,a] = context.getImageData(Math.floor(canvas.width*fraction),Math.floor(canvas.height/2),1,1).data;
        return a === 255 ? (r > b ? 'red' : 'blue') : 'transparent';
      })};
  });
  assert.equal(staged.ratio, 3);
  assert.ok(Math.abs(staged.preview - 3) < .001, 'the player card matches the upload');
  assert.deepEqual(staged.samples, ['blue','blue','red','blue','blue'], 'the upload preserves the selected crop');
  console.log('PASS: shared 3:1 cover, desktop overlay, mobile identity, masthead and profile editor');
} finally {await browser.close();}
