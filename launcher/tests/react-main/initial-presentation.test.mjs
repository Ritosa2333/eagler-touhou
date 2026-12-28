import {readUiHistoryText} from '../support/ui-history.mjs';
/** Pinned-main published HTML before JS/hydration; no browser/rendering claim. */
import {test, beforeAll as before, afterAll as after, afterEach} from 'vitest';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {runInNewContext} from 'node:vm';
import {build} from 'esbuild';
import {authoredSourcesPlugin} from './authored-sources.mjs';
import {installMountedDom} from './mounted-dom-environment.mjs';
import {JSDOM} from 'jsdom';

const project = fileURLToPath(new URL('../../', import.meta.url));
const pinnedMain = 'edee9633e5e3ee79cd2e1aa334f84f6caf755090';
const pinned = path => readUiHistoryText('edee9633e5e3ee79cd2e1aa334f84f6caf755090', path);
let work, env, api, React, renderToStaticMarkup, createRoot, MemoryRouter, root;
let originalLobby, expectedCards;
const el = (type, props, ...children) => React.createElement(type, props, ...children);
const parse = html => new env.window.DOMParser().parseFromString(html, 'text/html');
const normal = text => text.replace(/\s+/g, ' ').trim();
function bookContract(document) {
  return [...document.querySelectorAll('.book-grid .book-game-link')].map(card => ({
    id: card.dataset.bookProduct, href: card.getAttribute('href'),
    title: normal(card.querySelector('strong').textContent),
    subtitle: card.querySelector('.book-identity>span:last-child').textContent,
    number: card.querySelector('.book-work-number').textContent,
  }));
}
function expectedBookContract() {
  return [...expectedCards.querySelectorAll('.game:not([hidden]):not([data-product])')].map(card => ({
    id: card.dataset.game, href: card.getAttribute('href'),
    title: normal(card.querySelector('h2').textContent), subtitle:card.querySelector('small').textContent,
    number: 'th' + card.querySelector('.no-label').textContent,
  })).sort((a,b) => Number(a.number.slice(2)) - Number(b.number.slice(2)));
}
function assertUniqueIds(document) {
  const ids = [...document.querySelectorAll('[id]')].map(node => node.id);
  assert.equal(new Set(ids).size, ids.length, 'Static document must not include duplicate owners');
}
before(async () => {
  env = installMountedDom();
  React = await import('react'); ({renderToStaticMarkup} = await import('react-dom/server'));
  ({createRoot} = await import('react-dom/client')); ({MemoryRouter} = await import('react-router'));
  work = await mkdtemp(resolve(project, '.cache/initial-presentation-'));
  const outfile = resolve(work, 'actual.mjs');
  await build({absWorkingDir: project, stdin: {resolveDir: project, loader: 'ts', contents: `
    export {BrowserLauncher} from './app/BrowserLauncher.tsx';
    export * from './app/components/startup/InitialLauncher.tsx';
    export * from './src/contracts/product-catalog.mts';
    export {translate} from './app/i18n.tsx';
  `}, outfile, bundle: true, platform: 'node', format: 'esm', jsx: 'automatic', packages: 'external', loader: {'.css': 'empty'}, logLevel: 'silent', plugins: [authoredSourcesPlugin(project)]});
  api = await import(pathToFileURL(outfile).href);
  originalLobby = parse(pinned('public/lobby.html'));
  // Execute the pinned compiler's pure card generator, not a copied template
  // or a warm legacy UI build. The original HTML marker has no authored cards.
  const compiler = pinned('lib/launcher-optimization.mjs');
  const start = compiler.indexOf('function escapeHtml('), end = compiler.indexOf('\nfunction splitFeatureStyles(', start);
  assert.ok(start > 0 && end > start);
  const generate = runInNewContext(compiler.slice(start, end) + '\ngenerateProductCards');
  expectedCards = parse(generate(api));
});
afterEach(async () => {
  if (root) await React.act(async () => root.unmount()); root = null;
  env.document.body.replaceChildren(); assert.deepEqual(env.errors.splice(0), []);
});
after(async () => {env?.close(); if (work) await rm(work, {recursive: true, force: true});});
function initialDocument(path, basename) {
  const document = parse(renderToStaticMarkup(el(MemoryRouter, {basename, initialEntries: [path]}, el(api.BrowserLauncher))));
  assert.equal([...document.links].some(link => link.pathname.endsWith('/migrate.html')), false, path);
  return document;
}
for (const [path, locale, basename = '/'] of [
  ['/', 'zh-CN'], ['/index.html', 'zh-CN'], ['/en.html', 'en'], ['/ja.html', 'ja'],
  ['/nested/', 'zh-CN', '/nested/'], ['/nested/en.html', 'en', '/nested/'], ['/nested/ja.html', 'ja', '/nested/'],
  ['/?game=th20&test=1', 'zh-CN'],
]) {
  test(`actual BrowserLauncher server render publishes only supported default book cards: ${path}`, () => {
    const document = initialDocument(path, basename);
    assert.deepEqual(bookContract(document), expectedBookContract());
    for (const [game, metadata] of Object.entries(api.PRODUCT_GAMES)) {
      if (metadata.testOnly) assert.equal(document.querySelector(`.book-game-link[data-game="${game}"]`), null, `${game} is test-only`);
    }
    for (const game of ['th08', 'th10', 'th15', 'th11']) assert.ok(document.querySelector(`.book-game-link[data-game=${game}]`));
    assert.equal(document.querySelector('[data-book-category=doujin] small').textContent, '0');
    assert.equal(document.querySelectorAll('.book-recent-link').length, 0);
    assert.equal(document.querySelector('#uiLanguageSelect').value, locale);
    assert.equal(document.querySelector('.site-footer'), null);
    const lobby = document.querySelector('.book-lobby-link').getAttribute('href');
    assert.equal(new URL(lobby, `https://site.test${path}`).href, `https://site.test${basename}lobby.html?lang=${locale}`);
    assert.equal(document.querySelector('iframe'), null);
    assert.equal(document.querySelector('dialog[open]'), null);
    assertUniqueIds(document);
  });
}
for (const [path, basename = '/'] of [
  ['/lobby.html'], ['/lobby'], ['/nested/lobby.html?game=th09mp', '/nested/'],
]) test(`original empty lobby boot presentation: ${path}`, () => {
  const document = initialDocument(path, basename);
  assert.equal(document.querySelector('.lobby-main').hasAttribute('inert'), true);
  assert.equal(document.querySelectorAll('#lobbyGameRail [data-lobby-product]').length, 0);
  assert.equal(document.querySelector('#lobbyGameRail .book-lobby-all').getAttribute('aria-pressed'), 'true');
  assert.equal(document.querySelector('#lobbyGameRail .book-lobby-all').disabled, true);
  assert.equal(document.querySelector('#filters'), null);
  assert.equal(document.querySelector('#roomList').children.length, 0);
  assert.equal(document.querySelector('#lobbyGuideOpen'), null);
  for (const id of ['createButton', 'codeButton', 'refreshRooms', 'lobbyNetworkCheck']) {
    const actual = document.getElementById(id), original = originalLobby.getElementById(id);
    assert.equal(actual.disabled, original.disabled, id); assert.equal(normal(actual.textContent), normal(original.textContent), id);
  }
  assert.equal(document.querySelector('#listHead'),null);
  assert.equal(document.querySelector('#listLoading').hidden, false);
  assert.equal(document.querySelector('#roomList').getAttribute('aria-busy'), 'true');
  assert.equal(document.querySelector('.site-footer'), null); assert.ok(document.querySelector('.book-brand'));
  assert.equal(document.querySelector('iframe'), null); assertUniqueIds(document);
});
test('initial presentation starts no rail observers/RAF and removes its document handlers on replacement', async () => {
  const activeClicks = new Set(), add = env.document.addEventListener, remove = env.document.removeEventListener;
  const previousObserver = globalThis.ResizeObserver, previousFrame = globalThis.requestAnimationFrame;
  let observers = 0, frames = 0;
  env.document.addEventListener = function (type, fn, options) {if (type === 'click') activeClicks.add(fn); return add.call(this, type, fn, options);};
  env.document.removeEventListener = function (type, fn, options) {if (type === 'click') activeClicks.delete(fn); return remove.call(this, type, fn, options);};
  globalThis.ResizeObserver = class {constructor() {observers++;} observe() {} disconnect() {}};
  globalThis.requestAnimationFrame = () => {frames++; return 1;};
  try {
    const container = env.document.createElement('div'); env.document.body.append(container); root = createRoot(container);
    await React.act(async () => root.render(el(MemoryRouter, null, el(api.InitialLauncher))));
    const initial = [...container.querySelectorAll('[id]')];
    assert.ok(initial.some(node => node.id === 'bookGameGrid')); assert.equal(observers, 0); assert.equal(frames, 0); assert.equal(activeClicks.size, 0);
    await React.act(async () => root.render(el('main', {id: 'real-session-boundary'})));
    assert.equal(activeClicks.size, 0); assert.ok(initial.every(node => !node.isConnected)); assertUniqueIds(env.document);
  } finally {
    env.document.addEventListener = add; env.document.removeEventListener = remove;
    globalThis.ResizeObserver = previousObserver; globalThis.requestAnimationFrame = previousFrame;
  }
});

