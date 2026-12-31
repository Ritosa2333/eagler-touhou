import {test, beforeAll as before, afterAll as after, afterEach, vi} from 'vitest';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {authoredSourcesPlugin} from './authored-sources.mjs';
import {installMountedDom} from './mounted-dom-environment.mjs';

const project = fileURLToPath(new URL('../../', import.meta.url));
let env, React, createRoot, api, work, root;
before(async () => {
  env = installMountedDom();
  vi.stubGlobal('AbortController', env.window.AbortController);
  React = await import('react'); ({createRoot} = await import('react-dom/client'));
  work = await mkdtemp(resolve(process.env.EAGLER_TEST_OUTPUT_DIR || project, '.cache/book-library-'));
  const outfile = resolve(work, 'views.mjs');
  await build({absWorkingDir: project, stdin: {resolveDir: project, loader: 'tsx', contents: `
    export {MemoryRouter} from 'react-router';
    export {Tooltip} from '@base-ui/react/tooltip';
    export {BookLibrary} from './app/components/launcher/BookLibrary.tsx';
    export {LibraryAnnouncements} from './app/components/launcher/LibraryAnnouncements.tsx';
    export {BookDirectoryGames} from './app/components/launcher/BookDirectoryGames.tsx';
    export {BookThemeToggle} from './app/components/launcher/BookThemeToggle.tsx';
    export * from './app/components/launcher/book-preferences.ts';
    export {LocaleProvider} from './app/i18n.tsx';
    export {createLibraryProducts} from './app/components/launcher/products.ts';
    export {microReorderFrames} from './app/ui/micro-motion.ts';
  `}, outfile, bundle: true, packages: 'external', platform: 'node', format: 'esm', jsx: 'automatic', logLevel: 'silent', plugins: [authoredSourcesPlugin(project)]});
  api = await import(pathToFileURL(outfile).href);
});
afterEach(async () => {
  if (root) await React.act(async () => root.unmount()); root = null;
  env.document.body.replaceChildren(); env.window.localStorage.clear();
  assert.deepEqual(env.errors.splice(0), []);
});
after(async () => {vi.unstubAllGlobals(); env.close(); await rm(work, {recursive: true, force: true});});
const node = selector => {const value = env.document.querySelector(selector); assert.ok(value, selector); return value;};
const click = selector => React.act(async () => {
  const target=node(selector);
  if(target.getAttribute('aria-haspopup')==='menu'){target.focus();target.dispatchEvent(new env.window.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));}
  else target.click();
  await new Promise(resolve=>setTimeout(resolve,0));
});
async function openWorkMenu(id) {
  await React.act(async () => {
    const link = node('#bookGameGrid [data-book-product="' + id + '"]');
    link.dispatchEvent(new env.window.MouseEvent('contextmenu', {button: 2, bubbles: true, cancelable: true}));
  });
}
async function toggleFavorite(id) {
  await openWorkMenu(id);
  await click('[data-book-favorite="' + id + '"]');
}
const ids = () => [...env.document.querySelectorAll('.book-grid [data-book-product]')].map(node => node.dataset.bookProduct);
test('reordering keeps a short directional nudge even for a large layout change', () => {
  const [start, end] = api.microReorderFrames(120, -160);
  const [x, y] = start.translate.split(' ').map(value => Number.parseFloat(value));
  assert.ok(Math.abs(Math.hypot(x, y) - 3) < 1e-8);
  assert.ok(x > 0 && y < 0);
  assert.equal(start.opacity, .9);
  assert.deepEqual(end, {translate:'0px 0px', opacity:1});
  assert.deepEqual(api.microReorderFrames(1, 2)[0], {translate:'1px 2px'});
});
test('multiplayer sidebar keeps multi-selection while favorites persist and sort first', async () => {
  const products=api.createLibraryProducts(['th06mp','th07mp','th08mp'],p=>p,id=>'?game='+id);
  function Fixture(){const[filters,setFilters]=React.useState([]);return React.createElement(api.BookDirectoryGames,{products,productFilters:filters,viewingProduct:'',onProductFiltersChange:setFilters,onSelect(){assert.fail('Filtering does not open game options');}});}
  const container=env.document.createElement('div');env.document.body.append(container);root=createRoot(container);
  const render=()=>React.act(async()=>root.render(React.createElement(api.LocaleProvider,{locale:'en'},React.createElement(Fixture))));
  const checked=()=>[...env.document.querySelectorAll('.lobby-game-sidebar [data-book-rail-product][aria-pressed="true"]')].map(n=>n.dataset.bookRailProduct).sort();
  await render();
  const sidebar = id => `[data-lobby-rail-product="${id}"]`;
  const toggleRow = id => React.act(async () => {
    node(sidebar(id) + ' .book-rail-game').dispatchEvent(new env.window.MouseEvent('click', {ctrlKey: true, bubbles: true}));
  });
  const rowFavorite = async id => {
    await React.act(async () => {
      node(sidebar(id) + ' .book-rail-game').dispatchEvent(new env.window.MouseEvent('contextmenu', {button: 2, bubbles: true, cancelable: true}));
    });
    await click('[data-book-sidebar-favorite="' + id + '"]');
  };
  assert.equal(node(sidebar('th06mp')).querySelectorAll('button').length, 1);
  await toggleRow('th06mp');
  await toggleRow('th07mp');
  await toggleRow('th06mp');
  assert.deepEqual(checked(),['th07mp']);
  await toggleRow('th06mp');
  assert.deepEqual(checked(),['th06mp','th07mp']);
  await click('[data-book-category="original"]');
  assert.equal(node('[data-book-category="original"]').getAttribute('aria-expanded'),'false');
  assert.deepEqual(checked(),['th06mp','th07mp'],'collapsing a group does not change game filters');
  await click('[data-book-category="original"]');
  assert.equal(node('[data-book-category="original"]').getAttribute('aria-expanded'),'true');
  await click(`${sidebar('th06mp')} .book-rail-game`);
  assert.deepEqual(checked(),['th06mp']);
  await rowFavorite('th08mp');
  assert.equal(node('[data-lobby-rail-product]').dataset.lobbyRailProduct,'th08mp');
  assert.deepEqual(checked(),['th06mp'],'a favorite does not change the active filter');
  await rowFavorite('th08mp');
  assert.equal(node('[data-lobby-rail-product]').dataset.lobbyRailProduct,'th06mp');
  await click('[data-book-category="all"]');
  assert.deepEqual(checked(),[]);
  await rowFavorite('th08mp');
  await React.act(async()=>root.unmount());root=createRoot(container);await render();
  assert.equal(node('[data-lobby-rail-product]').dataset.lobbyRailProduct,'th08mp');
});
test('the multiplayer sidebar reserves Fan games and lists published fan entries in their own group', async () => {
  const makeProducts = ids => api.createLibraryProducts(ids, path => path, id => '?game=' + id);
  const [mainline] = makeProducts(['th06mp']);
  const fanGames = makeProducts(['thsss', 'hsob']).map(product => ({...product, id: product.id + 'mp', multiplayer: true}));
  const container = env.document.createElement('div');
  env.document.body.append(container);
  root = createRoot(container);
  const render = products => React.act(async () => root.render(React.createElement(api.LocaleProvider, {locale:'zh-CN'},
    React.createElement(api.BookDirectoryGames, {products, onSelect() {}}))));
  const category = '[data-book-category="doujin"]';
  const members = group => [...env.document.querySelectorAll(`[data-book-category-group="${group}"] [data-lobby-rail-product]`)]
    .map(row => row.dataset.lobbyRailProduct);

  await render([mainline, {...fanGames[0], hidden:true}]);
  assert.equal(node(category).textContent, '同人0');
  assert.equal(node(category).disabled, true);

  await render([fanGames[0], mainline, fanGames[1]]);
  assert.equal(node(category).textContent, '同人2');
  assert.equal(node(category).getAttribute('aria-expanded'), 'true', 'published fan games start expanded');
  await click(category);
  assert.equal(node(category).getAttribute('aria-expanded'), 'false');
  await click(category);
  assert.equal(node(category).getAttribute('aria-expanded'), 'true');
  assert.deepEqual(members('doujin'), ['hsobmp', 'thsssmp']);
  assert.deepEqual(members('original'), ['th06mp']);
  await click('[data-lobby-rail-product="thsssmp"] .book-rail-game');
  assert.equal(node('[data-book-rail-product="thsssmp"]').getAttribute('aria-pressed'), 'true');
});
async function mount(products, locale = 'en', props = {}) {
  const activated = [], container = env.document.createElement('div'); env.document.body.append(container); root = createRoot(container);
  await React.act(async () => root.render(React.createElement(api.MemoryRouter, null, React.createElement(api.LocaleProvider, {locale},
    React.createElement(api.BookLibrary, {products, onSelect() {}, onActivate(id) {activated.push(id);}, ...props})))));
  return activated;
}

