import {authoredSourcesPlugin} from '../../lib/authored-source-resolution.mjs';
import {synchronizedMainAuthority} from './source-text.mjs';
/** Independent pinned-main component/service regression. SYNTHETIC DOM + MEMORY
 * ROUTER ONLY: not production-host wiring, browser top layer, CSS, relay or runtime QA. */
import {test, beforeAll as before, afterAll as after, afterEach, vi} from 'vitest';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mkdtemp, rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {dirname, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {installMountedDom, uiContractAttributes} from './mounted-dom-environment.mjs';
import {PRODUCT_GAMES} from '../../../common/contracts/product-catalog.mjs';

const spectatorProducts = Object.entries(PRODUCT_GAMES)
  .filter(([, product]) => product.multiplayer?.spectator).map(([game]) => game + 'mp');

const here = dirname(fileURLToPath(import.meta.url)), project = resolve(here, '../..');
const require = createRequire(resolve(project, 'package.json'));
const {build} = require('esbuild');
const pinnedMain = 'edee9633e5e3ee79cd2e1aa334f84f6caf755090';
const pinned = path => synchronizedMainAuthority(path, project, pinnedMain);
let env, work, owners, ownersAccounts, React, createRoot, createMemoryRouter, RouterProvider, originalHTML;
const mounts = new Set(), fixtures = new Set();
const assetUrl = path => path;
const t = (locale, key, params) => owners.translate(locale, key, params);
const n = (selector, scope = env.document) => {const node = scope.querySelector(selector); assert.ok(node, `Missing ${selector}`); return node;};
const all = (selector, scope = env.document) => [...scope.querySelectorAll(selector)];
const flush = () => React.act(async () => {await Promise.resolve(); await Promise.resolve();});

before(async () => {
  env = installMountedDom();
  React = await import('react');
  ({createRoot} = await import('react-dom/client'));
  ({createMemoryRouter, RouterProvider} = await import('react-router'));
  originalHTML = pinned('public/lobby.html');
  work = await mkdtemp(resolve(process.env.EAGLER_TEST_OUTPUT_DIR || here, 'directory-views-build-'));
  const buildOptions = {absWorkingDir: project, stdin: {resolveDir: project, loader: 'ts', contents: `
    export * from './app/components/directory/DirectoryRoomRows.tsx';
    export * from './app/components/directory/LobbyDirectoryView.tsx';
    export * from './app/components/directory/DirectoryRoomDialog.tsx';
    export * from './app/components/directory/directory-room-filter.ts';
    export * from './app/services/lobby-directory.ts';
    export * from './app/i18n.tsx';
    export * from './app/navigation/surface-navigation.tsx';
    export * from './app/components/launcher/BookRailGameIdentity.tsx';
    export * from './app/components/launcher/products.ts';
    export * from './src/contracts/product-catalog.mts';
    export * from './src/launcher/room-invite.mts';
    export {MemoryRouter} from 'react-router';
  `}, bundle: true, platform: 'node', format: 'esm', jsx: 'automatic', loader: {'.png': 'dataurl', '.webp': 'dataurl', '.jpg': 'dataurl', '.svg': 'dataurl'}, outfile: resolve(work, 'actual-bundle.mjs'), logLevel: 'silent',
    define: {'import.meta.env': JSON.stringify({VITE_ACCOUNTS_ENABLED:'false'})},
    plugins: [authoredSourcesPlugin(project), {name: 'installed-deps', setup(ctx) {
      ctx.onResolve({filter: /^[^./]/}, args => ({path: args.path, external: true}));
    }}]};
  await build(buildOptions);
  owners = await import(pathToFileURL(resolve(work, 'actual-bundle.mjs')));
  await build({...buildOptions, outfile: resolve(work, 'accounts-bundle.mjs'), define: {'import.meta.env': JSON.stringify({VITE_ACCOUNTS_ENABLED:'true'})}});
  ownersAccounts = await import(pathToFileURL(resolve(work, 'accounts-bundle.mjs')));
});
afterEach(async () => {
  for (const m of mounts) {await React.act(async () => m.root.unmount()); m.router?.dispose();}
  mounts.clear();
  for (const f of fixtures) f.service.dispose();
  fixtures.clear(); env.document.body.replaceChildren();
  assert.deepEqual(env.errors.splice(0), [], 'No unexpected React/DOM errors');
});
after(async () => {env?.close(); if (work) await rm(work, {recursive: true, force: true});});

function manifest({games = ['th06', 'th07', 'th08', 'th09', 'th10'], relay = true} = {}) {
  const hash = 'a'.repeat(64);
  const frozen = games.includes('th128');
  const program = (id,mp) => frozen ? `runtime/${id}/${mp?'multiplayer/':''}${hash}/${id}.html` : `runtime/${id}${mp?'-mp':''}.html`;
  return {schema: 'eagler-touhou/site-manifest/1', protocol: 'eagler-touhou/1', profile: 'synthetic-directory-views',
    shared: {resourceMode: 'hosted', testBuild: true, ...(frozen ? {runtimeManifest:'runtime-manifest.json'} : {}), vanillaFont: 'font.ttf', unicodeFont: 'font.otf', ...(relay ? {netplayRelay: 'wss://relay.invalid/netplay'} : {})},
    games: Object.fromEntries(games.map(id => [id, {runtime: program(id,false), ...('multiplayerRuntime' in owners.PRODUCT_GAMES[id] ? {multiplayerRuntime: program(id,true)} : {}),
      gameData: {path: owners.PRODUCT_GAMES[id].package.dataTarget.slice(1), bytes: 1, sha256: hash, version: `sha256-${hash}`, layout: `sha256-${hash}`}, music: {midi: {files: []}},
      ...(owners.PRODUCT_GAMES[id].importOnly ? {offlineCompatibility: {
        schema: 'eagler-touhou/offline-game-pack/1',
        runtimeCompatibility: {protocol: 'eagler-touhou/1', dataLayout: `sha256-${hash}`, versionSource: 'offline-pack'},
        requiredShared: owners.PRODUCT_GAMES[id].requiredShared,
        languages: {source: 'offline-pack', baseline: owners.PRODUCT_GAMES[id].localLanguageOptions?.map(option => option.id) ?? ['ja']},
      }} : {}),
      ...(owners.PRODUCT_GAMES[id].localLanguageOptions ? {languageOptions: owners.PRODUCT_GAMES[id].localLanguageOptions.map(({id,pack}) => ({id,pack})),languages:[]} : {}),
    }]))};
}
class Socket {
  readyState = 1; listeners = new Map(); sent = []; closes = [];
  addEventListener(type, listener) {const entries = this.listeners.get(type) || []; entries.push(listener); this.listeners.set(type, entries);}
  send(data) {this.sent.push(JSON.parse(data));}
  close(...args) {this.closes.push(args); this.readyState = 3;}
  emit(type, data) {if (type === 'close') this.readyState = 3; for (const fn of this.listeners.get(type) || []) fn(type === 'message' ? {data: JSON.stringify(data)} : data);}
}
function fixture({locale = 'en', selectedProduct = 'th06mp', host = {}, loadError = false, clientSideFiltering = false,
  hostManifest, launcherUrl = 'https://launcher.invalid/index.html?keep=1#retained'} = {}) {
  const sockets = [], timers = new Map(), events = [], sessionWrites = [], navigations = []; let timerId = 0, closeCalls = 0;
  const real = owners.createLobbyDirectory({selectedProduct, clientSideFiltering,
    loadSiteManifest: async () => {if (loadError) throw Error('synthetic manifest failure'); return hostManifest ?? manifest(host);},
    createSocket: url => {const socket = new Socket(); socket.url = url; sockets.push(socket); return socket;},
    memberId: () => 'fixture-member', identity: {lobbyClientId: product => {events.push(`identity:${product}`); return 'fixture-client';}},
    sessions: {save: (...args) => sessionWrites.push(['save', ...args]), clear: product => sessionWrites.push(['clear', product])},
    sessionStorage: {getItem: () => null, removeItem() {}}, translate: (key, params) => t(locale, key, params),
    launcherUrl: () => launcherUrl,
    navigateToRoom: url => {events.push('navigate'); navigations.push({url, dialogOpen: env.document.querySelector('#roomDialog')?.open}); f.onNavigate?.(url);},
    randomWord: () => 23, setTimeout: (fn, delay) => {timers.set(++timerId, {fn, delay}); return timerId;}, clearTimeout: id => timers.delete(id),
  });
  const service = {...real, formDidClose(...args) {closeCalls++; events.push('formDidClose'); real.formDidClose(...args);}};
  const f = {service, sockets, timers, events, sessionWrites, navigations, get closeCalls() {return closeCalls;},
    get socket() {assert.ok(sockets.length); return sockets.at(-1);},
    async start() {await React.act(async () => service.initialize()); return f;},
    async receive(rooms = [], patch = {}) {await React.act(async () => f.socket.emit('message', {type: 'directory', version: 1,
      product: service.getSnapshot().selectedProduct, rooms, total: rooms.length, ...patch}));},
    async live(rooms = [], patch = {}) {await f.start(); await f.receive(rooms, patch); return f;},
    async emit(type, data) {await React.act(async () => f.socket.emit(type, data));},
  };
  fixtures.add(f); return f;
}
function room(patch = {}) {return {product: 'th06mp', code: '1234', capacity: 3, players: 2, ready: 1, difficulty: 1, spectators: 0,
  phase: 'lobby', joinable: true, seats: [{initial: '霊', online: true, ready: true, controlMode: 'normal'}, {initial: 'M', online: false, ready: false, controlMode: 'touch'}, null],
  disableCheatMovement: false, challengeMode: false, ...patch};}
async function mount(Component, initial, {locale = 'en', strict = false, localeOwner = owners, router = false} = {}) {
  let props = initial; const container = env.document.createElement('div'); env.document.body.append(container); const root = createRoot(container);
  async function render() {let tree = React.createElement(localeOwner.LocaleProvider, {locale}, React.createElement(Component, props));
    if (router) tree = React.createElement(localeOwner.MemoryRouter, null, tree);
    if (strict) tree = React.createElement(React.StrictMode, null, tree); await React.act(async () => root.render(tree));}
  const m = {root, container, async update(patch) {props = {...props, ...patch}; await render();}, async setLocale(next) {locale = next; await render();},
    async unmount() {await React.act(async () => root.unmount()); mounts.delete(m);}};
  mounts.add(m); await render(); return m;
}
async function mountLobby(f, extra = {}, options = {}) {
  const opens = []; const m = await mount(owners.LobbyDirectoryView, {service: f.service, assetUrl,
    masthead: null, rankingsHref: '/ratings.html', products: [], onSelect: () => {}, onActivate: () => {}, onNetwork: () => {},
    onOpenForm: mode => opens.push(mode), ...extra}, options); return {m, opens};
}
async function mountDialog(f, mode = 'create', extra = {}, options = {}) {
  await React.act(async () => assert.equal(f.service.prepareForm(mode), true)); let requests = 0;
  const m = await mount(owners.DirectoryRoomDialog, {service: f.service, assetUrl, open: true, onCloseRequest: () => requests++, ...extra}, options);
  return {m, get requests() {return requests;}};
}
async function click(selector, scope) {await React.act(async () => {const target=n(selector,scope);if(target.getAttribute('aria-haspopup')==='menu'){target.focus();target.dispatchEvent(new env.window.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));}else target.click();await new Promise(resolve=>setTimeout(resolve,0));});}
async function change(selector, value) {const node = n(selector); await React.act(async () => {
  if (node.localName === 'input') Object.getOwnPropertyDescriptor(env.window.HTMLInputElement.prototype, 'value').set.call(node, value); else node.value = value;
  node.dispatchEvent(new env.window.Event(node.localName === 'input' ? 'input' : 'change', {bubbles: true}));
});}
async function submit() {const event = new env.window.Event('submit', {bubbles: true, cancelable: true}); await React.act(async () => n('#roomForm').dispatchEvent(event)); assert.equal(event.defaultPrevented, true);}
function normalize(element) {
  if (element.nodeType === 3) return element.textContent.replace(/\s+/g, ' ').trim() || null;
  if (element.nodeType !== 1) return null;
  if (element.classList.contains('ui-select')) return normalize(element.querySelector('select.custom-select-native'));
  const kitButton = element.localName === 'button' && element.dataset.slot === 'button';
  const attrs = uiContractAttributes(element).filter(a => !a.name.startsWith('data-i18n') && a.name !== 'open' && a.name !== 'data-ui-variant' && !(kitButton && ['data-slot','data-variant','data-size'].includes(a.name)) && !(element.localName === 'select' && ['tabindex','aria-hidden'].includes(a.name)) && !(element.localName === 'button' && a.name === 'type' && a.value === 'submit') && !(a.name === 'value' && element.localName === 'input'))
    .map(a => [a.name, a.name === 'class' ? a.value.split(/\s+/).filter(value=>kitButton ? value.startsWith('lobby-') : !['ui-button','ui-control','custom-select-native'].includes(value)).join(' ') : a.value]).filter(([name,value])=>name!=='class'||value).sort(([a], [b]) => a.localeCompare(b));
  const children = []; let text = '';
  const flushText = () => {const value = text.replace(/\s+/g, ' ').trim(); if (value) children.push(value); text = '';};
  for (const child of element.childNodes) {if (child.nodeType === 3) text += child.textContent; else if (child.nodeType === 1) {flushText(); children.push(normalize(child));}}
  flushText(); return [element.localName, attrs, children];
}
function baselineDoc(locale) {
  const doc = new env.window.DOMParser().parseFromString(originalHTML, 'text/html');
  for (const el of all('[data-i18n]', doc)) el.textContent = t(locale, el.dataset.i18n);
  for (const el of all('[data-i18n-aria-label]', doc)) el.setAttribute('aria-label', t(locale, el.dataset.i18nAriaLabel));
  return doc;
}
function expectedDialog(f, locale) {
  const doc = baselineDoc(locale), form = f.service.getSnapshot().form, create = form.mode === 'create', policy = owners.multiplayerConfigForProduct(form.product);
  const option = (value, text) => {const node = doc.createElement('option'); node.value = String(value); node.textContent = text; return node;};
  n('#gameSelect', doc).replaceChildren(...f.service.getSnapshot().products.map(product => {const game = owners.PRODUCT_GAMES[owners.gameIdForProduct(product)]; return option(product, game.title);}));
  n('#capacitySelect', doc).replaceChildren(...policy.playerCounts.map(count => option(count, t(locale, 'lobby.playersCount', {count}))));
  const rank = n('#difficultySelect', doc); rank.className = 'difficulty-label'; rank.dataset.difficulty = (policy.difficulties[form.difficulty] || '').toLowerCase();
  rank.replaceChildren(...policy.difficulties.map((name, index) => {const node = option(index, name); node.className = 'difficulty-label'; node.dataset.difficulty = name.toLowerCase(); return node;}));
  n('#dialogTitle', doc).textContent = t(locale, create ? 'lobby.createTitle' : 'lobby.byCode');
  n('#roomDialog', doc).dataset.mode = form.mode;
  n('#closeDialog', doc).setAttribute('aria-label', t(locale, 'lobby.cancel'));
  n('#closeDialog', doc).replaceChildren();
  n('#submitRoom', doc).textContent = t(locale, create ? 'lobby.create' : 'lobby.joinRoom');
  n('#createFields', doc).hidden = n('#policyFields', doc).hidden = !create; n('#codeField', doc).hidden = create;
  n('#roomCodeInput', doc).required = !create;
  n('#codeField span', doc).className = 'sr-only';
  if (create && form.visibility === 'private') n('#formNote', doc).textContent = t(locale, 'room.privateHint');
  else n('#formNote', doc).remove();
  for (const id of ['gameSelect', 'visibilitySelect']) {
    const field = n('#'+id, doc).closest('label');
    const group = doc.createElement('div'), heading = doc.createElement('div'), label = doc.createElement('label');
    group.className = field.className;
    if (id === 'gameSelect' && !create) {
      group.hidden = true;
      n('#gameSelect', doc).required = false;
    }
    heading.className = 'flex items-center gap-1';
    label.htmlFor = id+'-trigger';
    label.textContent = field.firstElementChild.textContent;
    field.firstElementChild.remove();
    heading.append(label);
    group.append(heading, ...field.childNodes);
    field.replaceWith(group);
  }
  for (const [id, key] of [['gameSelect','lobby.game'], ['capacitySelect','lobby.capacity'], ['difficultySelect','lobby.difficulty'], ['visibilitySelect','room.visibility'], ['cheatSelect','room.cheatMovement']]) n('#'+id, doc).setAttribute('aria-label', t(locale,key));
  return n('#roomDialog', doc);
}