for (const initialLobby of [false, true]) test(`document body seed preserves live class owners across library/lobby changes (${initialLobby})`, async () => {
  const document = env.document;
  root = createRoot(document.documentElement);
  const render = lobby => el(React.Fragment, null, el('head'), el(api.InitialDocumentBody, {lobby}, el('main', {'data-route': lobby ? 'lobby' : 'library'})));
  try {
    await React.act(async () => root.render(render(initialLobby)));
    assert.equal(document.body.classList.contains('lobby-page'), initialLobby);
    document.body.classList.add('less-motion', 'player-active', 'app-shell-activation-pending');
    const body = document.body;
    // The existing LauncherApplication effect is the live token owner. Only
    // its one token changes; the document component must never rewrite it.
    for (const lobby of [!initialLobby, initialLobby, !initialLobby]) {
      document.body.classList.toggle('lobby-page', lobby);
      await React.act(async () => root.render(render(lobby)));
      assert.equal(document.body, body);
      assert.deepEqual([...body.classList].sort(), ['less-motion', 'player-active', 'app-shell-activation-pending', ...(lobby ? ['lobby-page'] : [])].sort());
    }
  } finally {
    await React.act(async () => root.unmount()); root = null;
    document.documentElement.innerHTML = '<head></head><body></body>';
  }
});