function mountAnnouncements() {
  const container = env.document.createElement('div');
  env.document.body.append(container);
  root = createRoot(container);
  return (entries, key, persistRead = true) => React.act(async () => root.render(
    React.createElement(api.LocaleProvider, {locale: 'en'},
      React.createElement(api.Tooltip.Provider, null, React.createElement(api.LibraryAnnouncements, {entries, key, persistRead}))),
  ));
}

const announcementTrigger = '.library-announcements-trigger';
const announcementDot = '.library-announcements-unread';

test('announcement icon marks the three latest localized announcements as read', async () => {
  const render = mountAnnouncements();
  const entries = [
    {id: 'old', date: '2026-11-17', 'zh-CN': {title: '旧公告'}},
    {id: 'first', date: '2026-11-20', 'zh-CN': {title: '新公告', summary: '中文正文'}, en: {title: 'New release'}},
    {id: 'third', date: '2026-11-19', 'zh-CN': {title: '次新公告'}},
    {id: 'second', date: '2026-11-20', 'zh-CN': {title: '同日公告', summary: '回退正文'}},
  ];
  await render(entries, 'first-visit');
  assert.equal(node(announcementTrigger).getAttribute('aria-haspopup'), 'dialog');
  assert.equal(node(announcementTrigger).getAttribute('aria-label'), 'New announcements');
  node(announcementDot);
  assert.equal(env.document.querySelector('.library-announcements-dialog'), null);
  await click(announcementTrigger);
  assert.equal(env.document.querySelector(announcementDot), null);
  const dialog = node('.library-announcements-dialog');
  assert.equal(env.document.getElementById(dialog.getAttribute('aria-labelledby')).textContent, 'Announcements');
  const items = [...dialog.querySelectorAll('.library-announcement')];
  assert.deepEqual(items.map(item => item.querySelector('time').dateTime), ['2026-11-20', '2026-11-20', '2026-11-19']);
  assert.deepEqual(items.map(item => item.querySelector('header h3 + time').dateTime), ['2026-11-20', '2026-11-20', '2026-11-19']);
  assert.deepEqual(items.map(item => item.querySelector('h3').textContent), ['New release', '同日公告', '次新公告']);
  assert.deepEqual(items.map(item => item.querySelector('h3').lang), ['en', 'zh-CN', 'zh-CN']);
  assert.equal(items[0].querySelector('p'), null);
  assert.equal(items[1].querySelector('header + p').textContent, '回退正文');
  await click('.library-announcements-dialog button');
  assert.equal(env.document.querySelector('.library-announcements-dialog'), null);
  await React.act(async () => new Promise(resolve => env.window.requestAnimationFrame(resolve)));
  assert.equal(env.document.activeElement, node(announcementTrigger));
  await render(entries, 'next-visit');
  assert.equal(env.document.querySelector(announcementDot), null);
  await render([...entries, {id: 'new', date: '2026-11-21', 'zh-CN': {title: '最新公告'}}], 'next-visit');
  node(announcementDot);
});