for (const locale of ['zh-CN', 'en']) test(`Original cooperative list shows room identity, difficulty, seats and join action: ${locale}`, async () => {
  const f = await fixture({locale}).live([room({challengeMode:true,publicNames:true,spectators:3,seats:[{initial:'A',name:'Alice',loadout:1,online:true,ready:true},null]})]);
  const snapshot=f.service.getSnapshot();await mount(owners.DirectoryRoomRows,{snapshot,service:f.service,initialRows:true},{locale});
  assert.equal(n('.lobby-room-code').textContent,'#1234');
  assert.equal(n('.lobby-difficulty').textContent,'Normal');
  assert.equal(n('.lobby-room-rules').textContent,t(locale,'room.challengeMode'));
  assert.equal(n('.lobby-seat-name').textContent,'Alice');
  assert.equal(n('.lobby-seat').textContent,'');
  assert.equal(all('.lobby-seat .book-navigation-icon').length,1);
  assert.ok(n('.lobby-room-title h3').textContent.includes('#1234'));
  assert.equal(all('.lobby-seat').length,snapshot.visibleRooms[0].capacity);
  assert.equal(n('.lobby-party').getAttribute('aria-label'),t(locale,'lobby.count',{players:snapshot.visibleRooms[0].players,capacity:snapshot.visibleRooms[0].capacity}));
  assert.equal(env.document.querySelector('.lobby-player-count'),null);
  assert.equal(n('.lobby-room-state').textContent,t(locale,'lobby.recruiting'));
  assert.equal(n('.lobby-room-watchers').getAttribute('aria-label'),t(locale,'th09.spectatorCount',{count:3}));
  assert.equal(n('.lobby-room-watchers').textContent,t(locale,'th09.spectatorCount',{count:3}));
  assert.equal(env.document.querySelector('.coop-room-row'),null);
  assert.equal(env.document.querySelector('.room-elapsed'),null);
});

test('List rows retain keyed identity and creation-time motion across reorder', async () => {
  const f=await fixture().live([room()]), m=await mount(owners.DirectoryRoomRows,{snapshot:f.service.getSnapshot(),service:f.service,initialRows:true});
  const original=n('.lobby-room-row');
  await f.receive([room({code:'5678'}),room({difficulty:3})]);await m.update({snapshot:f.service.getSnapshot(),initialRows:false});
  assert.equal(all('.lobby-room-row')[1],original);
  assert.equal(original.classList.contains('lobby-room-initial'),true);
  assert.equal(all('.lobby-room-row')[0].classList.contains('lobby-room-initial'),false);
  assert.equal(n('.lobby-difficulty',original).textContent,'Lunatic');
  await f.receive([room({code:'5678'})]);await m.update({snapshot:f.service.getSnapshot()});assert.equal(original.isConnected,false);
});

test('Closed rooms briefly exit, cannot be entered, and recover if they return', async () => {
  const f = await fixture().live([room()]);
  await mountLobby(f);
  n('.lobby-room-row');
  await f.receive([]);
  const departing = n('.lobby-room-exiting');
  assert.equal(departing.getAttribute('aria-hidden'), 'true');
  assert.ok(departing.hasAttribute('inert'));
  assert.equal(n('#roomList').hidden, false);
  await f.receive([room()]);
  assert.equal(n('.lobby-room-row'), departing);
  assert.equal(departing.classList.contains('lobby-room-exiting'), false);
  assert.equal(departing.hasAttribute('inert'), false);
  await f.receive([]);
  await React.act(async () => {await new Promise(resolve => setTimeout(resolve, 270));});
  assert.equal(env.document.querySelector('.lobby-room-row'), null);
  assert.equal(n('#roomList').hidden, true);
});

test('Offline directory keeps Replay out of room tools and preserves its state', async () => {
  const f=fixture({loadError:true});
  await f.start();
  assert.equal(f.service.getSnapshot().connection,'offline');
  await mountLobby(f);
  const before=f.service.getSnapshot();
  assert.equal(env.document.querySelector('.lobby-actions #watchReplayButton'),null);
  assert.equal(f.service.getSnapshot(),before);
  assert.equal(f.navigations.length,0);
  assert.equal(n('#createButton').disabled,true);
});

test('Rows enforce live/recruiting/joinable/membership/leaving gates and use the latest service room', async () => {
  for (const patch of [{joinable: false}]) {
    const f = await fixture().live([room(patch)]); const m = await mount(owners.DirectoryRoomRows, {snapshot: f.service.getSnapshot(), service: f.service});
    assert.equal(n('.lobby-join').disabled, true); await click('.lobby-join'); assert.equal(f.navigations.length, 0); await m.unmount();
  }
  const f = await fixture().live([room()], {mine: {product: 'th07mp', code: '7777', recoveryToken: 'membership-token'}});
  const m = await mount(owners.DirectoryRoomRows, {snapshot: f.service.getSnapshot(), service: f.service});
  assert.equal(n('.lobby-join').title, t('en', 'lobby.conflict')); assert.equal(n('.lobby-join').disabled, true);
  await f.receive([room()]); await m.update({snapshot: f.service.getSnapshot()}); assert.equal(n('.lobby-join').disabled, false);
  await f.receive([room({joinable: false})]); // Deliberately do not update snapshot: service must reject stale enabled UI.
  await click('.lobby-join'); assert.equal(f.navigations.length, 0);
  await f.receive([room()]); await m.update({snapshot: {...f.service.getSnapshot(), connection: 'offline'}}); assert.equal(n('.lobby-join').disabled, true);
  await m.update({snapshot: {...f.service.getSnapshot(), leaving: true}}); assert.equal(n('.lobby-join').disabled, true);
  await m.update({snapshot: f.service.getSnapshot()}); await click('.lobby-join'); assert.equal(f.navigations.length, 1);
  assert.equal(f.closeCalls, 0); assert.deepEqual(f.sessionWrites, [['clear', 'th06mp']]);
});

for (const product of spectatorProducts) test(`Full waiting room enters the spectator role through the directory: ${product}`, async () => {
  const f=await fixture({selectedProduct:product,host:{games:[product.slice(0,-2)]}}).live([
    room({product,capacity:2,players:2,joinable:false,seats:[{initial:'A',online:true},{initial:'B',online:true}]})]);
  const m=await mount(owners.DirectoryRoomRows,{snapshot:f.service.getSnapshot(),service:f.service});
  const entry = '.lobby-join';
  assert.equal(n(entry).disabled,false);

  assert.equal(n('.lobby-join').textContent,t('en','multiplayer.spectate'));
  assert.ok(n('.lobby-join').getAttribute('aria-label').startsWith(t('en','multiplayer.joinSpectator')));
  await click(entry);assert.equal(f.navigations.length,1);
  const invite=owners.decodeRoomInvite(new URL(f.navigations[0].url).searchParams.get('j'));
  assert.equal(invite.g,product);assert.equal(invite.s,true);assert.equal(invite.a,'join');
  assert.equal(f.sessionWrites.some(write=>write[0]==='save'),false,'directory must not reserve a player seat');
  await m.unmount();
});

test('Running cooperative room admits an observer even when its engine must wait for the next run',async()=>{
  for(const spectatable of [false,true]){
    const f=await fixture().live([room({phase:'playing',joinable:false,spectatable})]);
    const m=await mount(owners.DirectoryRoomRows,{snapshot:f.service.getSnapshot(),service:f.service});
    assert.equal(n('.lobby-join').disabled,false);await click('.lobby-join');assert.equal(f.navigations.length,1);
    assert.equal(owners.decodeRoomInvite(new URL(f.navigations[0].url).searchParams.get('j')).s,true);
    await m.unmount();
  }
});

for (const product of ['th06mp','th09mp']) test(`${product} shows elapsed waiting time and becomes long-wait at fifteen minutes`, async () => {
  const f=await fixture({selectedProduct:product,host:{games:[product.slice(0,-2)]}}).live([room({product,capacity:2,seats:[{initial:'A',online:true},null],createdAt:Date.now()-14*60_000})]);
  assert.ok(f.service.getSnapshot().visibleRooms[0].createdAt);
  const m=await mount(owners.DirectoryRoomRows,{snapshot:f.service.getSnapshot(),service:f.service});
  assert.match(n('.lobby-room-duration').textContent,/Waiting 14:/);
  assert.equal(n('.lobby-room-state').textContent,t('en','lobby.recruiting'));
  await f.receive([room({product,capacity:2,seats:[{initial:'A',online:true},null],createdAt:Date.now()-15*60_000})]);
  await m.update({snapshot:f.service.getSnapshot()});
  assert.equal(n('.lobby-room-state').textContent,t('en','lobby.longWait'));
  assert.ok(n('.lobby-room-row').hasAttribute('data-long-wait'));
  assert.equal(n('.lobby-join').textContent,t('en','lobby.join'));
});

