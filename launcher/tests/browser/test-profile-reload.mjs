import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import puppeteer from 'puppeteer-core';
import {findChromiumExecutable} from '../../lib/chromium-executable.mjs';
import {authoredSourcesPlugin} from '../react-main/authored-sources.mjs';

const project = resolve(import.meta.dirname, '../..');
const {outputFiles} = await build({
  absWorkingDir: project, outfile: 'profile-fixture.js', bundle: true, write: false, jsx: 'automatic',
  plugins: [authoredSourcesPlugin(project)],
  stdin: {resolveDir: project, loader: 'tsx', contents: `
    import {BrowserRouter, useHref, useLocation} from 'react-router';
    import {createRoot} from 'react-dom/client';
    import {AppLink} from './app/components/launcher/AppLink';
    import {ProfileCover} from './app/components/launcher/ProfileCover';
    function Page() {
      const {pathname, search} = useLocation(), home = useHref('/');
      const tester = useHref('/u/tester'), retry = useHref('/u/tester?cover=retry');
      const guide = useHref('/guide.html');
      const cover = new URLSearchParams(search).get('cover');
      if (pathname === '/') return <main id="home">
        <AppLink id="replace" href={retry} replace rememberEntry>Open profile</AppLink>
        <AppLink id="push" href={tester} rememberEntry>Open profile</AppLink>
      </main>;
      if (pathname === '/u/tester') return <main id="profile">
        <ProfileCover src={cover ? '/covers/' + cover + '.png' : undefined}/>
        <AppLink id="back" href={home} replace returnToEntry>Back</AppLink>
        <AppLink id="guide" href={guide}>Guide</AppLink>
      </main>;
      if (pathname === '/guide.html') return <main id="help"><AppLink id="guide-home" href={home}>Home</AppLink></main>;
      return <main id="not-found">404</main>;
    }
    const inSubdirectory = location.pathname === '/launcher' || location.pathname.startsWith('/launcher/');
    const basename = inSubdirectory ? '/launcher' : '/';
    createRoot(document.querySelector('#root')).render(<BrowserRouter basename={basename}><Page/></BrowserRouter>);
  `},
});
const files = new Map(outputFiles.map(file => [file.path.endsWith('.css') ? '/profile-fixture.css' : '/profile-fixture.js', file.contents]));
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aPrsAAAAASUVORK5CYII=', 'base64');
const coverReads = new Map();
const server = createServer((request, response) => {
  const {pathname} = new URL(request.url, 'http://profile-fixture.invalid');
  if (files.has(pathname)) {
    response.setHeader('Content-Type', pathname.endsWith('.css') ? 'text/css' : 'text/javascript');
    return response.end(files.get(pathname));
  }
  if (pathname.startsWith('/covers/') || pathname === '/assets/launcher-background.webp') {
    const read = (coverReads.get(pathname) ?? 0) + 1;
    coverReads.set(pathname, read);
    response.setHeader('Cache-Control', 'no-store');
    if ((pathname === '/covers/retry.png' && read === 1) || pathname === '/covers/missing.png') {
      response.writeHead(503);
      return response.end();
    }
    response.setHeader('Content-Type', 'image/png');
    return response.end(image);
  }
  const notFound = pathname === '/u' || pathname === '/launcher/u';
  response.writeHead(notFound ? 404 : 200, {'Content-Type': 'text/html; charset=utf-8'});
  response.end(`<!doctype html>${notFound ? '' : '<meta name="viewport" content="width=device-width, initial-scale=1">'}
    <link rel="stylesheet" href="/profile-fixture.css"><div id="root"></div><script src="/profile-fixture.js"></script>`);
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await puppeteer.launch({headless: true, executablePath: await findChromiumExecutable()});
  for (const [mount, hasNavigationApi] of [['', true], ['', false], ['/launcher', true], ['/launcher', false]]) {
    const home = (mount || '/') + '?lang=ja';
    coverReads.clear();
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewport({width: 390, height: 800, isMobile: true, hasTouch: true});
    if (!hasNavigationApi) await page.evaluateOnNewDocument(() => Object.defineProperty(window, 'navigation', {value: undefined}));

    const previous = await page.goto(origin + mount + '/u');
    assert.equal(previous.status(), 404);
    await page.goto(origin + home);
    await page.waitForSelector('#replace');
    await page.click('#replace');
    await page.waitForSelector('#profile');
    if (hasNavigationApi) {
      await page.waitForFunction(() => {
        const image = document.querySelector('.profile-cover img');
        return image?.currentSrc.endsWith('/covers/retry.png') && image.naturalWidth > 0;
      });
      assert.equal(coverReads.get('/covers/retry.png'), 2);
    }
    await page.reload();
    await page.waitForSelector('#back');
    assert.equal(await page.$eval('#back', link => link.pathname + link.search), home);
    await page.click('#back');
    await page.waitForSelector('#home');
    assert.equal(page.url(), origin + home);
    assert.equal(await page.evaluate(() => history.state.usr.launcherPageHistory.page), 'launcher');
    assert.ok(await page.evaluate(() => window.visualViewport.scale === 1 && document.documentElement.scrollWidth <= innerWidth));

    if (hasNavigationApi) {
      await page.click('#push');
      await page.waitForSelector('#back');
      await page.reload();
      await page.waitForSelector('#back');
      await page.click('#back');
      await page.waitForSelector('#home');
      await page.goForward();
      await page.waitForSelector('#profile');
      assert.equal(page.url(), origin + mount + '/u/tester', 'a verified entry still uses browser history');
      await page.goBack();
      await page.waitForSelector('#home');
      assert.ok(await page.evaluate(() => window.visualViewport.scale === 1 && document.documentElement.scrollWidth <= innerWidth));
      await Promise.all([
        page.waitForResponse(response => response.url().endsWith('/covers/missing.png') &&
          coverReads.get('/covers/missing.png') === 2),
        page.goto(origin + mount + '/u/tester?cover=missing'),
      ]);
      await page.waitForSelector('.profile-cover[data-default]');
      assert.equal(coverReads.get('/covers/missing.png'), 2, 'a cover that still fails keeps the default');
      await page.evaluate(() => {window.profileDocument = true;});
      await page.click('#guide');
      await page.waitForSelector('#help');
      assert.equal(await page.evaluate(() => window.profileDocument), undefined, 'standalone help has its own document');
      await page.click('#guide-home');
      await page.waitForSelector('#home');
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS: profile reload returns to the launcher, and failed covers retry once');
} finally {
  await browser?.close();
  await new Promise(done => server.close(done));
}