test('the announcement icon stays with no entries, and handbook demos do not write preferences', async () => {
  const render = mountAnnouncements();
  await render([], 'empty');
  node(announcementTrigger);
  assert.equal(env.document.querySelector(announcementDot), null);
  await click(announcementTrigger);
  node('.library-announcements-dialog');
  assert.equal(env.document.querySelector('.library-announcement'), null);
  await render([{id: 'demo', date: '2026-11-20', 'zh-CN': {title: '示例'}}], 'demo', false);
  node(announcementDot);
  await click(announcementTrigger);
  assert.equal(env.document.querySelector(announcementDot), null);
  assert.equal(api.readBookPreference('announcementReadIds', 'unset', Array.isArray), 'unset');
});

test('multiplayer sidebar groups games and adds to the deep-link selection', async () => {
  const products=api.createLibraryProducts(['th01mp','th02mp','th03mp','th04mp','th05mp','th06mp','th075mp','th09mp','th10mp','th15mp','th19mp'],p=>p,id=>'?game='+id);
  function Fixture(){const[filters,setFilters]=React.useState([]),[viewing,setViewing]=React.useState('th09mp');return React.createElement(api.BookDirectoryGames,{products,productFilters:filters,viewingProduct:viewing,onProductFiltersChange:ids=>{setFilters(ids);setViewing('');},onSelect(){assert.fail('The work list does not navigate');}});}
  const container=env.document.createElement('div');env.document.body.append(container);root=createRoot(container);
  await React.act(async()=>root.render(React.createElement(api.LocaleProvider,{locale:'en'},React.createElement(Fixture))));
  const expectedGroups=[['versus',['th03mp','th09mp','th19mp']],['fighting',['th075mp']],['original',['th06mp','th10mp','th15mp']],['pc98',['th01mp','th02mp','th04mp','th05mp']]];
  const selected = () => [...env.document.querySelectorAll('[data-book-rail-product][aria-pressed=true]')].map(n => n.dataset.bookRailProduct);
  const groups = [...env.document.querySelectorAll('[data-book-category-group]')].map(group => [
    group.dataset.bookCategoryGroup, [...group.querySelectorAll('[data-book-rail-product]')].map(row => row.dataset.bookRailProduct),
  ]).filter(([,ids]) => ids.length);
  assert.deepEqual(groups,expectedGroups);
  assert.equal(node('[data-book-rail-product="th10mp"] .book-category-game-title').textContent,'東方風神録');
  assert.equal(node('[data-book-rail-product="th10mp"] .book-category-game-subtitle').textContent,'Mountain of Faith');
  assert.deepEqual(selected(),['th09mp']);
  await React.act(async () => {
    node('[data-book-rail-product="th06mp"]').dispatchEvent(new env.window.MouseEvent('click', {metaKey:true, bubbles:true}));
  });
  assert.deepEqual(selected(),['th09mp','th06mp']);
  await click('[data-book-rail-product="th15mp"]');
  await click('[data-book-rail-product="th15mp"]');
  assert.deepEqual(selected(),['th15mp']);
  await click('[data-book-category="all"]');
  assert.deepEqual(selected(),[]);
});
test('only supplied published products become cards; hidden/MP/demo titles never appear; doujin stays empty', async () => {
  const products = api.createLibraryProducts(['th06', 'th07', 'th075', 'th06mp', 'th20'], p => p, id => '?game=' + id);
  products.find(p => p.id === 'th20').hidden = true;
  const activated = await mount(products);
  assert.deepEqual(ids(), ['th06', 'th07', 'th075']);
  await click('[data-book-product="th06"]'); assert.deepEqual(activated, ['th06']);
  await click('[data-book-category="doujin"]'); assert.deepEqual(ids(), []);
  assert.ok(node('.book-empty').textContent.includes('No matching games'));
  assert.equal(env.document.querySelector('[data-book-product="dj01"]'), null);
  await click('[data-book-category="spin-off"]'); assert.deepEqual(ids(), ['th075']);
});
test('the library groups single-player works by series', async () => {
  const products = api.createLibraryProducts(['th06', 'th075', 'th09', 'hsob'], p => p, id => '?game=' + id);
  await mount(products);
  assert.deepEqual([...env.document.querySelectorAll('[data-book-category]')].map(n => n.dataset.bookCategory), ['all','favorites','windows','spin-off','pc98','doujin']);
  await click('[data-book-category="doujin"]');
  assert.deepEqual(ids(), ['hsob']);
  assert.match(node('[data-book-product="hsob"] .book-art img').src, /^data:image\/webp;base64,/);
  const sidebar = node('#bookCategory-doujin [data-book-sidebar-product="hsob"]');
  assert.equal(sidebar.querySelector('.book-work-number').textContent, 'thHSOB');
  assert.equal(sidebar.querySelector('img').src, node('[data-book-product="hsob"] .book-art img').src);
  await click('[data-book-category="windows"]');
  assert.deepEqual(ids(), ['th06', 'th09']);
  await click('[data-book-category="spin-off"]');
  assert.deepEqual(ids(), ['th075']);
});
test('TH05 is discoverable through the PC98 category in the current library', async () => {
  const products = api.createLibraryProducts(['th05', 'th06'], p => p, id => '?game=' + id);
  await mount(products);
  assert.deepEqual(ids(), ['th05', 'th06']);
  await click('[data-book-category="pc98"]');
  assert.deepEqual(ids(), ['th05']);
  await click('[data-book-category="windows"]');
  assert.deepEqual(ids(), ['th06']);
});
test('different genres can share a series and each game appears once in all games', async () => {
  const products = api.createLibraryProducts(['th03', 'th05', 'th06', 'th075', 'th09', 'th19'], p => p, id => '?game=' + id);
  await mount(products);
  assert.deepEqual(ids(), ['th03', 'th05', 'th06', 'th075', 'th09', 'th19']);
  for (const [category, expected] of [
    ['pc98', ['th03', 'th05']],
    ['spin-off', ['th075']], ['windows', ['th06', 'th09', 'th19']],
  ]) {
    await click(`[data-book-category="${category}"]`);
    assert.deepEqual(ids(), expected);
    const control = `[data-book-category-disclosure="${category}"]`;
    assert.equal(node(control).getAttribute('aria-expanded'), 'true');
    assert.deepEqual([...node(`#bookCategory-${category}`).querySelectorAll('[data-book-sidebar-product]')]
      .map(link => link.dataset.bookSidebarProduct), expected);
    assert.equal(node(`[data-book-category="${category}"] .book-category-count`).textContent, String(expected.length));
  }
});
test('sidebar disclosures list playable single-player entries without changing the category filter', async () => {
  const products = api.createLibraryProducts(['th13', 'th06mp', 'th01', 'th06', 'th07'], p => p, id => '?game=' + id);
  products.find(product => product.id === 'th07').hidden = true;
  const activated = await mount(products);
  const disclosure = id => `[data-book-category-disclosure="${id}"]`;
  const members = id => [...node(`#bookCategory-${id}`).querySelectorAll('[data-book-sidebar-product]')]
    .map(link => link.dataset.bookSidebarProduct);
  assert.equal(env.document.querySelector('[data-book-category-group="all"] .book-category-disclosure, #bookCategory-all'), null);
  assert.equal(env.document.querySelector(disclosure('favorites')), null);
  const windows = () => node('#bookCategory-windows');
  assert.equal(node(disclosure('windows')).getAttribute('aria-controls'), windows().id);
  assert.ok(windows().classList.contains('ui-disclosure-panel'));
  assert.equal(node(disclosure('windows')).getAttribute('aria-expanded'), 'true');
  assert.equal(windows().hasAttribute('inert'), false);
  assert.ok(node(`${disclosure('windows')} svg[data-expanded="true"]`));
  assert.deepEqual(members('windows'), ['th06', 'th13']);
  assert.deepEqual(ids(), ['th01', 'th06', 'th13']);
  assert.equal(env.document.querySelector('[data-book-sidebar-favorite]'), null);
  assert.equal(env.document.querySelector('#bookGameGrid :is(.book-work-number, button)'), null);
  await toggleFavorite('th13');
  assert.equal(node('[data-book-category="favorites"] small').textContent, '1');
  await toggleFavorite('th13');
  assert.equal(node('[data-book-category="favorites"] small').textContent, '0');
  await click(disclosure('pc98'));
  assert.deepEqual(members('pc98'), ['th01']);
  assert.equal(node('#bookCategory-pc98 .book-work-number').textContent, 'th01');
  assert.deepEqual(ids(), ['th01', 'th06', 'th13']);
  await click(disclosure('pc98'));
  await click('[data-book-category="pc98"]');
  assert.deepEqual(ids(), ['th01']);
  assert.equal(node(disclosure('pc98')).getAttribute('aria-expanded'), 'true');
  assert.equal(node('#bookCategory-pc98').hasAttribute('inert'), false);
  await click(disclosure('pc98'));
  assert.deepEqual(ids(), ['th01'], 'closing the list preserves the PC98 filter');
  assert.equal(node(disclosure('pc98')).getAttribute('aria-expanded'), 'false');
  await click('[data-book-category="pc98"]');
  assert.equal(node(disclosure('pc98')).getAttribute('aria-expanded'), 'true', 'clicking an active category reopens its list');
  assert.deepEqual(members('windows'), ['th06', 'th13']);
  await click('#bookCategory-windows [data-book-sidebar-product="th13"]');
  assert.deepEqual(activated, ['th13']);
  await click(disclosure('windows'));
  assert.equal(windows().getAttribute('aria-hidden'), 'true');
  assert.equal(windows().hasAttribute('inert'), true);
  assert.deepEqual(members('windows'), ['th06', 'th13'], 'entries stay mounted for the closing animation');
  assert.deepEqual(ids(), ['th01']);
  await click('[data-book-category="all"]');
  assert.deepEqual(ids(), ['th01', 'th06', 'th13']);
  assert.equal(node('[data-book-category="all"]').getAttribute('aria-pressed'), 'true');
  await React.act(async () => root.unmount());
  await mount(products);
  assert.equal(node(disclosure('windows')).getAttribute('aria-expanded'), 'false');
  assert.equal(node(disclosure('pc98')).getAttribute('aria-expanded'), 'false', 'automatic opening does not replace the saved arrow preference');
});
test('favorites and view persist through remount, retain empty state, and recent list records actual launches only', async () => {
  const products = api.createLibraryProducts(['th06', 'th07'], p => p, id => '?game=' + id);
  await mount(products, 'zh-CN');
  assert.equal(env.document.querySelector('.book-recent-link'), null);
  await toggleFavorite('th07'); await click('[data-book-category="favorites"]');
  assert.deepEqual(ids(), ['th07']);
  await click('[data-book-view="list"]'); assert.ok(node('.book-view-list'));
  await React.act(async () => {api.recordBookLaunch('th07'); api.recordBookLaunch('th06'); api.recordBookLaunch('th07');});
  assert.deepEqual([...env.document.querySelectorAll('.book-recent-link')].map(n => n.dataset.bookProduct), ['th07', 'th06']);
  await React.act(async () => root.unmount()); root = null;
  env.document.body.replaceChildren(); await mount(products);
  assert.ok(node('.book-view-list')); await click('[data-book-category="favorites"]'); assert.deepEqual(ids(), ['th07']);
  await toggleFavorite('th07'); assert.deepEqual(ids(), []);
});
test('focusing a card does not activate it, and quick start waits for runtime history', async () => {
  const products = api.createLibraryProducts(['th06', 'th07'], p => p, id => '?game=' + id);
  const starts = [];
  const activated = await mount(products, 'en', {onQuickStart: id => starts.push(id)});
  const link = node('.book-grid [data-book-product="th07"]');
  assert.equal(link.getAttribute('href'), '?game=th07');
  await React.act(async () => link.focus());
  assert.equal(node('[data-book-sidebar-product="th07"]').getAttribute('aria-current'), null);
  assert.equal(env.document.activeElement, link);
  assert.equal(env.document.querySelector('#bookGameGrid button'), null);
  await openWorkMenu('th07');
  await click('.book-work-actions [role="menuitem"]');
  assert.deepEqual(starts, ['th07']);
  assert.deepEqual(activated, []);
  assert.equal(env.document.querySelector('.book-recent-link'), null);
  await click('[data-book-view="list"]');
  assert.equal(node('#bookGameGrid .book-rail-game .book-category-game-title').textContent,
    node('[data-book-sidebar-product="th06"] .book-category-game-title').textContent);
  await openWorkMenu('th06');
  await click('[data-book-quick-start="th06"]');
  assert.deepEqual(starts, ['th07', 'th06']);
  await click('.book-grid [data-book-product="th06"]');
  assert.deepEqual(activated, ['th06']);
});
test('list view follows the sidebar series order and skips empty groups in detail navigation', async () => {
  const products = api.createLibraryProducts(['th03','th06','th075','th07'], p => p, id => '?game=' + id);
  let order;
  await mount(products, 'en', {onListChange: list => {order = list.map(product => product.id);}});
  await click('[data-book-view="list"]');
  assert.deepEqual(ids(), ['th06','th07','th075','th03']);
  assert.deepEqual(order, ids());
  await click('[data-book-category="windows"]');
  assert.equal(env.document.querySelectorAll('.book-list-column').length, 1);
  assert.deepEqual(order, ['th06','th07']);
});