for (const locale of ['zh-CN', 'en']) test(`Lobby real loading/live/empty/list conditions and original static sections: ${locale}`, async () => {
  const f = fixture({locale}); const {opens} = await mountLobby(f, {}, {locale});
  assert.equal(n('#roomList').getAttribute('aria-busy'), 'true'); assert.equal(n('#listLoading').hidden, false);
  assert.equal(n('#refreshRooms').getAttribute('aria-busy'), 'true');
  assert.equal(n('#refreshRooms').dataset.loading, 'true');
  assert.equal(n('#listLoading .loading-activity').dataset.loadingContext, 'multiplayer');
  assert.ok(n('#listLoading [data-loading-scene] .loading-scene-portrait'));
  assert.equal(n('#roomList').hidden, true, 'An unloaded list cannot displace the loading indicator');
  assert.equal(n('#roomCount').hidden, true);
  assert.equal(env.document.querySelector('#listHead'),null); assert.equal(env.document.querySelector('#emptyState'), null);
  assert.equal(n('#createButton').disabled, true); assert.equal(n('#codeButton').disabled, true); assert.equal(n('#roomCount').textContent, '');
  await f.live(); assert.equal(n('#roomList').getAttribute('aria-busy'), 'false'); assert.equal(n('#listLoading').hidden, true);
  assert.equal(env.document.querySelector('#listLoading .loading-activity'), null);
  assert.equal(n('#refreshRooms').getAttribute('aria-busy'), 'false');
  assert.equal(n('#emptyTitle').textContent, t(locale, 'lobby.empty')); assert.equal(n('#emptyState').textContent.trim(), t(locale, 'lobby.empty'));
  assert.equal(n('#roomList').hidden,true,'An empty list cannot consume the empty-state layout space');
  assert.equal(n('#roomCount').textContent, t(locale, 'lobby.roomCount', {count: 0}));
  assert.equal(n('#roomCount').hidden, true, 'An empty directory needs no zero-room footer');
  assert.equal(n('#connectionWarning').hidden, true); assert.equal(n('#membership').hidden, true);
  assert.equal(n('.book-directory h1').textContent, t(locale, 'lobby.title'));
  assert.equal(env.document.querySelector('.lobby-support-links #lobbyGuideOpen'), null);
  assert.equal(n('.lobby-support-links #lobbyNetworkCheck').textContent.replace('›', '').trim(), t(locale, 'networkCheck.action'));
  assert.equal(env.document.querySelector('.lobby-support-links a[href*="ratings.html"]'), null);
  assert.equal(env.document.querySelector('.book-room-view-toggle'),null);
  assert.equal(env.document.querySelector('#emptyAction'), null);
  await click('#createButton'); await click('#codeButton'); assert.deepEqual(opens, ['create', 'join']);
  assert.equal(n('#refreshRooms').getAttribute('aria-label'), t(locale, 'lobby.refresh'));
  await f.receive([room()], {total: 45}); assert.equal(env.document.querySelector('#listHead'),null); assert.equal(env.document.querySelector('#emptyState'), null);
  assert.equal(n('#roomList').hidden,false,'Live rows use the scrolling list again');
  assert.equal(env.document.querySelector('#connectionNote'),null,'A truncated response adds no description or layout element');
  assert.equal(n('#roomCount').getAttribute('aria-live'), 'polite'); assert.equal(n('#roomCount').textContent, t(locale, 'lobby.roomCount', {count: 1}));
  assert.equal(n('#roomCount').hidden, false);
  const seatNames = () => [...env.document.querySelectorAll('.lobby-seat-name')].map(node => node.textContent);
  const beforeRefresh = seatNames();
  await click('#refreshRooms'); assert.equal(n('#roomList').getAttribute('aria-busy'), 'true'); assert.equal(env.document.querySelector('#listHead'),null);
  assert.deepEqual(seatNames(), beforeRefresh, 'A refresh keeps the same labels at occupied and vacant seats');
  assert.equal(n('#refreshRooms').dataset.loading, 'true');
  assert.equal(n('#roomCount').hidden, false, 'Refreshing existing rows preserves the header count');
  assert.equal(n('#roomCount').textContent, t(locale, 'lobby.roomCount', {count: 1}));
  assert.equal(n('.lobby-join').disabled,true,'Stale room data cannot be joined during refresh');
  const beforeRefreshJoin=f.navigations.length;await click('.lobby-join');assert.equal(f.navigations.length,beforeRefreshJoin);
  assert.equal(env.document.querySelector('#emptyState'), null); assert.deepEqual(f.socket.sent.at(-1), {type: 'refresh', product: 'th06mp'});
  await f.receive([room()]); assert.equal(env.document.querySelector('#connectionNote'),null);
});
test('empty rows from older relays disappear with consistent totals while spectator, reconnect and own recovery remain', async () => {
  const empty=room({code:'1111',players:0,seats:[null,null,null]}), live=room({code:'2222'});
  const replay=room({code:'3333',players:0,phase:'running',spectators:1,seats:[null,null,null],joinable:false,spectatable:true});
  const reconnect=room({code:'4444',seats:[{initial:'R',online:false},null,null]});
  const emptyRun=room({...empty,code:'5555',phase:'running',spectatable:true});
  const mine={product:'th06mp',code:'1111',recoveryToken:'retained-recovery'};
  const f=await fixture().live([empty,live,replay,reconnect,emptyRun],{total:5,mine,membershipRecovery:true});
  await mountLobby(f);
  assert.deepEqual(f.service.getSnapshot().rooms.map(r=>r.code),['2222','3333','4444']);
  assert.equal(f.service.getSnapshot().total,3);
  assert.equal(all('#roomList .lobby-room-row').length,3);
  assert.equal(env.document.querySelector('#connectionNote'),null);
  assert.equal(f.service.getSnapshot().mine.recoveryToken,'retained-recovery');
  assert.equal(n('#membership').hidden,false);
  await f.receive([empty],{total:1,mine,membershipRecovery:true});
  assert.equal(f.service.getSnapshot().total,0);
  assert.equal(all('#roomList .lobby-room-exiting').length,3);
  assert.ok(all('#roomList .lobby-room-exiting').every(row=>row.getAttribute('aria-hidden')==='true'&&row.hasAttribute('inert')));
  await React.act(async () => {await new Promise(resolve => setTimeout(resolve,270));});
  assert.equal(all('#roomList .lobby-room-row').length,0);
  assert.equal(n('#roomCount').textContent,t('en','lobby.roomCount',{count:0}));
  assert.equal(n('#membership').hidden,false,'private recovery survives public row removal');
  await f.receive([room({...empty,seats:[{initial:'A',online:true},null,null]})],{total:1});
  assert.equal(all('#roomList .lobby-room-row').length,1,'a reseated member restores the row');
});
for (const [kind, title, hint] of [['offline', 'lobby.offline', 'lobby.refreshHint'], ['missing', 'lobby.offline', 'lobby.noService'], ['unsupported', 'lobby.unsupported', 'lobby.unsupportedHint']]) {
  test(`Lobby real ${kind} warning suppresses empty state and retries through service`, async () => {
    const f = fixture({host: {relay: kind !== 'missing'}, loadError: kind === 'offline'}); await mountLobby(f); await f.start();
    if (kind === 'unsupported') await f.emit('close', {code: 1008});
    assert.equal(f.service.getSnapshot().connection, kind); assert.equal(n('#connectionWarning').hidden, false);
    assert.equal(n('#connectionWarningTitle').textContent, t('en', title));
    const detail = kind === 'offline' ? t('en', 'network.manifestUnavailable')
      : kind === 'unsupported' ? t('en', 'network.relayClosed', {code: 1008}) : '';
    assert.equal(n('#connectionWarningHint').textContent, [t('en', hint), detail].filter(Boolean).join(' | '));
    assert.equal(n('#connectionWarning').getAttribute('role'), 'alert'); assert.ok(n('.lobby-list-surface').contains(n('#connectionWarning'))); assert.equal(env.document.querySelector('#emptyState'), null);
    assert.equal(n('#createButton').disabled, true); assert.equal(n('#codeButton').disabled, true);
    const before = f.sockets.length; await click('#connectionRefresh'); await flush();
    if (kind === 'unsupported') assert.equal(f.sockets.length, before + 1);
  });
}
test('Desktop defaults to list, mixed cards separate available rooms and grouped cards share headings', async () => {
  const locked = room({code:'1111', joinable:false});
  const available = room({code:'2222'});
  const playing = room({code:'3333', phase:'playing'});
  const full = room({code:'4444', players:3, seats:[...room().seats.slice(0,2), {initial:'B', online:true}]});
  const f = await fixture().live([locked, available, playing, full]);
  await mountLobby(f);
  const order = () => [...n('#roomList').children].map(block =>
    block.querySelector(':scope > hr') ? '|' : n('.lobby-room-code', block).textContent);
  assert.equal(n('#roomList').dataset.view, 'list');
  assert.deepEqual(order(), ['#2222', '#1111', '#3333', '#4444']);
  assert.equal(all('.room-pass').length, 4);
  assert.equal(all('.room-pass .lobby-join').length, 4);
  assert.equal(all('.room-pass .lobby-party .lobby-join').length, 0);
  await click('button[data-view="mixed"]');
  assert.equal(n('#roomList').dataset.view, 'mixed');
  assert.deepEqual(order(), ['#2222', '|', '#1111', '#3333', '#4444']);
  const original = n('[data-key="th06mp-4444"]');
  const reopened = room({code:'4444'});
  await f.receive([locked, available, playing, reopened]);
  assert.deepEqual(order(), ['#2222', '#4444', '|', '#1111', '#3333']);
  assert.equal(n('[data-key="th06mp-4444"]'), original);
  await click('button[data-status="open"]');
  assert.deepEqual(order(), ['#2222', '#4444']);
  await click('button[data-status="spectate"]');
  assert.deepEqual(order(), ['#3333']);
  await click('button[data-status="all"]');
  await click('button[data-view="grouped"]');
  assert.equal(n('#roomList').dataset.view, 'grouped');
  assert.equal(all('#roomList > .directory-block').length, 1);
  assert.equal(all('#roomList > li > hr').length, 0);
  await click('button[data-view="mixed"]');
  assert.deepEqual(order(), ['#2222', '#4444', '|', '#1111', '#3333']);
  await f.receive([locked, {...available, joinable:false}, playing, full]);
  assert.deepEqual(order(), ['#1111', '#2222', '#3333', '#4444']);
});

test('favorite multiplayer rooms sort first, update immediately and retain order within each group', async () => {
  const rooms = [room({code:'1111'}), room({product:'th07mp',code:'2222'}), room({code:'3333'}), room({product:'th07mp',code:'4444'})];
  const f = await fixture({selectedProduct:''}).live(rooms);
  const saved = env.window.localStorage.getItem('eagler.book.multiplayer-favorites');
  const order = () => all('#roomList .lobby-room-row').map(el => el.dataset.key);
  const original = rooms.map(room => `${room.product}-${room.code}`);
  try {
    env.window.localStorage.setItem('eagler.book.multiplayer-favorites', JSON.stringify(['th07mp']));
    const {m} = await mountLobby(f);
    const favoriteFirst = ['th07mp-2222','th07mp-4444','th06mp-1111','th06mp-3333'];
    assert.deepEqual(order(), favoriteFirst);
    const retained = n('[data-key="th06mp-1111"]');
    await f.receive(rooms); assert.deepEqual(order(), favoriteFirst);
    await React.act(async () => {
      env.window.localStorage.setItem('eagler.book.multiplayer-favorites', '[]');
      env.window.dispatchEvent(new env.window.CustomEvent('eagler-book-preferences'));
    });
    assert.deepEqual(order(), original); assert.equal(n('[data-key="th06mp-1111"]'),retained);
    await React.act(async () => {
      env.window.localStorage.setItem('eagler.book.multiplayer-favorites', JSON.stringify(['th07mp']));
      env.window.dispatchEvent(new env.window.Event('storage'));
    });
    assert.deepEqual(order(), favoriteFirst);
    await m.update({productFilters:['th06mp']});
    assert.deepEqual(order(), ['th06mp-1111','th06mp-3333']);
    assert.deepEqual(f.service.getSnapshot().visibleRooms.map(room => `${room.product}-${room.code}`),original);
  } finally {
    if (saved === null) env.window.localStorage.removeItem('eagler.book.multiplayer-favorites');
    else env.window.localStorage.setItem('eagler.book.multiplayer-favorites',saved);
  }
});

