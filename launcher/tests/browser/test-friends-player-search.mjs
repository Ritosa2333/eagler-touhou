import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import puppeteer from 'puppeteer-core';
import {findChromiumExecutable} from '../../lib/chromium-executable.mjs';
import {authoredSourcesPlugin} from '../react-main/authored-sources.mjs';

const project = resolve(import.meta.dirname, '../..');
const {outputFiles} = await build({
  absWorkingDir: project, outfile: 'friends-fixture.js', bundle: true, write: false, jsx: 'automatic',
  define: {'import.meta.env': JSON.stringify({VITE_ACCOUNTS_ENABLED: 'true'})},
  plugins: [authoredSourcesPlugin(project)],
  stdin: {resolveDir: project, loader: 'tsx', contents: `
    import {BrowserRouter, useLocation} from 'react-router';
    import {createRoot} from 'react-dom/client';
    import {LocaleProvider} from './app/i18n';
    import {AppLink} from './app/components/launcher/AppLink';
    import {SocialSection, SocialProvider, SocialFollowControl, profileSocialTab} from './app/components/launcher/SocialSection';
    import './app/components/launcher/profile-preview.css';
    import './app/ui/patterns.css';
    function Page() {
      const {pathname, search, hash} = useLocation();
      const tab = profileSocialTab(search, hash);
      if (pathname === '/u/alice' && tab) return <main className="profile-page">
        <SocialProvider username="alice" includeLists list={tab}>
          <SocialSection username="alice" tab={tab}/>
        </SocialProvider>
      </main>;
      return <main>
        <AppLink id="profile-back" href="/u/alice?social=friends" replace returnToEntry>Back</AppLink>
        {pathname === '/u/youmu' && <SocialProvider username="youmu" includeLists={false}><SocialFollowControl username="youmu"/></SocialProvider>}
      </main>;
    }
    createRoot(document.querySelector('#root')).render(
      <BrowserRouter><LocaleProvider locale="en"><Page/></LocaleProvider></BrowserRouter>
    );
  `},
});
const files = new Map(outputFiles.map(file => [file.path.endsWith('.css') ? '/friends-fixture.css' : '/friends-fixture.js', file.contents]));
const profiles = {
  marisa: {username: 'marisa', nickname: 'Youmu（好友昵称）'},
  youmu: {username: 'youmu', nickname: 'Youmu Konpaku'},
  reimu: {username: 'reimu', nickname: 'Reimu', regionCode: 'JP', countryCode: 'US'},
  reisen: {username: 'reisen', nickname: 'Reisen', countryCode: 'SG'},
  sanae: {username: 'sanae', nickname: 'Sanae'},
};
const reads = [];
const followWrites = [];
let followingYoumu = false;
const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://friends-fixture.invalid');
  if (files.has(url.pathname)) {
    response.setHeader('Content-Type', url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript');
    return response.end(files.get(url.pathname));
  }
  if (url.pathname.startsWith('/api/')) {
    response.setHeader('Content-Type', 'application/json');
    reads.push(url.pathname + url.search);
    if (url.pathname === '/api/ready') return response.end(JSON.stringify({ready: true}));
    if (url.pathname === '/api/v1/profiles/youmu/social') return response.end(JSON.stringify({
      visible: true, following: followingYoumu, friends: [], followingUsers: [], followers: [],
    }));
    if (url.pathname === '/api/v1/me/following' && request.method === 'POST') {
      let body = '';
      for await (const chunk of request) body += chunk;
      const intent = JSON.parse(body);
      followWrites.push(intent);
      followingYoumu = intent.follow;
      return response.end(JSON.stringify({following: followingYoumu}));
    }
    if (url.pathname === '/api/v1/profiles/alice/social') return response.end(JSON.stringify({
      visible: true, following: null, friends: [profiles.marisa],
      followingUsers: [{username: 'reisen', nickname: 'Reisen'}],
      followers: [{username: 'reimu', nickname: 'Reimu'}, profiles.sanae],
    }));
    const username = url.pathname.split('/').at(-1);
    if (Object.hasOwn(profiles, username)) return response.end(JSON.stringify(profiles[username]));
    response.writeHead(username === 'unavailable' ? 503 : 404);
    return response.end('{}');
  }
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  response.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<link rel="stylesheet" href="/friends-fixture.css"><div id="root"></div><script src="/friends-fixture.js"></script>');
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await puppeteer.launch({headless: true, executablePath: await findChromiumExecutable()});
  for (const width of [1024, 320]) {
    followingYoumu = false;
    const firstRead = reads.length;
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewport({width, height: 720, isMobile: width === 320, hasTouch: width === 320});
    const entry = origin + '/u/alice?lang=en&social=friends';
    const trigger = '.profile-social-heading .profile-player-search-trigger';
    const input = '[role="dialog"] input';
    const results = '.profile-player-search-results';
    await page.goto(entry);
    await page.waitForSelector('.profile-social-users a[href^="/u/marisa"]');
    assert.equal(await page.$eval(trigger, button => button.getAttribute('aria-label')), 'Find players');
    assert.ok(await page.$eval(trigger, button =>
      button.getBoundingClientRect().left > button.parentElement.querySelector('h1').getBoundingClientRect().left));
    await page.click(trigger);
    await page.waitForSelector(input, {visible: true});
    assert.equal(await page.$eval(input, field => field === document.activeElement), true);
    if (width === 320) {
      assert.equal(await page.$eval(trigger + ' span', label => getComputedStyle(label).display), 'none');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.ok(await page.$eval('[role="dialog"]', dialog => dialog.offsetWidth <= innerWidth - 32));
    }
    async function search(term) {
      await page.locator(input).fill(term);
      await page.keyboard.press('Enter');
    }
    await search('Youmu');
    await page.waitForSelector(results + ' a[href="/u/youmu?lang=en"]');
    assert.equal(await page.$(results + ' a[href="/u/marisa?lang=en"]'), null, 'a matching friend nickname does not replace the server result');
    await search('@Youmu');
    assert.ok((await page.waitForSelector(results + ' a[href="/u/youmu?lang=en"]')));
    assert.ok(reads.includes('/api/v1/profiles/youmu?media=urls'));
    assert.equal(await page.$eval(results + ' a strong', name => name.textContent), 'Youmu Konpaku');
    await page.click(results + ' a');
    await page.waitForSelector('#profile-back');
    assert.equal(page.url(), origin + '/u/youmu?lang=en');
    await page.waitForSelector('button[aria-pressed="false"]', {visible: true});
    await page.click('button[aria-pressed="false"]');
    await page.waitForSelector('button[aria-pressed="true"]');
    assert.deepEqual(followWrites.at(-1), {username: 'youmu', follow: true});
    await page.click('#profile-back');
    await page.waitForSelector(results + ' a[href="/u/youmu?lang=en"]');
    assert.equal(await page.$eval(input, field => field.value), '@Youmu');
    await search('@missing');
    await page.waitForFunction(() => document.querySelector('.profile-player-search [role="status"]')?.textContent === 'No matching players.');
    await search('@unavailable');
    await page.waitForSelector('.profile-player-search [role="alert"]');
    const path = '/api/v1/profiles/unavailable?media=urls';
    const countFailedReads = () => reads.filter(read => read === path).length;
    const failedReads = countFailedReads();
    await Promise.all([page.waitForResponse(response => response.url() === origin + path), page.keyboard.press('Enter')]);
    assert.equal(countFailedReads(), failedReads + 1, 'resubmitting the same search retries a failed request');
    await page.keyboard.press('Escape');
    await page.waitForSelector(input, {hidden: true});
    assert.equal(page.url(), entry);
    await page.click('.profile-social-tabs a[href*="social=followers"]');
    await page.waitForSelector('.profile-social-tabs a[aria-current="page"][href*="social=followers"]');
    assert.equal(await page.$(trigger), null);
    const waitForCountry = (username, label, hasFlag) => page.waitForFunction((user, country, flag) => {
      const row = document.querySelector(`.profile-social-users a[href^="/u/${user}?"]`)?.closest('.profile-social-user');
      const metadata = row?.querySelector('.launcher-identity-meta > span:last-child');
      return metadata?.lastChild?.textContent === country && !!metadata.querySelector('.country-flag svg') === flag;
    }, {timeout: 5000}, username, label, hasFlag);
    const assertSocialCountry = async (username, label) => {
      await waitForCountry(username, label, true);
      assert.equal(reads.slice(firstRead).filter(path => path === '/api/v1/profiles/' + username + '?media=urls').length, 1,
        'location and avatar share one public profile request per page');
    };
    await assertSocialCountry('reimu', 'Japan');
    await waitForCountry('sanae', 'Unknown', false);
    await page.click('.profile-social-tabs a[href*="social=following"]');
    await assertSocialCountry('reisen', 'Singapore');
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS: server account search, follow a new player, profile return, and public locations in followers and following');
} finally {
  await browser?.close();
  await new Promise(done => server.close(done));
}