test('the compact category menu and single view button keep the filtered order for detail navigation', async () => {
  const products = api.createLibraryProducts(['th03', 'th06', 'th075', 'th07'], p => p, id => '?game=' + id);
  let order;
  await mount(products, 'en', {compact: true, onListChange: list => {order = list.map(product => product.id);}});
  assert.deepEqual(order, ids());
  await click('.book-category-menu');
  await click('.book-categories [data-book-category="windows"]');
  assert.deepEqual(ids(), ['th06', 'th07']);
  assert.deepEqual(order, ids());
  await click('[data-book-view="list"]');
  node('.book-view-list [data-book-view="covers"]');
  await click('[data-book-view="covers"]');
  node('.book-view-covers [data-book-view="list"]');
  assert.deepEqual(ids(), order);
});
test('unavailable history IDs are ignored, search is case insensitive, numeric sorting handles decimal titles', async () => {
  env.window.localStorage.setItem('eagler.book.recent', JSON.stringify(['dj01', 'th105', 'th07']));
  const products = api.createLibraryProducts(['th06', 'th07', 'th075', 'th10'], p => p, id => '?game=' + id);
  await mount(products);
  assert.deepEqual([...env.document.querySelectorAll('.book-recent-link')].map(n => n.dataset.bookProduct), ['th07']);
  assert.deepEqual(api.filterBookProducts(products, 'all', [], 'CHERRY', 'number').map(p => p.id), ['th07']);
  assert.deepEqual(api.filterBookProducts(products, 'all', [], '', 'reverse').map(p => p.id), ['th10', 'th075', 'th07', 'th06']);
  env.window.localStorage.setItem('eagler.book.favorites', '{"bad":true}');
  assert.deepEqual(api.readBookPreference('favorites', [], api.stringArray), []);
});