test('all games preserves relay order across PC-98 and other games within each favorite priority', async () => {
  const games = ['th01','th06','th02','th07','th03','th04'];
  const rooms = games.map((game, index) => room({product:`${game}mp`, code:String(1111 + index),
    capacity:2, players:1, seats:[{initial:'A',online:true},null]}));
  const original = rooms.map(room => `${room.product}-${room.code}`);
  const f = await fixture({selectedProduct:'', host:{games}}).live(rooms);
  const key = 'eagler.book.multiplayer-favorites';
  const saved = env.window.localStorage.getItem(key);
  const order = () => all('#roomList .lobby-room-row').map(el => el.dataset.key);
  async function setFavorites(products) {
    await React.act(async () => {
      env.window.localStorage.setItem(key, JSON.stringify(products));
      env.window.dispatchEvent(new env.window.CustomEvent('eagler-book-preferences'));
    });
  }
  try {
    await setFavorites([]);
    await mountLobby(f);
    assert.deepEqual(order(), original);
    await setFavorites(['th07mp','th02mp']);
    assert.deepEqual(order(), [original[2],original[3],original[0],original[1],original[4],original[5]]);
    await f.receive([...rooms].reverse());
    assert.deepEqual(order(), [original[3],original[2],original[5],original[4],original[1],original[0]]);
  } finally {
    if (saved === null) env.window.localStorage.removeItem(key);
    else env.window.localStorage.setItem(key,saved);
  }
});

test('Lobby defaults to live ratings and shows no-rating games without a win-rate fallback', async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async input => {
    const url = new URL(String(input), 'https://launcher.invalid');
    const path = url.pathname;
    requests.push(path + url.search);
    const responses = {
      '/api/ready': {ready:true}, '/api/auth/get-session': null,
      '/api/v1/th09/ratings': {sequence:1,players:{rated:{rating:1438,interval:120,games:18,group:1}},
        cards:{rated:{rating:1438,characters:[[0,1410],[2,1380],[4,1290]]}}},
      '/api/v1/profiles/rated': {nickname:'Rated'},
      '/api/v1/profiles/unrated': {nickname:'Unrated'},
    };
    assert.ok(path in responses, path); if (path.startsWith('/api/v1/profiles/')) assert.equal(url.searchParams.get('media'), 'urls');
    return new Response(JSON.stringify(responses[path]), {headers:{'Content-Type':'application/json'}});
  };
  try {
    const f = await fixture({selectedProduct:'th09mp'}).live(['rated','unrated','private'].map((username,index) => room({
      product:'th09mp',code:String(4201+index),capacity:2,players:1,
      seats:[{initial:'R',online:true,profile:username==='private'?{username}:{username,th09:{games:26,wins:13}}},null],
    })));
    const props = {service:f.service,assetUrl,masthead:null,products:[],onSelect:()=>{},onActivate:()=>{},
      rankingsHref:'/review/ratings.html',onNetwork:null,onOpenForm:()=>{}};
    const m = await mount(ownersAccounts.LobbyDirectoryView,props,{locale:'zh-CN',localeOwner:ownersAccounts,router:true});
    await React.act(async () => {await new Promise(resolve=>setTimeout(resolve,0));});
    assert.deepEqual(requests.filter(path=>path.startsWith('/api/v1/th09/ratings')),
      ['/api/v1/th09/ratings?cards=private%2Crated%2Cunrated']);
    const rankings = n('.lobby-support-links a[href*="ratings.html"]');
    assert.equal(rankings.getAttribute('href'), '/review/ratings.html?lang=zh-CN');
    assert.equal(n('span',rankings).textContent, '排行榜');
    assert.equal(env.document.querySelector('.lobby-support-links .lobby-survey-link'), null);
    assert.equal(n('[data-key="th09mp-4203"]').querySelector('.book-room-duel-summary'),null);
    assert.deepEqual(all('.book-room-duel-summary[data-side="0"]').map(node=>node.textContent),['1438 26 局','— 26 局']);
    assert.equal(env.document.querySelector('.lobby-room-list .player-profile-card-scores'),null);
    await click('.lobby-public-player[data-registered] .lobby-seat');
    assert.equal(n('.player-profile-card-total strong').textContent,'1,438');
    assert.deepEqual(all('.player-profile-card-characters strong').map(node=>node.textContent),['1,410','1,380','1,290']);
    await click('.lobby-public-player[data-registered] .lobby-seat');
    await click('[data-key="th09mp-4202"] .lobby-public-player[data-registered] .lobby-seat-name');
    await React.act(async () => vi.waitFor(() => assert.equal(n('.player-profile-card-name h3').textContent,'Unrated')));
    assert.equal(env.document.querySelector('.player-profile-card-scores'),null);
    assert.ok(requests.every(path=>!path.endsWith('/th09-duels')));
    assert.equal(f.navigations.length, 0, 'opening player profiles never joins a room');
    await m.unmount();
    requests.length = 0;
    await mount(ownersAccounts.LobbyDirectoryView,{...props,interactive:false},{localeOwner:ownersAccounts});
    await flush();
    assert.deepEqual(requests,[],'inactive initial render does not request accounts or ratings');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Lobby failed live connection retains stale room warning, interrupted reconnect, and recovery', async () => {
  const f = await fixture().live([room()]); await mountLobby(f); await f.emit('error');
  assert.equal(n('#connectionWarningTitle').textContent, t('en', 'lobby.disconnected')); assert.equal(n('#connectionWarning').hidden, false);
  assert.equal(n('.lobby-join').disabled, true); assert.equal(env.document.querySelector('#emptyState'), null);
  await click('#connectionRefresh'); assert.equal(f.service.getSnapshot().connection, 'loading'); assert.equal(n('#connectionWarning').hidden, false);
  assert.equal(n('#listLoading').hidden, true); assert.equal(all('.lobby-room-row').length, 1);
  const retainedRow = n('.lobby-room-row');
  for (let attempt = 0; attempt < 3; attempt++) {
    await f.emit('error'); await click('#connectionRefresh');
    assert.equal(n('#listLoading').hidden, true);
    assert.equal(n('#connectionWarning').hidden, false);
    assert.equal(n('.lobby-room-row'), retainedRow, 'reconnect keeps the existing row without replaying its entrance');
  }
  await f.receive(); assert.equal(n('#connectionWarning').hidden, true);
  await React.act(async () => {await new Promise(resolve => setTimeout(resolve,550));});
  assert.ok(n('#emptyState'));
  await f.receive([room()]);
  await f.emit('close', {code: 1006});
  assert.equal(n('#connectionWarning').hidden, false);
  assert.equal(n('#listLoading').hidden, true);
  assert.equal(all('.lobby-room-row').length, 1);
});
for (const locale of ['zh-CN', 'en']) test(`Lobby membership/recovery uses exact state/copy and release service action: ${locale}`, async () => {
  const mine = {product: 'th06mp', code: '9876', recoveryToken: 'fixture-token'};
  const f = await fixture({locale}).live([], {mine}); await mountLobby(f, {}, {locale});
  assert.equal(n('#membership').hidden, false); assert.equal(n('#membershipTitle').textContent, t(locale, 'lobby.mine', {code: '9876'}));
  assert.equal(n('#membershipHint').textContent, t(locale, 'lobby.releaseUnsupported')); assert.equal(n('#releaseMembership').hidden, true);
  assert.equal(env.document.querySelector('#emptyAction'), null); assert.equal(n('#createButton').disabled, true); assert.equal(n('#codeButton').disabled, true);
  await f.receive([], {mine, membershipRecovery: true}); assert.equal(n('#membershipHint').textContent, t(locale, 'lobby.mineHint'));
  assert.equal(n('#releaseMembership').hidden, false); assert.equal(n('#releaseMembership').disabled, false);
  await click('#releaseMembership'); assert.equal(n('#releaseMembership').disabled, true); assert.equal(n('#releaseMembership').textContent, t(locale, 'lobby.releasing'));
  assert.deepEqual(f.socket.sent.at(-1), {type: 'release-membership', recoveryToken: 'fixture-token'});
  await f.receive([], {mine: null, membershipRecovery: true}); assert.equal(n('#membership').hidden, true); assert.equal(n('#notice').hidden, false);
  assert.equal(n('#notice').textContent, t(locale, 'lobby.released')); assert.equal(n('#notice').getAttribute('role'), 'status'); assert.equal(n('#createButton').disabled, false);
});
test('Lobby membership token/offline/leaving gates are service-driven and the retired test warning stays absent', async () => {
  const mine = {product: 'th08mp', code: '8888', recoveryToken: ''};
  const f = await fixture({selectedProduct: 'th08mp'}).live([], {mine, membershipRecovery: true}); await mountLobby(f);
  assert.equal(env.document.querySelector('#gameTestNotice'), null); assert.equal(n('#releaseMembership').disabled, true);
  await f.receive([], {mine: {...mine, recoveryToken: 'token'}, membershipRecovery: true}); assert.equal(n('#releaseMembership').disabled, false);
  await f.emit('error'); assert.equal(n('#releaseMembership').disabled, true);
  await React.act(async () => f.service.retry()); await f.receive([], {mine: {...mine, recoveryToken: 'token'}, membershipRecovery: true});
  await React.act(async () => f.service.pageHide()); assert.equal(n('#releaseMembership').disabled, true); assert.equal(n('#createButton').disabled, true);
});

for (const locale of ['zh-CN', 'en']) for (const mode of ['create', 'join']) test(`Room dialog fields, labels, native selects and focus: ${locale}/${mode}`, async () => {
  const f = await fixture({locale}).live(); await mountDialog(f, mode, {}, {locale});
  const dialog = n('#roomDialog').cloneNode(true);
  assert.ok(n('#closeDialog svg[aria-hidden="true"]', dialog));
  n('#closeDialog', dialog).replaceChildren();
  assert.equal(dialog.querySelector('.lobby-create-rules'), null);
  assert.equal(n('#policyFields', dialog).hidden, mode !== 'create');
  assert.deepEqual(normalize(dialog), normalize(expectedDialog(f, locale)));
  assert.equal(n('#roomDialog').open, true); assert.equal(n('#roomDialog').getAttribute('aria-labelledby'), 'dialogTitle');
  assert.deepEqual(all('#roomDialog select.custom-select-native').map(s => s.id), ['gameSelect', 'capacitySelect', 'difficultySelect', 'visibilitySelect', 'cheatSelect']);
  assert.equal(all('#roomDialog [role="combobox"]').length, mode === 'create' ? 4 : 5);
  if (mode === 'create') assert.equal(n('#gameSelect-trigger').getAttribute('aria-haspopup'), 'dialog');
  for (const select of all('#roomDialog select.custom-select-native')) assert.equal(select.nextElementSibling.getAttribute('aria-label'), select.getAttribute('aria-label'));
  assert.equal(n('#gameSelect').value, 'th06mp'); assert.equal(n('#capacitySelect').value, '2'); assert.equal(n('#difficultySelect').value, '1');
  assert.equal(n('#roomCodeInput').required, mode === 'join'); if (mode === 'join') assert.equal(env.document.activeElement, n('#roomCodeInput'));
  // Each Base UI combobox also exposes an unnamed input for browser autofill.
  const fields = all('#roomDialog input, #roomDialog select.custom-select-native')
    .filter(field => !field.matches('.ui-select input[aria-hidden="true"]:not([name])'));
  assert.equal(fields.length, 6, 'No extra room-policy fields');
});
test('Dialog retains code/visibility/cheat fields while each open/game change resets capacity and difficulty', async () => {
  const f = await fixture().live(); const {m} = await mountDialog(f);
  await change('#capacitySelect', '3'); await change('#difficultySelect', '4'); await change('#visibilitySelect', 'private'); await change('#cheatSelect', '1'); await change('#roomCodeInput', '456789');
  assert.equal(n('#formNote').textContent, t('en', 'room.privateHint')); assert.equal(f.service.getSnapshot().form.code, '456789');
  await m.update({open: false}); assert.equal(f.closeCalls, 1);
  await React.act(async () => f.service.prepareForm('join')); await m.update({open: true});
  assert.equal(n('#roomCodeInput').value, '456789'); assert.equal(n('#visibilitySelect').value, 'private'); assert.equal(n('#cheatSelect').value, '1');
  assert.equal(n('#capacitySelect').value, '2'); assert.equal(n('#difficultySelect').value, '1');
  await change('#gameSelect', 'th07mp'); assert.equal(all('#difficultySelect option').at(-1).textContent, 'Phantasm');
  await change('#capacitySelect', '3'); await change('#difficultySelect', '5'); await change('#gameSelect', 'th09mp');
  assert.deepEqual(all('#capacitySelect option').map(x => x.value), ['2']); assert.equal(n('#difficultySelect').value, '1');
  assert.equal(n('#roomCodeInput').value, '456789'); assert.equal(n('#visibilitySelect').value, 'private'); assert.equal(n('#cheatSelect').value, '1');
  assert.equal(env.document.querySelector('#formNote'), null);
});
for (const locale of ['zh-CN', 'en']) test(`Dialog invalid code uses native validity and input clears localized error: ${locale}`, async () => {
  const f = await fixture({locale}).live(); const mounted = await mountDialog(f, 'join', {}, {locale});
  const input = n('#roomCodeInput'); let reports = 0; input.reportValidity = () => {reports++; return false;};
  await change('#roomCodeInput', 'abc'); await submit();
  assert.equal(input.validationMessage, t(locale, 'lobby.invalidCode')); assert.equal(reports, 1); assert.equal(mounted.requests, 0);
  assert.equal(f.closeCalls, 0); assert.equal(f.navigations.length, 0); assert.equal(n('#formError').hidden, true);
  await change('#roomCodeInput', '12345678'); assert.equal(input.validationMessage, ''); await submit();
  assert.equal(mounted.requests, 1); assert.equal(n('#roomDialog').open, true); assert.equal(f.navigations.length, 0);
  await mounted.m.update({open: false}); assert.equal(f.closeCalls, 1); assert.equal(f.navigations.length, 1); assert.equal(f.navigations[0].dialogOpen, false);
});
test('global room-code join hides the title picker and follows the listed title', async () => {
  const f=await fixture({selectedProduct:''}).live([room({product:'th07mp',code:'5678'})],{globalRoomCodes:true});
  const dialog=await mountDialog(f,'join');
  assert.equal(n('#gameSelect').closest('.lobby-field').hidden,true);
  await change('#roomCodeInput','5678');
  await submit();
  await dialog.m.update({open:false});
  assert.equal(f.navigations.length,1);
  assert.ok(f.events.includes('identity:th07mp'));
});

