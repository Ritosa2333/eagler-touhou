/** Build-time original HTML addresses and preview delivery. */
import {test} from 'vitest';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, readFile, rm, stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {hasUiReviewEntry, REACT_DOCUMENTS, uiReviewEnabled} from '../../lib/frontend-static-manifest.mjs';
import {initialDocumentUrl} from '../../app/navigation/addresses.ts';
import {resolveReleaseFeatures} from '../../app/release-features.ts';
import {finalizeOriginalEntrypoints, preloadInitialSurface} from '../../scripts/ui-rewrite/static-entrypoints.ts';

const flatFiles = [
  'en.html', 'ja.html', 'lobby.html', 'profile.html', 'login.html', 'faq.html', 'about.html',
  'guide.html', 'multiplayer.html', 'terms.html', 'privacy.html', 'ratings.html',
];
const html = '<script>window.__reactRouterContext = {}; window.__reactRouterRouteModules = {};</script>';

for (const mount of ['/', '/nested/']) test(`SPA fallback preloads its required route module at ${mount}`, async () => {
  const root = await mkdtemp(resolve(process.env.EAGLER_TEST_OUTPUT_DIR || '.cache', 'initial-preload-'));
  try {
    await mkdir(resolve(root, '.vite'));
    await writeFile(resolve(root, '.vite/manifest.json'), JSON.stringify({route: {
      src: 'app/routes/surface.tsx?__react-router-build-client-route', file: 'assets/surface-hash.js',
    }}));
    await writeFile(resolve(root, 'index.html'), '<html><head></head><body>' + html + '</body></html>');
    await preloadInitialSurface(root, mount);
    await preloadInitialSurface(root, mount);
    const result = await readFile(resolve(root, 'index.html'), 'utf8');
    assert.equal(result.match(/rel="modulepreload"/g)?.length, 1);
    assert.ok(result.includes(`href="${mount}assets/surface-hash.js"`));
    assert.ok(result.indexOf('modulepreload') < result.indexOf('</head>'));
    assert.ok(result.includes(html), 'hydration data stays intact');
  } finally {await rm(root, {recursive: true, force: true});}
});

async function prerender(root, path, body = html + path) {
  const directory = resolve(root, path);
  await mkdir(directory, {recursive: true});
  await writeFile(resolve(directory, 'index.html'), body);
}

for (const preview of [false, true]) {
  test(`published documents keep hydration bytes at a nested mount with previews ${preview ? 'on' : 'off'}`, async () => {
    const root = await mkdtemp(resolve('.cache/static-entries-'));
    try {
      const mount = resolve(root, 'nested');
      const guidePages = REACT_DOCUMENTS.filter(document => document.path.startsWith('/docs/multiplayer'));
      const documents = [...flatFiles, ...(preview ? ['ui-review.html'] : []), 'uptime', 'u/account-profile-template', ...guidePages.map(page => page.path.slice(1))];
      for (const path of documents) await prerender(mount, path);
      await writeFile(resolve(root, 'index.html'), 'unchanged fallback');
      await finalizeOriginalEntrypoints(root, '/nested/', preview);
      for (const file of flatFiles) assert.equal(await readFile(resolve(root, file), 'utf8'), html + file);
      assert.equal(await readFile(resolve(root, 'uptime/index.html'), 'utf8'), html + 'uptime');
      assert.equal(await readFile(resolve(root, 'profile-entry.html'), 'utf8'), html + 'u/account-profile-template');
      for (const page of guidePages) assert.equal(await readFile(resolve(root, page.file), 'utf8'), html + page.path.slice(1));
      assert.equal(await readFile(resolve(root, 'index.html'), 'utf8'), 'unchanged fallback');
      await assert.rejects(stat(resolve(mount, 'uptime/index.html')), {code: 'ENOENT'});
      if (preview) assert.equal(await readFile(resolve(root, 'ui-review.html'), 'utf8'), html + 'ui-review.html');
      else await assert.rejects(stat(resolve(root, 'ui-review.html')), {code: 'ENOENT'});
    } finally {
      await rm(root, {recursive: true, force: true});
    }
  });
}

for (const mount of ['/', '/nested/']) test(`guide files reopen their prerendered route at ${mount}`, () => {
  const base = 'https://launcher.invalid' + mount;
  const suffix = '?lang=ja&x=a%20b&x=+%2f#section-1';
  for (const route of ['docs/multiplayer', 'docs/multiplayer/coop', 'docs/multiplayer/th07']) {
    assert.equal(initialDocumentUrl(base + route + '/index.html' + suffix, mount).href, base + route + '/' + suffix);
  }
  for (const file of ['index.html', 'uptime/index.html', 'u/index.html', 'multiplayer.html', 'multiplayer.html/index.html', 'docs/multiplayer/unknown/index.html']) {
    const href = base + file + suffix;
    assert.equal(initialDocumentUrl(href, mount).href, href);
  }
});

test('room music defaults on independently of previews and can be disabled', () => {
  const prod = {NODE_ENV: 'production', DEV: false};
  assert.equal(uiReviewEnabled(prod), false);
  assert.equal(uiReviewEnabled({...prod, VITE_PREVIEW_FEATURES: 'true'}), true);
  assert.equal(uiReviewEnabled({NODE_ENV: 'development', VITE_PREVIEW_FEATURES: 'false'}), false);
  assert.equal(hasUiReviewEntry({other: {src: 'app/routes/ui-review.tsx'}}), false);
  assert.equal(hasUiReviewEntry({review: {src: 'app/routes/ui-review.tsx?route', isEntry: true}}), true);
  const features = resolveReleaseFeatures(prod);
  assert.equal(features.accountsEnabled, true);
  assert.equal(features.listenTogetherEnabled, true);
  assert.equal(resolveReleaseFeatures({...prod, VITE_PREVIEW_FEATURES: 'true', VITE_LISTEN_TOGETHER_ENABLED: 'false'}).listenTogetherEnabled, false);
  assert.equal(features.isPreviewOnlyPage('/ui-review.html'), true);
  assert.equal(features.isPreviewOnlyPage('/u/player'), false);
});

test('unexpected directory content is preserved and rejected instead of removed', async () => {
  const root = await mkdtemp(resolve('.cache/static-entries-'));
  try {
    await prerender(root, 'en.html', html);
    await writeFile(resolve(root, 'en.html/keep.txt'), 'keep');
    await assert.rejects(finalizeOriginalEntrypoints(root), /Unexpected prerender/);
    assert.equal(await readFile(resolve(root, 'en.html/keep.txt'), 'utf8'), 'keep');
    assert.equal(await readFile(resolve(root, 'en.html/index.html'), 'utf8'), html);
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});

test('unhydratable output fails before moving generated files', async () => {
  const root = await mkdtemp(resolve('.cache/static-entries-'));
  try {
    await prerender(root, 'en.html', 'not a hydrated page');
    await assert.rejects(finalizeOriginalEntrypoints(root), /Missing hydration/);
    assert.equal(await readFile(resolve(root, 'en.html/index.html'), 'utf8'), 'not a hydrated page');
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});