test('default single-player list starts at TH01 and keeps favorite priority', async () => {
  const ascending = ['th01', 'th02', 'th03', 'th04', 'th05', 'th06', 'th07'];
  const products = api.createLibraryProducts([...ascending].reverse(), p => p, id => '?game=' + id);
  await mount(products);
  assert.deepEqual(ids(), ascending);
  const order = (favorites, sort = 'number') => api.filterBookProducts(products, 'all', favorites, '', sort).map(p => p.id);
  assert.deepEqual(order(['th07', 'th01']), ['th01', 'th07', 'th02', 'th03', 'th04', 'th05', 'th06']);
  assert.deepEqual(order([], 'reverse'), [...ascending].reverse());
});

test('registered single-player and multiplayer cards use the generated disc covers', async () => {
  const coverDir = resolve(project, 'app/components/launcher/book-covers');
  const {files: sources, profile} = JSON.parse(await readFile(resolve(coverDir, 'sources.json'), 'utf8'));
  const games = sources.map(entry => entry.game);
  const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
  await mount(api.createLibraryProducts(games, p => p, id => '?game=' + id));
  for (const game of games) {
    const source = sources.find(entry => entry.game === game);
    const image = node(`[data-book-product="${game}"] .book-art img`);
    assert.match(image.src, /^data:image\/webp;base64,/);
    assert.equal(sha256(Buffer.from(image.src.split(',')[1], 'base64')), source.generated_sha256);
    assert.equal(sha256(await readFile(resolve(project, source.source_file))), source.source_sha256);
    assert.ok(source.width <= profile.maxWidth && source.height <= profile.maxHeight);
    assert.ok(source.bytes <= 256 * 1024);
  }
  await React.act(async () => root.render(React.createElement(api.LocaleProvider, {locale: 'en'},
    React.createElement(api.BookDirectoryGames, {products: api.createLibraryProducts(['th128mp'], p => p, id => '?game=' + id),
      productFilters: [], viewingProduct: '', onProductFiltersChange() {}, onSelect() {}}))));
  assert.equal(sha256(Buffer.from(node('[data-book-rail-product="th128mp"] img').src.split(',')[1], 'base64')),
    sources.find(entry => entry.game === 'th128').generated_sha256);
});