test('Dialog unavailable service states disable submit and reject programmatic submit without closing', async () => {
  const f = await fixture().live(); const mounted = await mountDialog(f);
  await f.receive([], {mine: {product: 'th06mp', code: '1234', recoveryToken: 'token'}});
  assert.equal(n('#submitRoom').disabled, true); await submit(); assert.equal(mounted.requests, 0);
  await f.receive(); await f.emit('error'); assert.equal(n('#submitRoom').disabled, true); await submit(); assert.equal(mounted.requests, 0);
  await React.act(async () => f.service.retry()); await f.receive(); assert.equal(n('#submitRoom').disabled, false);
  await React.act(async () => f.service.pageHide()); assert.equal(n('#submitRoom').disabled, true); await submit();
  assert.equal(mounted.requests, 0); assert.equal(f.navigations.length, 0);
});
test('Dialog cancel is prevented; only target dialog with coordinates strictly outside closes', async () => {
  const f = await fixture().live(); const mounted = await mountDialog(f);
  const dialog = n('#roomDialog'); dialog.getBoundingClientRect = () => new env.window.DOMRect(100, 100, 200, 200);
  async function at(target, x, y) {await React.act(async () => target.dispatchEvent(new env.window.MouseEvent('click', {bubbles: true, clientX: x, clientY: y})));}
  for (const [x, y] of [[100, 100], [300, 300], [200, 200]]) await at(dialog, x, y);
  await at(n('#dialogTitle'), 99, 99); assert.equal(mounted.requests, 0);
  for (const [x, y] of [[99, 200], [301, 200], [200, 99], [200, 301]]) await at(dialog, x, y);
  assert.equal(mounted.requests, 4); assert.equal(dialog.open, true); assert.equal(f.closeCalls, 0);
  const cancel = new env.window.Event('cancel', {cancelable: true}); await React.act(async () => dialog.dispatchEvent(cancel));
  assert.equal(cancel.defaultPrevented, true); assert.equal(mounted.requests, 5); await click('#closeDialog'); assert.equal(mounted.requests, 6);
  await mounted.m.update({open: false}); await mounted.m.update({open: false}); assert.equal(f.closeCalls, 1); assert.equal(f.navigations.length, 0);
});
test('Dialog StrictMode setup/cleanup and full unmount never execute pending entry', async () => {
  const f = await fixture().live(); f.service.prepareForm('create'); assert.equal(f.service.submitForm(), 'close');
  const m = await mount(owners.DirectoryRoomDialog, {service: f.service, assetUrl, open: true, onCloseRequest() {}}, {strict: true});
  assert.equal(n('#roomDialog').open, true); assert.equal(f.closeCalls, 0); assert.equal(f.navigations.length, 0);
  await m.unmount(); assert.equal(f.closeCalls, 0); assert.equal(f.navigations.length, 0); assert.equal(f.sessionWrites.length, 0);
});
test('Dialog controlled close calls formDidClose once, preserves native node, and reopening starts new lifetime', async () => {
  const f = await fixture().live(); const {m} = await mountDialog(f, 'create', {}, {strict: true}); const node = n('#roomDialog');
  await m.update({open: false}); await m.update({open: false}); await m.setLocale('zh-CN'); assert.equal(f.closeCalls, 1); assert.equal(n('#roomDialog'), node);
  await React.act(async () => f.service.prepareForm('join')); await m.update({open: true}); await m.update({open: false}); assert.equal(f.closeCalls, 2);
  assert.equal(f.navigations.length, 0);
});

async function mountRouter(f, {strict = false} = {}) {
  let nav; const locationAtNavigate = [], transitions = [];
  function Carrier() {
    nav = owners.useSurfaceNavigation();
    React.useLayoutEffect(() => {if (nav.directoryFormMode) f.service.restoreFormMode(nav.directoryFormMode);}, [nav.directoryFormMode]);
    return React.createElement(owners.DirectoryRoomDialog, {service: f.service, assetUrl, open: !!nav.directoryFormMode, onCloseRequest: nav.closeDirectoryForm});
  }
  let tree = React.createElement(owners.LocaleProvider, {locale: 'en'}, React.createElement(owners.SurfaceNavigationProvider,
    {dirty: false, isEditing: false, onDiscard() {}}, React.createElement(Carrier)));
  if (strict) tree = React.createElement(React.StrictMode, null, tree);
  const router = createMemoryRouter([{path: '*', element: tree}], {initialEntries: ['/lobby.html?game=th06mp&keep=1#retained']});
  router.subscribe(state => transitions.push({action: state.historyAction, location: state.location}));
  f.onNavigate = () => locationAtNavigate.push(router.state.location);
  const container = env.document.createElement('div'); env.document.body.append(container); const root = createRoot(container);
  const m = {root, router}; mounts.add(m); await React.act(async () => root.render(React.createElement(RouterProvider, {router})));
  return {router, transitions, locationAtNavigate, async open(mode) {await React.act(async () => {assert.equal(f.service.prepareForm(mode), true); nav.openDirectoryForm(mode);});},
    async back() {await React.act(async () => router.navigate(-1));}};
}
for (const mode of ['create', 'join']) test(`Actual navigation owner: ${mode} submit waits for same-URL Router close commit, then enters once`, async () => {
  const f = await fixture().live([room({code: '1023'})]); const h = await mountRouter(f, {strict: true}); const base = h.router.state.location;
  await h.open(mode); const opened = h.router.state.location; assert.notEqual(opened.key, base.key); assert.equal(opened.search, base.search); assert.equal(opened.hash, base.hash);
  assert.equal(n('#roomDialog').open, true); assert.equal(f.closeCalls, 0);
  if (mode === 'join') await change('#roomCodeInput', '5678'); else {await change('#capacitySelect', '3'); await change('#difficultySelect', '4'); await change('#visibilitySelect', 'private'); await change('#cheatSelect', '1');}
  await submit(); await flush();
  assert.equal(h.router.state.location.key, base.key); assert.equal(n('#roomDialog').open, false); assert.equal(f.closeCalls, 1); assert.equal(f.navigations.length, 1);
  assert.equal(h.locationAtNavigate[0].key, base.key); assert.equal(f.navigations[0].dialogOpen, false);
  assert.deepEqual(f.events, ['formDidClose', 'identity:th06mp', 'navigate']);
  const url = new URL(f.navigations[0].url); assert.equal(url.searchParams.get('keep'), '1'); assert.equal(url.hash, '#retained');
  const invite = owners.decodeRoomInvite(url.searchParams.get(owners.ROOM_INVITE_KEY));
  assert.equal(invite.g, 'th06mp'); assert.equal(invite.r, mode === 'create' ? '1024' : '5678'); assert.equal(invite.a, mode); assert.equal(invite.f, true);
  if (mode === 'create') {assert.equal(invite.p, 3); assert.equal(invite.d, 4); assert.equal(invite.v, 'private'); assert.equal(invite.c, true); assert.equal(f.sessionWrites[0][0], 'save');}
  else assert.deepEqual(f.sessionWrites, [['clear', 'th06mp']]);
  await flush(); assert.equal(f.closeCalls, 1); assert.equal(f.navigations.length, 1);
});
test('Actual navigation owner Back closes form once without entering a room; Forward restores mode and retained code', async () => {
  const f = await fixture().live(); const h = await mountRouter(f); await h.open('join'); await change('#roomCodeInput', '6789');
  await h.back(); assert.equal(n('#roomDialog').open, false); assert.equal(f.closeCalls, 1); assert.equal(f.navigations.length, 0);
  await React.act(async () => h.router.navigate(1)); assert.equal(n('#roomDialog').open, true); assert.equal(n('#roomCodeInput').value, '6789');
  await h.back(); assert.equal(f.closeCalls, 2); assert.equal(f.navigations.length, 0);
});
for (const locale of ['zh-CN','en']) for (const product of ['th06mp','th09mp']) test(`Room cards describe availability to screen readers and time only during play: ${locale} ${product}`, async()=>{
  const f=await fixture({locale,selectedProduct:product}).live();
  const m=await mount(owners.DirectoryRoomRows,{snapshot:f.service.getSnapshot(),service:f.service},{locale});
  const seats=[{initial:'A',online:true,ready:false},null];
  for(const [phase,players] of [['lobby',1],['lobby',2],['playing',2],['lobby',1]]){
    await f.receive([room({product,capacity:2,players,phase,startedAt:Date.now()-65000,seats:players===1?seats:[seats[0],{initial:'B',online:true,ready:false}]})]);
    await m.update({snapshot:f.service.getSnapshot()});

      const state=phase==='playing'?'playing':players===2?'full':'recruiting';
      assert.equal(n('.lobby-room-state').textContent,t(locale,'lobby.'+state));
      assert.ok(n('.lobby-join').getAttribute('aria-describedby').split(' ').includes(n('.lobby-room-facts').id));
      assert.equal(!!env.document.querySelector('.room-elapsed'),phase==='playing');
      if(phase==='playing') assert.match(n('.room-elapsed').textContent,/1:0\d/);
      assert.equal(env.document.querySelector('.th09-room-duration'),null);
  }
});