test('actual root/nested builds publish shared initial cards and route-specific original lobby/noscript', {timeout: 240000}, async () => {
  for (const [name, mountPath] of [['root', '/'], ['nested', '/preview/']]) {
    const output = resolve(work, name);
    execFileSync(process.execPath, ['node_modules/@react-router/dev/bin.cjs', 'build'], {cwd: project,
      env: {...process.env, VITE_ACCOUNTS_ENABLED: 'true', EAGLER_REACT_BUILD_DIRECTORY: output, EAGLER_REACT_MOUNT_PATH: mountPath, EAGLER_REACT_APP_SHELL: 'disabled', EAGLER_REACT_APP_SHELL_ORIGIN: ''},
      stdio: 'pipe', timeout: 120000});
    const home = new URL(mountPath, 'https://site.test');
    for (const [file, path, locale = 'zh-CN'] of [
      ['index.html', ''], ['en.html', 'en.html', 'en'], ['ja.html', 'ja.html', 'ja'],
      ['profile.html', 'profile.html'], ['profile-entry.html', 'u/lobby'], ['profile-entry.html', 'u/alice/'],
      ['login.html', 'login.html'], ['lobby.html', 'lobby/?game=th09mp&x=a%20b&x=%2f%2F'],
    ]) {
      const address = new URL(path, home);
      const {window} = new JSDOM(await readFile(resolve(output, 'client', file), 'utf8'), {url: address.href});
      try {
        const {document} = window, lobby = file === 'lobby.html';
        assert.equal(document.querySelector('.site-footer'), null);
        assert.equal(document.documentElement.dataset.bookTheme, 'dark');
        assert.equal(document.documentElement.lang, locale);
        assert.equal(document.body.classList.contains('lobby-page'), lobby);
        assert.equal(document.documentElement.dataset.originalEntry, lobby ? 'lobby' : 'library');
        assert.equal(document.documentElement.getAttribute('data-lobby-boot'), lobby ? 'loading' : null);
        const message = api.translate(locale, lobby ? 'startup.noScriptLobby' : 'startup.noScriptLauncher');
        assert.ok(document.querySelector('noscript').textContent.includes(message.trim()), address.href);
        for (const pending of document.querySelectorAll('#eaglerPreload,#lobbyPreload,main[aria-busy=true]')) {
          assert.equal(window.getComputedStyle(pending).display, 'none', address.href);
        }
        function checkLink(selector, key, expected) {
          const label = api.translate(locale, key);
          const link = [...document.querySelectorAll(selector)].find(node => node.textContent.trim() === label);
          assert.ok(link, label);
          assert.equal(link.href, expected, label);
        }
        if (lobby) {
          assert.equal(document.querySelectorAll('.game').length, 0);
          checkLink('noscript a', 'startup.noScriptHome', home.href);
          checkLink('.lobby-preload-failure a', 'lobby.reload', address.href);
          checkLink('.lobby-preload-failure a', 'lobby.back', home.href);
        } else {
          const search = locale === 'zh-CN' ? '' : '?lang=' + locale;
          checkLink('noscript a', 'nav.faq', home.href + 'faq.html' + search);
          checkLink('noscript a', 'startup.noScriptAbout', home.href + 'about.html' + search);
          if (file === 'profile.html' || file === 'profile-entry.html') {
            assert.ok(document.querySelector('main.player-profile'));
            assert.equal(document.querySelector('.book-library'), null);
          } else if (file === 'login.html') assert.ok(document.querySelector('main.account-page'));
          else assert.deepEqual(bookContract(document), expectedBookContract());
        }
        assert.equal(document.querySelector('iframe'), null);
        assertUniqueIds(document);
      } finally {
        window.close();
      }
    }
  }
});