test('number sorting places numeric works including decimals before lettered fan works', () => {
  const [base] = api.createLibraryProducts(['th06'], p => p, id => '?game=' + id);
  const products = [
    {...base, id:'thalpha', number:'alpha', title:'A'},
    {...base, id:'th10', number:'10', title:'B'},
    {...base, id:'th075', number:'7.5', title:'C'},
    {...base, id:'th06', number:'6', title:'D'},
    {...base, id:'thbeta', number:'beta', title:'E'},
  ];
  assert.deepEqual(api.filterBookProducts(products, 'all', [], '', 'number').map(p=>p.id), ['th06','th075','th10','thalpha','thbeta']);
  assert.deepEqual(api.filterBookProducts(products, 'all', [], '', 'reverse').map(p=>p.id), ['th10','th075','th06','thalpha','thbeta']);
  assert.deepEqual(api.filterBookProducts(products, 'doujin', [], '', 'number').map(p=>p.id), ['thalpha','thbeta']);
  assert.deepEqual(api.filterBookProducts(products, 'all', [], '', 'name').map(p=>p.id), ['thalpha','th10','th075','th06','thbeta']);
});

test('appearance defaults to dark, persists light, and restores it on remount', async () => {
  const container = env.document.createElement('div'); env.document.body.append(container);
  const render = () => React.createElement(api.LocaleProvider, {locale:'en'}, React.createElement(api.BookThemeToggle));
  root = createRoot(container);
  await React.act(async () => root.render(render()));
  assert.equal(env.document.documentElement.dataset.bookTheme, 'dark');
  await click('.book-theme-toggle');
  await click('.custom-theme-switch [data-theme-value="light"]');
  assert.equal(env.document.documentElement.dataset.bookTheme, 'light');
  await React.act(async () => root.unmount()); root = createRoot(container);
  await React.act(async () => root.render(render()));
  assert.equal(env.document.documentElement.dataset.bookTheme, 'light');
  await click('.book-theme-toggle');
  await click('.custom-theme-switch [data-theme-value="dark"]');
  assert.equal(env.document.documentElement.dataset.bookTheme, 'dark');
});