for (const locale of ['zh-CN', 'en']) test(`Every published multiplayer product uses room metadata and native game policy: ${locale}`, async () => {
  const f = await fixture({locale, host: {games: Object.keys(owners.PRODUCT_GAMES)}}).live();
  const rowsMount = await mount(owners.DirectoryRoomRows, {snapshot: f.service.getSnapshot(), service: f.service}, {locale});
  for (const product of f.service.getSnapshot().products) {
    await React.act(async () => f.service.selectProduct(product));
    await f.receive([room({product, capacity: 2, seats: [{initial: 'A', online: false, ready: true}, null]})]);
    await rowsMount.update({snapshot: f.service.getSnapshot()});
    const snapshot = f.service.getSnapshot();
    const policy = owners.multiplayerConfigForProduct(product);
    if (policy.inGameSelection && product !== 'th03mp') {
      assert.equal(env.document.querySelector('.lobby-difficulty'),null);
      assert.equal(all('.difficulty-label').length, 0);
    } else {
      assert.equal(n('.lobby-difficulty').textContent, policy.difficulties[snapshot.visibleRooms[0].difficulty]);
    }
    if (product === 'th09mp') {
      assert.equal(n('.book-room-score').textContent,'VS');

      assert.equal(all('.lobby-seat').length,2);
    } else {
      assert.equal(n('.lobby-room-code').textContent, '#' + snapshot.visibleRooms[0].code);
      assert.equal(all('.lobby-seat').length,2);
    }
  }
  await rowsMount.unmount();
  const {m} = await mountDialog(f, 'create', {}, {locale});
  for (const product of f.service.getSnapshot().products) {
    await change('#gameSelect', product);
    const policy = owners.multiplayerConfigForProduct(product);
    assert.deepEqual(all('#capacitySelect option').map(x => [x.value, x.textContent]), policy.playerCounts.map(count => [String(count), t(locale, 'lobby.playersCount', {count})]));
    assert.deepEqual(all('#difficultySelect option').map(x => [x.value, x.textContent]), policy.difficulties.map((name, index) => [String(index), name]));
    const inGameDifficulty = !!policy.inGameSelection && product !== 'th03mp';
    assert.equal(n('#difficultySelect').disabled,inGameDifficulty);
    assert.equal(n('#difficultySelect').closest('label').hidden,inGameDifficulty);
    if(inGameDifficulty) assert.ok(n('#roomForm').textContent.includes(t(locale,'room.inGameSelectionHint')));
  }
  await m.update({open: false});
});
test('No multiplayer products disables create/code/submit while keeping the original native field semantics', async () => {
  const f = await fixture({host: {games: ['th20']}}).live(); await mountLobby(f);
  assert.deepEqual(f.service.getSnapshot().products, []); assert.equal(n('#createButton').disabled, true); assert.equal(n('#codeButton').disabled, true);
  assert.equal(f.service.prepareForm('create'), false);
  await mount(owners.DirectoryRoomDialog, {service: f.service, assetUrl, open: true, onCloseRequest() {assert.fail('Unavailable form must not close');}});
  assert.equal(n('#submitRoom').disabled, true); assert.equal(all('#gameSelect option').length, 0);
  for (const select of all('#roomDialog select')) assert.equal(select.disabled, false, 'Main disables submit, not native form fields');
  await submit(); assert.equal(f.closeCalls, 0); assert.equal(f.navigations.length, 0);
});

test('the TH128 beta directory offers both cooperative seat counts and all native ranks',async()=>{
  const hostManifest=manifest({games:['th128']}),game=hostManifest.games.th128,hash='a'.repeat(64),lang='lang_zh-hans';
  hostManifest.profile='th128-multiplayer-local-preview';hostManifest.shared={resourceMode:'import',testBuild:true,
    runtimeManifest:'runtime-manifest.json',netplayRelay:'ws://127.0.0.1:49285/'};
  Object.assign(game,{runtime:`runtime/th128/${hash}/th128.html`,multiplayerRuntime:`runtime/th128/multiplayer/${hash}/th128.html`,
    languages:[],languageOptions:[{id:lang,pack:null}]});
  game.offlineCompatibility.languages.baseline=[lang];
  const f=await fixture({hostManifest,selectedProduct:'th128mp',launcherUrl:'http://127.0.0.1:49284/'}).live();
  assert.deepEqual(f.service.getSnapshot().products,['th128mp']);
  await mountDialog(f,'create');
  assert.deepEqual(all('#capacitySelect option').map(option=>option.value),['2','3']);
  assert.deepEqual(all('#difficultySelect option').map(option=>option.textContent),['Easy','Normal','Hard','Lunatic','Extra']);
  assert.equal(n('#difficultySelect').value,'1');
  assert.equal(f.service.getSnapshot().form.difficulty,1);
});
test('Repeated submit in one turn issues one actual Router pop and one room entry', async () => {
  const f = await fixture().live(); const h = await mountRouter(f, {strict: true}); const base = h.router.state.location;
  await h.open('create'); h.transitions.length = 0;
  await React.act(async () => {for (let i = 0; i < 2; i++) n('#roomForm').dispatchEvent(new env.window.Event('submit', {bubbles: true, cancelable: true}));});
  assert.equal(h.router.state.location.key, base.key); assert.equal(h.transitions.filter(t => t.action === 'POP').length, 1);
  assert.equal(f.closeCalls, 1); assert.equal(f.navigations.length, 1); assert.equal(f.navigations[0].dialogOpen, false);
});
test('Directory views/service do not introduce a second history owner', () => {
  for (const file of ['DirectoryRoomRows', 'LobbyDirectoryView', 'DirectoryRoomDialog']) {
    const source = readFileSync(resolve(project, `app/components/directory/${file}.tsx`), 'utf8');
    assert.doesNotMatch(source, /\b(?:pushState|replaceState|popstate|history\s*\.|useNavigate|useBlocker)\b/);
  }
  assert.doesNotMatch(readFileSync(resolve(project, 'app/services/lobby-directory.ts'), 'utf8'), /\b(?:pushState|replaceState|popstate|history\s*\.|useNavigate|useBlocker)\b/);
});

for (const parentKey of ['original-parent', null]) test(`Dialog submission completes only its originating return context (parent=${parentKey})`, async () => {
  const f = await fixture().live();
  const completionContext = {locationKey: 'form-entry', parentKey, href: '/lobby.html?game=th06mp'};
  const {m} = await mountDialog(f, 'join', {completionContext}); await change('#roomCodeInput', '1234'); await submit();
  await m.update({open: false, completionContext: {...completionContext, locationKey: parentKey ?? 'replacement-entry'}});
  assert.equal(f.navigations.length, 1); assert.equal(f.navigations[0].dialogOpen, false);
});
for (const parentKey of ['original-parent', null]) test(`Dialog newer destination discards its submission (parent=${parentKey})`, async () => {
  const f = await fixture().live();
  const completionContext = {locationKey: 'form-entry', parentKey, href: '/lobby.html?game=th06mp'};
  const {m} = await mountDialog(f, 'join', {completionContext}); await change('#roomCodeInput', '1234'); await submit();
  await m.update({open: false, completionContext: {...completionContext, locationKey: 'newer-entry', href: '/lobby.html?game=th07mp'}});
  assert.equal(f.navigations.length, 0); assert.equal(f.sessionWrites.length, 0);
  await React.act(async () => {f.service.prepareForm('join'); f.service.updateForm({code: '5678'});});
  await m.update({open: true, completionContext: {locationKey: 'reopened-entry', parentKey: 'newer-entry', href: '/lobby.html?game=th07mp'}});
  await submit(); await m.update({open: false, completionContext: {locationKey: 'newer-entry', parentKey: null, href: '/lobby.html?game=th07mp'}});
  assert.equal(f.navigations.length, 1); assert.equal(owners.decodeRoomInvite(new URL(f.navigations[0].url).searchParams.get('j')).r, '5678');
});
test('A retired dialog receipt cannot consume or discard a later form submission', async () => {
  const f = await fixture().live(), oldOwner = {}, newOwner = {};
  assert.equal(f.service.prepareForm('join'), true); f.service.updateForm({code: '1234'}); assert.equal(f.service.submitForm(oldOwner), 'close');
  assert.equal(f.service.prepareForm('join'), true); f.service.updateForm({code: '5678'}); assert.equal(f.service.submitForm(newOwner), 'close');
  f.service.formDidClose(oldOwner, false); f.service.formDidClose(oldOwner); f.service.formDidClose();
  assert.equal(f.navigations.length, 0); assert.equal(f.sessionWrites.length, 0);
  f.service.formDidClose(newOwner); f.service.formDidClose(newOwner);
  assert.equal(f.navigations.length, 1); assert.equal(owners.decodeRoomInvite(new URL(f.navigations[0].url).searchParams.get('j')).r, '5678');
});
test('Closing a dialog without submission cannot consume another form receipt', async () => {
  const f = await fixture().live(), {m} = await mountDialog(f, 'join'), newOwner = {};
  await React.act(async () => {f.service.updateForm({code: '5678'}); assert.equal(f.service.submitForm(newOwner), 'close');});
  await m.update({open: false}); await m.unmount(); assert.equal(f.navigations.length, 0);
  f.service.formDidClose(newOwner); assert.equal(f.navigations.length, 1);
});
test('Unmount discards only its submitted receipt before a later dialog can close', async () => {
  const f = await fixture().live(), {m} = await mountDialog(f, 'join'); await change('#roomCodeInput', '1234'); await submit();
  await m.unmount(); assert.equal(f.navigations.length, 0); assert.equal(f.sessionWrites.length, 0);
  f.service.formDidClose(); assert.equal(f.navigations.length, 0);
});

test('Lobby game filters, room cards and create picker reuse the single-player covers', async () => {
  const games = ['th13', 'th14', 'th17'], products = games.map(game => game+'mp');
  const f = await fixture({selectedProduct: '', clientSideFiltering: true, host: {games}}).live(
    products.map((product, index) => room({product, code: String(1200 + index), capacity: 2, seats: [{initial: 'A', online: true}, null]})),
  );
  const libraryProducts = ids => owners.createLibraryProducts(ids, assetUrl, id => `?game=${id}`);
  const singlePlayerCovers = new Map();
  for (const product of libraryProducts(games)) {
    const {container} = await mount(owners.BookRailGameIdentity, {product});
    singlePlayerCovers.set(product.gameId, n('.book-category-game-cover img', container).getAttribute('src'));
  }
  await mountLobby(f, {products: libraryProducts(products)});
  const sources = (product, index) => [
    `[data-lobby-rail-product="${product}"] .book-category-game-cover img`,
    `.directory-block[data-work="${product}"]:has([data-key="${product}-${1200 + index}"]) .directory-work-heading .book-category-game-cover img`,
  ];
  for (const [index, product] of products.entries()) {
    for (const selector of sources(product, index)) {
      assert.ok(n(selector).getAttribute('src') === singlePlayerCovers.get(games[index]), `${selector} uses the single-player cover`);
    }
  }
  await mountDialog(f);
  await click('#gameSelect-trigger');
  for (const [index, product] of products.entries()) {
    const pickerCover = n(`.book-product-menu [data-book-rail-product="${product}"] .book-rail-thumb img`);
    assert.ok(pickerCover.getAttribute('src') === singlePlayerCovers.get(games[index]), `${product} picker uses the single-player cover`);
  }
});

test('Local game filtering returns to all rooms without a loading request', async () => {
  const f = await fixture({selectedProduct: '', clientSideFiltering: true}).live([
    room({product: 'th06mp', code: '1234'}), room({product: 'th07mp', code: '2345'}),
  ]);
  const {m} = await mountLobby(f, {productFilters: []});
  const sent = f.socket.sent.length;
  await m.update({productFilters: ['th06mp']});
  await React.act(async () => f.service.selectProduct('th06mp'));
  assert.deepEqual(all('.lobby-room-row').map(row => row.dataset.key), ['th06mp-1234']);
  assert.equal(n('#listLoading').hidden, true);
  await m.update({productFilters: []});
  assert.deepEqual(all('.lobby-room-row').map(row => row.dataset.key), ['th06mp-1234', 'th07mp-2345']);
  await React.act(async () => f.service.selectProduct(''));
  assert.equal(n('#listLoading').hidden, true);
  assert.equal(f.socket.sent.length, sent);
  await React.act(async () => f.service.selectProduct('th06mp'));
  await React.act(async () => assert.equal(f.service.prepareForm('create'), true));
  assert.equal(f.service.getSnapshot().form.product, 'th06mp');
  await React.act(async () => f.service.refreshRooms());
  assert.equal(f.socket.sent.at(-1).product, '');
});

test('Sidebar room counts show the public directory independently of the active filters and update with the relay', async () => {
  const games = ['th06', 'th07', 'th08'];
  const products = owners.createLibraryProducts(games.map(game => game + 'mp'), assetUrl, id => `?game=${id}`);
  const f = fixture({selectedProduct: '', clientSideFiltering: true, host: {games}});
  const {m} = await mountLobby(f, {products, productFilters: []});
  const count = id => n(`[data-lobby-rail-product="${id}"] .book-rail-room-count`);
  const counts = () => products.map(({id}) => Number(count(id).textContent));
  assert.equal(all('.book-rail-room-count').length, 0, 'unloaded counts are not shown as zero');
  await f.live([
    room({code: '1234'}), room({code: '1235', phase: 'running', joinable: false}),
    room({product: 'th07mp', code: '2345'}), room({product: 'th08mp', code: '3456', players: 0, spectators: 0, seats: []}),
    room({product: 'unknown-game', code: '4567'}),
  ]);
  assert.equal(f.service.getSnapshot().total, 3, 'unrecognized rows do not make a complete relay page look truncated');
  assert.deepEqual(counts(), [2, 1, 0]);
  const {title} = count('th06mp');
  assert.equal(title, t('en', 'lobby.roomCount', {count:2}));
  assert.equal(count('th06mp').closest('button').getAttribute('aria-description'), title);
  assert.equal(all('.book-rail-room-count').length, 3);
  for (const mode of ['list', 'mixed', 'grouped']) {
    await click(`button[data-view="${mode}"]`);
    assert.equal(n('#roomList').dataset.view, mode);
    assert.deepEqual(counts(), [2, 1, 0]);
    assert.equal(all('#roomList .book-rail-room-count, .book-rail-ratio').length, 0);
    assert.equal(all('#roomList .lobby-difficulty[data-difficulty="normal"]').length, 3);
  }
  await click('.directory-quick-status button[data-status="open"]');
  assert.equal(n('#roomCount').textContent,t('en','lobby.roomCount',{count:2}));
  await click('.directory-quick-status button[data-status="all"]');
  await m.update({productFilters: ['th06mp', 'th08mp']});
  assert.deepEqual(all('#roomList .lobby-room-row').map(row => row.dataset.key).sort(), ['th06mp-1234', 'th06mp-1235']);
  await click('.book-room-filter-trigger');
  await click('[data-room-facet="status"][data-room-value="open"]');
  assert.deepEqual(all('#roomList .lobby-room-row').map(row => row.dataset.key), ['th06mp-1234']);
  assert.deepEqual(counts(), [2, 1, 0]);
  await f.receive([room({product: 'th07mp', code: '2345'}), room({product: 'th08mp', code: '3457'})], {product: ''});
  assert.deepEqual(counts(), [0, 1, 1], 'relay updates counts even for games not being shown');
});