test('search filters the rendered collection and clear restores input focus', async () => {
  const products = api.createLibraryProducts(['th06', 'th07', 'th10'], p => p, id => '?game=' + id);
  await mount(products);
  const input = node('[aria-label="Search games"]');
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(env.window.HTMLInputElement.prototype, 'value').set.call(input, 'scarlet');
    input.dispatchEvent(new env.window.Event('input', {bubbles:true}));
  });
  assert.deepEqual(ids(), ['th06']);
  await click('[aria-label="Clear search"]');
  assert.deepEqual(ids(), ['th06','th07','th10']);
  assert.equal(env.document.activeElement,input);
});

test('the selected category cannot be cleared and empty favorites recover through the shared action', async () => {
  const products = api.createLibraryProducts(['th06','th07'], p => p, id => '?game=' + id);
  await mount(products);
  await click('[data-book-category="favorites"]');
  assert.deepEqual(ids(),[]);
  assert.ok(node('.book-empty').textContent.includes('No favorites yet'));
  await click('[data-book-category="favorites"]');
  assert.deepEqual(ids(),[],'a selected category keeps its selection when pressed again');
  await click('.book-empty button');
  assert.deepEqual(ids(),['th06','th07']);
});

test('sort is keyboard reachable and selection reorders the rendered cards', async () => {
  const products = api.createLibraryProducts(['th06','th07','th10'], p => p, id => '?game=' + id);
  await mount(products);
  const trigger = node('[aria-label="Sort games"]');
  await React.act(async () => trigger.dispatchEvent(new env.window.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true})));
  const option = [...env.document.querySelectorAll('[role="option"]')].find(element=>element.textContent==='Number (descending)');
  assert.ok(option,'the menu exposes actual option semantics');
  await React.act(async () => option.click());
  assert.deepEqual(ids(),['th10','th07','th06']);
  assert.ok(trigger.textContent.includes('Number (descending)'));
});