test('Truncated all-game response falls back to server filtering and restores the selected room', async () => {
  const f = fixture({selectedProduct: 'th06mp', clientSideFiltering: true});
  const {m} = await mountLobby(f);
  await f.start();
  const truncated = Array.from({length: 200}, (_, index) => room({product: 'th07mp', code: String(1000 + index)}));
  await f.receive(truncated, {product: '', total: 201});
  assert.deepEqual(f.socket.sent.at(-1), {type: 'refresh', product: 'th06mp'});
  assert.equal(f.service.getSnapshot().loading, true);
  assert.equal(f.service.getSnapshot().roomCounts.size, 0, 'a capped list does not give exact counts');

  await f.receive([room({product: 'th06mp', code: '4321'})], {product: 'th06mp', total: 1});
  assert.deepEqual([...f.service.getSnapshot().roomCounts], [['th06mp', 1]]);
  assert.deepEqual(f.service.getSnapshot().visibleRooms.map(item => `${item.product}-${item.code}`), ['th06mp-4321']);
  assert.deepEqual(all('.lobby-room-row').map(row => row.dataset.key), ['th06mp-4321']);

  const sent = f.socket.sent.length;
  await React.act(async () => f.service.selectProduct('th07mp'));
  assert.equal(f.socket.sent.length, sent, 'server filter keeps the original debounce');
  const [timerId, filterTimer] = [...f.timers].find(([, timer]) => timer.delay === 180) || [];
  assert.ok(timerId);
  await React.act(async () => filterTimer.fn());
  assert.deepEqual(f.socket.sent.at(-1), {type: 'refresh', product: 'th07mp'});
  await f.receive([room({product: 'th07mp', code: '5678'})], {product: 'th07mp', total: 1});
  assert.deepEqual(f.service.getSnapshot().bookmarkRooms.map(item=>item.code).sort(), ['4321','5678']);
  assert.deepEqual([...f.service.getSnapshot().roomCounts], [['th06mp', 1], ['th07mp', 1]]);
  assert.deepEqual(f.service.getSnapshot().visibleRooms.map(item => `${item.product}-${item.code}`), ['th07mp-5678']);
  assert.deepEqual(all('#roomList .lobby-room-row:not(.lobby-room-exiting)').map(row => row.dataset.key), ['th07mp-5678']);
  assert.equal(all('#roomList .lobby-room-exiting').length, 1);
  await React.act(async () => {await new Promise(resolve => setTimeout(resolve, 270));});
  assert.deepEqual(all('#roomList .lobby-room-row').map(row => row.dataset.key), ['th07mp-5678']);
  await m.unmount();
});

test('All multiplayer requests the unfiltered directory; multi-selection shows only checked games', async () => {
  const f = await fixture({selectedProduct: ''}).live([
    room({product: 'th06mp', code: '1234'}), room({product: 'th07mp', code: '2345'}), room({product: 'th08mp', code: '3456'}),
  ]);
  assert.equal(f.service.getSnapshot().selectedProduct, '');
  assert.equal(f.service.getSnapshot().visibleRooms.length, 3);
  const {m} = await mountLobby(f, {productFilters: ['th06mp', 'th08mp']});
  assert.deepEqual(all('.lobby-room-row').map(n => n.dataset.key), ['th06mp-1234', 'th08mp-3456']);
  await m.update({productFilters: []});
  assert.equal(all('.lobby-room-row').length, 3);
  await React.act(async () => f.service.selectProduct('th07mp'));
  await f.receive([room({product: 'th07mp', code: '2345'})]);
  await React.act(async () => f.service.selectProduct(''));
  assert.equal(f.service.getSnapshot().selectedProduct, '');
  await React.act(async () => f.service.refreshRooms());
  assert.equal(f.socket.sent.at(-1).product, '');
});

for (const product of ['th06mp','th09mp']) test(`Approved public names remain complete in directory cards (${product})`,async()=>{
  const names=['完整公开昵称甲乙丙丁戊己','完整公开昵称'];
  const f=await fixture({selectedProduct:product}).live([room({product,publicNames:true,capacity:2,seats:names.map(name=>({initial:name[0],name,online:true}))})]);
  const snapshot=f.service.getSnapshot();
  assert.deepEqual(snapshot.visibleRooms[0].seats.map(seat=>seat.name),names);
  await mount(owners.DirectoryRoomRows,{snapshot,service:f.service,initialRows:true});
  assert.deepEqual(all('.lobby-seat-name').map(node=>node.textContent),names);
});

for (const product of ['th06mp','th09mp']) test(`Approved P1/P2 names are public names, not placeholders (${product})`,async()=>{
  const names=['P1','P2'];
  const f=await fixture({selectedProduct:product}).live([room({product,publicNames:true,capacity:2,seats:names.map(name=>({initial:name[0],name,online:true,controlMode:'normal'}))})]);
  await mount(owners.DirectoryRoomRows,{snapshot:f.service.getSnapshot(),service:f.service});
  assert.deepEqual(all('.lobby-seat-name').map(node=>node.textContent),names);
  assert.equal(all('.lobby-seat-control').length,2);
});

test('Legacy duel names use the machine label, then initial, and describe empty seats',async()=>{
  const f=await fixture({selectedProduct:'th09mp'}).live([room({product:'th09mp',capacity:2,seats:[{initial:'花',machineSign:'',online:true},null]})]);
  const m=await mount(owners.DirectoryRoomRows,{snapshot:f.service.getSnapshot(),service:f.service});
  assert.deepEqual(all('.lobby-seat-name').map(node=>node.textContent),['花',t('en','lobby.join')]);
  await f.receive([room({product:'th09mp',capacity:2,seats:[{initial:'花',machineSign:'Reimu',online:true},null]})]);
  await m.update({snapshot:f.service.getSnapshot()});
  assert.equal(n('.lobby-seat-name').textContent,'Reimu');
});

test('TH19 directory preserves and updates whole-match scores received from relay', async () => {
  const row = wins => room({product:'th19mp',capacity:2,players:2,seats:wins.map((win,index)=>({initial:String(index),online:true,stats:{wins:win,losses:0,minutes:8}}))});
  const f = await fixture({selectedProduct:'th19mp',host:{games:['th19']}}).live([row([0,0])]);
  const m = await mount(owners.DirectoryRoomRows,{snapshot:f.service.getSnapshot(),service:f.service});
  assert.equal(n('.book-room-score-value').textContent,'0 : 0');
  for (const wins of [[1,0],[1,1],[1,2]]) {
    await f.receive([row(wins)]);
    await m.update({snapshot:f.service.getSnapshot()});
    assert.equal(n('.book-room-score-value').textContent,wins.join(' : '));
  }
  await m.unmount();
});

test('TH03 lobby updates the same duel row from VS to live scores and retains spectating', async () => {
  const seat = wins => ({initial:'A',online:true,stats:{wins,losses:0,minutes:0}});
  const duel = patch => room({product:'th03mp',capacity:2,players:1,seats:[seat(0),null],...patch});
  const f = await fixture({selectedProduct:'',host:{games:['th03','th06']}}).live([room(),duel({code:'4321'})]);
  await mountLobby(f);
  const row = n('[data-key="th03mp-4321"]');
  assert.equal(n('.book-room-score-value',row).textContent,'VS');
  await f.receive([duel({code:'4321',players:2,seats:[seat(0),seat(0)]}),room()]);
  assert.equal(n('.book-room-score-value',row).textContent,'0 : 0');
  await f.receive([room(),duel({code:'4321',players:2,phase:'running',joinable:false,spectatable:true,seats:[seat(1),seat(2)]})]);
  assert.equal(n('[data-key="th03mp-4321"]'),row);
  assert.equal(n('.book-room-score-value',row).textContent,'1 : 2');
  assert.equal(row.querySelector('.book-room-duel-summary'),null);
  const stub = n('.pass-stub',row);
  assert.equal(n('.pass-action',stub).textContent,t('en','multiplayer.spectate'));
  const status = n('.lobby-room-state',stub);
  assert.equal(status.textContent,t('en','lobby.playing'));
  assert.ok(stub.getAttribute('aria-describedby').split(' ').includes(status.id));
  await click('[data-key="th03mp-4321"] .lobby-join');
  assert.equal(owners.decodeRoomInvite(new URL(f.navigations[0].url).searchParams.get('j')).s,true);
});

test('Flower View keeps Japanese identity, score, shared facts and one contextual entry', async () => {
  const f = await fixture({selectedProduct:'th09mp',locale:'zh-CN'}).live([room({product:'th09mp',capacity:2,phase:'playing',startedAt:Date.now()-65000,players:2,joinable:false,seats:[{initial:'A',online:true,stats:{wins:3,losses:2,minutes:7}},{initial:'B',online:true,stats:{wins:5,losses:1,minutes:8}}]})]);
  const m=await mount(owners.DirectoryRoomRows,{snapshot:f.service.getSnapshot(),service:f.service},{locale:'zh-CN'});
  assert.equal(n('.lobby-join').getAttribute('aria-label'),t('zh-CN','multiplayer.joinSpectator')+' 東方花映塚 #1234');
  assert.equal(env.document.querySelector('.lobby-room-subtitle'),null);
  assert.equal(n('.book-room-score-value').textContent,'3 : 5');
  assert.equal(n('.book-room-score').getAttribute('aria-label'),`${t('zh-CN','th09.score')} 3 : 5`);
  assert.equal(n('.room-elapsed').textContent,t('zh-CN','room.elapsedTime',{time:'1:05'}));
  assert.equal(env.document.querySelector('.lobby-difficulty'),null);
  assert.equal(all('.lobby-room-row button').length,1);
  assert.equal(n('.lobby-join').textContent,t('zh-CN','multiplayer.spectate'));
  await click('.lobby-join');
  assert.equal(owners.decodeRoomInvite(new URL(f.navigations[0].url).searchParams.get('j')).s,true);
  await m.unmount();
});

test('TH01 directory marks ball counts other than two as special',async()=>{
  const f=await fixture({selectedProduct:'th01mp',locale:'zh-CN',host:{games:['th01']}}).live([room({product:'th01mp',ballCount:6})]);
  await mount(owners.DirectoryRoomRows,{snapshot:f.service.getSnapshot(),service:f.service},{locale:'zh-CN'});
  assert.equal(n('.lobby-room-rules').textContent,'6 球');
});


test('TH02 rooms mark disabled focus as a special rule',async()=>{
  const f=await fixture({selectedProduct:'th02mp',locale:'zh-CN',host:{games:['th02']}}).live([room({product:'th02mp',disableFocus:true})]);
  const m=await mount(owners.DirectoryRoomRows,{snapshot:f.service.getSnapshot(),service:f.service},{locale:'zh-CN'});
  assert.equal(n('.lobby-room-rules').textContent,t('zh-CN','room.th02SpecialFocus'));
  await f.receive([room({product:'th02mp',disableFocus:false})]);await m.update({snapshot:f.service.getSnapshot()});
  assert.equal(n('.lobby-room-rules').textContent,t('zh-CN','directory.regularRules'));
});

test('TH02 rooms mark disabled rapid fire as a special rule',async()=>{
  const f=await fixture({selectedProduct:'th02mp',locale:'zh-CN',host:{games:['th02']}}).live([room({product:'th02mp',rapidFire:false})]);
  const m=await mount(owners.DirectoryRoomRows,{snapshot:f.service.getSnapshot(),service:f.service,assetUrl},{locale:'zh-CN'});
  assert.equal(n('.lobby-room-rules').textContent,'禁用连射');
  await f.receive([room({product:'th02mp',rapidFire:true})]);await m.update({snapshot:f.service.getSnapshot()});
  assert.equal(n('.lobby-room-rules').textContent,t('zh-CN','directory.regularRules'));
});


test('Zero spectators only hides the count, including when the last viewer leaves', async () => {
  const playing = room({phase:'playing', joinable:false, spectatable:true, startedAt:Date.now() - 60_000});
  const f = await fixture().live([playing]);
  await mountLobby(f);
  for (const view of ['list', 'mixed', 'grouped']) {
    await click(`button[data-view="${view}"]`);
    for (const spectators of [0, 1, 7, 0]) {
      await f.receive([{...playing, spectators}]);
      const counts = all('.lobby-room-watchers');
      assert.equal(counts.length, spectators ? 1 : 0);
      if (spectators) assert.equal(counts[0].getAttribute('aria-label'), t('en','th09.spectatorCount',{count:spectators}));
      assert.ok(n('.lobby-room-duration').textContent);
      assert.equal(n('.lobby-join[data-entry="spectate"]').disabled, false);
    }
  }
});

test('List ticket puts the room code, audience and clock after the game title, and only the stub enters the room', async () => {
  const f = await fixture().live([room({createdAt: Date.now() - 64000, spectators: 7,
    listeningTrack: {name:'Theme', artist:'Composer'}, disableCheatMovement:true, challengeMode:true})]);
  await mountLobby(f);
  assert.equal(n('.pass-heading .directory-work-heading').nextElementSibling, n('.pass-details'));
  assert.equal(n('.pass-details').firstElementChild, n('.lobby-room-code'));
  assert.equal(n('.lobby-room-code').nextElementSibling, n('.lobby-room-watchers'));
  assert.ok(n('.room-pass .lobby-room-state[data-state="recruiting"]').classList.contains('sr-only'));
  assert.equal(n('.pass-details .lobby-room-watchers').textContent, '7');
  assert.match(n('.pass-details [role=timer]').textContent, /^1:\d{2}$/);
  assert.equal(n('.pass-work .lobby-room-music').textContent, 'Theme - Composer');
  assert.equal(all('.pass-work .lobby-room-rules > span').length, 2);
  await click('.room-pass .lobby-seat');
  await click('.room-pass .lobby-room-code');
  await click('.pass-details .lobby-room-watchers');
  assert.equal(f.navigations.length, 0);
  await click('.room-pass .pass-stub');
  assert.equal(f.navigations.length, 1);
});

test('Directory gameplay flags stay with the room heading and regular rooms name their rules', async () => {
  const f=await fixture({locale:'zh-CN'}).live([room({disableCheatMovement:true,challengeMode:true})]);
  const {m}=await mountLobby(f,{}, {locale:'zh-CN'});
  assert.equal(n('.lobby-room-rules').parentElement,n('.pass-work h3'));
  assert.equal(n('.lobby-party').nextElementSibling,n('.pass-stub'));
  assert.equal(n('.lobby-difficulty').dataset.difficulty,'normal');
  assert.ok(n('.lobby-room-rules').textContent.includes(t('zh-CN','lobby.noCheat')));
  assert.ok(n('.lobby-room-rules').textContent.includes(t('zh-CN','room.challengeMode')));
  await f.receive([room()]);
  assert.deepEqual([...n('.lobby-room-rules').children].map(node=>node.textContent),[t('zh-CN','directory.regularRules')]);
  assert.equal(n('.lobby-room-rules').firstElementChild.classList.contains('lobby-room-rules-standard'),true);
});
test('room names replace the regular label and keep special gameplay rules visible', async () => {
  const f = await fixture({locale:'zh-CN'}).live([
    room({roomName:'初见练习'}),
    room({code:'4321',challengeMode:true,roomName:'避弹练习'}),
  ]);
  await mountLobby(f,{}, {locale:'zh-CN'});
  const standard = n('[data-key="th06mp-1234"] h3');
  assert.equal(standard.querySelector('.lobby-room-rules'),null);
  assert.equal(n('.lobby-room-name[data-custom]', standard).textContent,'初见练习');
  const labels = heading => [...heading.querySelectorAll('.lobby-difficulty, .lobby-room-name, .lobby-room-code')].map(e => e.textContent);
  assert.deepEqual(labels(standard), ['Normal', '初见练习']);
  assert.equal(n('[data-key="th06mp-1234"] .pass-heading .lobby-room-code').textContent, '#1234');
  const custom = n('[data-key="th06mp-4321"] h3');
  assert.match(custom.textContent,/挑战/);
  assert.equal(n('.lobby-room-name',custom).textContent,'避弹练习');
  assert.deepEqual(labels(custom), ['Normal', '避弹练习']);
  assert.equal(n('[data-key="th06mp-4321"] .pass-heading .lobby-room-code').textContent, '#4321');
  await f.receive([room({roomName:'字'.repeat(11)})]);
  assert.equal(n('[data-key="th06mp-1234"] .lobby-room-rules').textContent,'常规');
  assert.equal(env.document.querySelector('[data-key="th06mp-1234"] h3 .lobby-room-name'),null);
});


test('facet counts match an independent filter for every option', () => {
  const {countDirectoryRoomFacets, filterDirectoryRooms, directoryRoomStatuses, directoryRoomModes, directoryRoomDifficulties, directoryRoomCapacities} = owners;
  const rooms = [
    room({players:0}), room({players:1, difficulty:3}),
    room({phase:'lobby', players:3, capacity:3}), room({phase:'playing', players:2, capacity:2}),
    room({product:'th09mp', capacity:2}), room({product:'th19mp', difficulty:0, capacity:2}),
  ];
  const options = {status:directoryRoomStatuses, mode:directoryRoomModes, difficulty:directoryRoomDifficulties, capacity:directoryRoomCapacities};
  const defaults = owners.defaultDirectoryRoomFilters;
  for (const filters of [defaults, {...defaults,status:['open','spectate'],mode:['pve'],difficulty:['Normal','Lunatic'],capacity:[2]},
    {...defaults,status:['waiting'],mode:['pvp'],capacity:[2,3]}]) {
    const counts = countDirectoryRoomFacets(rooms, filters);
    for (const [facet, values] of Object.entries(options)) {
      assert.equal(counts[facet].total, filterDirectoryRooms(rooms,{...filters,[facet]:[]}).length, `${facet}: all`);
      for (const value of values) assert.equal(counts[facet].options.get(value) ?? 0,
        filterDirectoryRooms(rooms,{...filters,[facet]:[value]}).length, `${facet}: ${value}`);
    }
  }
});

test('the room capacity facet offers two and three seats regardless of occupancy', async () => {
  const [seat, anotherSeat] = room().seats;
  const two = room({code:'1111', capacity:2, seats:[seat, null]});
  const three = room({code:'2222', capacity:3, seats:[seat, null, null]});
  const f = await fixture({selectedProduct:''}).live([two, three]);
  await mountLobby(f);
  const facet = '[data-room-facet="capacity"]';
  const option = value => `${facet}[data-room-value="${value}"]`;
  const counts = () => all(`${facet} .book-room-filter-count`).map(node => node.textContent);
  const visible = () => all('.lobby-room-row').map(node => node.dataset.key);
  await click('.book-room-filter-trigger');
  assert.deepEqual(all(facet).map(node => node.dataset.roomValue), ['all', '2', '3']);
  assert.deepEqual(counts(), ['2', '1', '1']);
  await click(option(3));
  assert.deepEqual(visible(), ['th06mp-2222']);
  await f.receive([{...two, seats:[seat, anotherSeat]}, {...three, seats:[seat, anotherSeat, null]}]);
  assert.deepEqual(counts(), ['2', '1', '1']);
  assert.deepEqual(visible(), ['th06mp-2222']);
  await click(option(2));
  assert.deepEqual(visible(), ['th06mp-2222', 'th06mp-1111'], 'Open three-seat room precedes the full two-seat room');
  await click(option(3));
  assert.deepEqual(visible(), ['th06mp-1111']);
});

test('room filters combine checked options per facet and update with the live directory', async () => {
  const fullSeats = [...room().seats.slice(0, 2), {initial: 'S', online: true, ready: false, controlMode: 'normal'}];
  const rooms = [room({code: '1111'}), room({code: '2222', difficulty: 3, players: 3, seats: fullSeats}), room({code: '3333', phase: 'playing', players: 3, seats: fullSeats}), room({code: '4444', joinable: false})];
  const f = await fixture({selectedProduct: ''}).live(rooms);
  await mountLobby(f);
  const keys = () => all('.lobby-room-row').map(n => n.dataset.key);
  const option = (id, facet = 'status') => `[data-room-facet="${facet}"][data-room-value="${id}"]`;
  const filter = async (id, facet) => {
    const trigger = '.book-room-filter-trigger';
    if (n(trigger).getAttribute('aria-expanded') === 'false') await click(trigger);
    assert.equal(n('.book-room-filter-popup').getAttribute('role'), 'dialog');
    assert.equal(n(option(id, facet)).getAttribute('role'), 'checkbox');
    await click(option(id, facet));
    assert.equal(n(trigger).getAttribute('aria-expanded'),'true','The dialog stays open for more selections');
    await React.act(async()=>new Promise(resolve=>env.window.requestAnimationFrame(()=>env.window.requestAnimationFrame(resolve))));
  };
  assert.equal(keys().length, 4);
  await filter('open');
  assert.deepEqual(keys(), ['th06mp-1111']);
  await filter('waiting');
  assert.deepEqual(keys(), ['th06mp-1111', 'th06mp-2222', 'th06mp-4444']);
  assert.equal(n(option('open')).getAttribute('aria-checked'), 'true');
  assert.equal(n(option('waiting')).getAttribute('aria-checked'), 'true');
  await filter('open');
  await filter('waiting');
  await filter('spectate');
  assert.deepEqual(keys(), ['th06mp-2222', 'th06mp-3333']);
  await filter('3', 'capacity');
  assert.deepEqual(keys(), ['th06mp-2222', 'th06mp-3333']);
  await filter('Lunatic', 'difficulty');
  assert.deepEqual(keys(), ['th06mp-2222']);
  await filter('Normal', 'difficulty');
  assert.deepEqual(keys(), ['th06mp-2222', 'th06mp-3333']);
  await filter('Normal', 'difficulty');
  assert.equal(n('#roomCount').textContent, t('en', 'lobby.roomCount', {count:1}));
  await filter('all', 'difficulty');
  await filter('all', 'capacity');
  await filter('all');
  await filter('open');
  await f.receive(rooms.slice(1));
  assert.equal(all('.lobby-room-exiting').length,1);
  assert.equal(n('.lobby-room-exiting').getAttribute('aria-hidden'),'true');
  await React.act(async()=>{await new Promise(resolve=>setTimeout(resolve,270));});
  assert.equal(keys().length, 0);
  assert.equal(n('#emptyTitle').textContent, 'No matching rooms');
  await filter('Lunatic', 'difficulty');
  await filter('3', 'capacity');
  await click('#emptyAction');
  if (n('.book-room-filter-trigger').getAttribute('aria-expanded') === 'false') await click('.book-room-filter-trigger');
  for (const facet of ['status', 'mode', 'difficulty', 'capacity']) assert.equal(n(option('all', facet)).getAttribute('aria-checked'), 'true');
  assert.equal(keys().length, 3);
  assert.equal(f.navigations.length, 0, 'filtering never enters a room');
});

test('PvP includes versus and fighting; PvE includes the remaining works', async () => {
  const games = ['th01', 'th03', 'th06', 'th075', 'th09', 'th19'];
  const f = await fixture({selectedProduct:'', host:{games}}).live(games.map(game =>
    room({product:`${game}mp`, capacity:game === 'th06' ? 3 : 2})));
  await mountLobby(f);
  const visible = () => all('.lobby-room-row').map(row => row.dataset.key.split('-')[0]).sort();
  const mode = name => click(`[data-room-facet="mode"][data-room-value="${name}"]`);
  await click('.book-room-filter-trigger');
  await mode('pvp');
  assert.deepEqual(visible(), ['th03mp', 'th075mp', 'th09mp', 'th19mp']);
  await mode('pve');
  assert.deepEqual(visible(), games.map(game => `${game}mp`).sort());
  await mode('pvp');
  assert.deepEqual(visible(), ['th01mp', 'th06mp']);
  await mode('all');
  assert.deepEqual(visible(), games.map(game => `${game}mp`).sort());
});
