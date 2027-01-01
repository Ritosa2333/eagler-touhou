import {authoredSourcesPlugin} from './authored-sources.mjs';
/** Production BrowserLauncher and BrowserSession with synthetic DOM, routing,
 * Runtime messages, network and storage edges.
 */
import {test, beforeAll as before, afterAll as after, afterEach} from 'vitest';
import assert from 'node:assert/strict';
import {windowsScoreFile} from '../fixtures/windows-score-file.mjs';
import {readUiHistoryText} from '../support/ui-history.mjs';
import {execFileSync} from 'node:child_process';
import {runInNewContext} from 'node:vm';
import {mkdir, mkdtemp, readFile, rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {build, transformSync} from 'esbuild';
import {IDBFactory, IDBKeyRange} from 'fake-indexeddb';
import {Blob as NativeBlob, File as NativeFile, resolveObjectURL} from 'node:buffer';
import {createHash} from 'node:crypto';
import {zipSync, unzipSync, strToU8} from 'fflate';
import {installMountedDom} from './mounted-dom-environment.mjs';
import {PRODUCT_GAMES, multiplayerInputTimingPolicy} from '../../../common/contracts/product-catalog.mjs';

const multiplayerGames = Object.keys(PRODUCT_GAMES).filter(game => PRODUCT_GAMES[game].multiplayer);
const spectatorGames = multiplayerGames.filter(game => PRODUCT_GAMES[game].multiplayer.spectator);

const project = fileURLToPath(new URL('../../', import.meta.url));
let env, work, api, React, createRoot, hydrateRoot, renderToString, createMemoryRouter, createBrowserRouter, RouterProvider, mounted;
const originals = new Map(), nativeWindows = new WeakMap();
const originalWarn = console.warn;
function expose(key, value) {
  if (!originals.has(key)) originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, {configurable: true, writable: true, value});
}
before(async () => {
  env = installMountedDom();
  console.warn = (...args) => {mounted?.warnings.push({message: args.map(String).join(' '), stack: new Error().stack}); originalWarn(...args);};
  expose('location', env.window.location); expose('screen', env.window.screen); expose('Blob', NativeBlob); expose('File', NativeFile);
  Object.defineProperty(env.window.navigator, 'maxTouchPoints', {configurable: true, value: 0});
  env.window.HTMLImageElement.prototype.decode = async function () {};
  // Canvas pixels are covered by the browser audit; this fixture checks route lifetimes.
  env.window.HTMLCanvasElement.prototype.getContext = () => ({save(){},restore(){},fillRect(){},beginPath(){},lineTo(){},stroke(){},fillText(){},arc(){},fill(){},moveTo(){},clearRect(){},scale(){}});
  Object.defineProperty(env.document,'fonts',{configurable:true,value:{ready:Promise.resolve(),load:async()=>[],check:()=>true}});
  env.window.HTMLElement.prototype.scrollIntoView = function () {};
  env.window.scrollTo = options => mounted?.scrolls.push(options);
  const anchorClick = env.window.HTMLAnchorElement.prototype.click;
  env.window.HTMLAnchorElement.prototype.click = function () {if (this.download) {mounted.downloads.push({name: this.download, url: this.href}); return;} anchorClick.call(this);};
  env.window.HTMLElement.prototype.requestFullscreen = async function () {
    mounted.order.push('fullscreen-enter'); mounted.fullscreen = this;
    env.document.dispatchEvent(new env.window.Event('fullscreenchange'));
    if (mounted.fullscreenReady) await mounted.fullscreenReady;
  };
  Object.defineProperty(env.document, 'fullscreenElement', {configurable: true, get: () => mounted?.fullscreen ?? null});
  env.document.exitFullscreen = async () => {mounted.order.push('fullscreen-exit'); mounted.fullscreen = null; env.document.dispatchEvent(new env.window.Event('fullscreenchange'));};
  Object.defineProperty(env.window.HTMLIFrameElement.prototype, 'contentWindow', {configurable: true, get() {
    if (!nativeWindows.has(this)) nativeWindows.set(this, createNativeEndpoint(this));
    return nativeWindows.get(this);
  }});
  React = await import('react'); ({createRoot, hydrateRoot} = await import('react-dom/client')); ({renderToString} = await import('react-dom/server'));
  ({createMemoryRouter, createBrowserRouter, RouterProvider} = await import('react-router'));
  await mkdir(resolve(project, '.cache'), {recursive: true});
  work = await mkdtemp(resolve(process.env.EAGLER_TEST_OUTPUT_DIR || project, '.cache/react-main-browser-session-'));
  const outfile = resolve(work, 'actual-browser-entry.mjs');
  await build({absWorkingDir: project, stdin: {resolveDir: project, loader: 'ts', contents: `
    export {readLocalSaveFiles,readLocalManagedFiles} from './app/services/local-save-storage.ts';
    export {CloudSaves} from './app/components/launcher/CloudSaves.tsx';
    export {BrowserLauncher} from './app/BrowserLauncher.tsx';
    export {GameInstallShortcut} from './app/components/launcher/GameInstallProgress.tsx';
    export {createGameDownloads} from './app/models/game-downloads.ts';
    export {prepareLoadingActivity} from './app/ui/loading-activity.tsx';
    export {getTestSession} from 'captured-browser-session';
    export {getSettingsRenderCount} from 'captured-settings-render';
    export {getAcquisitionOptions} from 'captured-acquisition';
    export {setPackageReadGate} from 'gated-package-read';
    export {setPackageReadGate as setMetadataReadGate} from 'gated-metadata-read';
    export {setCloudSavesEnabled} from 'cloud-sync-release-features';
    export {setAccountSessionResult, setAccountRequest, setBookStatisticsEnabled} from 'captured-account-client';
    export {accountSession as testAccountSession} from './app/services/account-session.ts';
    export {validateSiteManifest} from './src/contracts/site-manifest.mts';
    export {canonicalRuntimePayload, runtimeGenerationEntry, RUNTIME_MANIFEST_FILE, RUNTIME_MANIFEST_SCHEMA} from './src/contracts/runtime-generations.mts';
    export {th075ResourcePackage} from './package/th075-resources.mjs';
    export {RESOURCE_SCHEMA} from './lib/contracts/th075-content.mjs';
    export {PRODUCT_GAMES, multiplayerConfigForProduct} from './src/contracts/product-catalog.mts';
    export {encodeRoomInvite} from './src/launcher/room-invite.mts';
    export {validateReleaseCatalog} from './src/contracts/release-catalog.mts';
    export {readCurrentPackageGeneration, readPackageObject, retainPackageGeneration} from './package/package-store.mjs';
    export {parsePackageZip} from './package/package-zip.mjs';
    export {installParsedPackageZip} from './package/package-installer.mjs';
    export {resolveRoomInvite} from './src/launcher/route-state.mts';
    export {translate} from './app/i18n';
    export {acquireProductSaveLock} from './app/services/save-lock';
    export {reserveSaveWriter, runtimeSaveKey} from './app/services/runtime-save';
    export {gamePreferenceStorageKey, languagePreferenceStorageKey, sharedTouchPreferenceStorageKey} from './src/launcher/game-preferences.mts';
    export {multiplayerReplayAutoSaveStorageKey} from './src/launcher/multiplayer-preferences.mts';
    export {createGameSettingsModel} from './app/models/game-settings.ts';
    export {touchLayoutStorageKey} from './src/launcher/touch-layout-model.mts';
    export {RUNTIME_EPOCH_QUERY_PARAMETER} from './src/contracts/runtime-protocol.mts';
  `}, outfile, bundle: true, platform: 'node', format: 'esm', jsx: 'automatic', packages: 'external', logLevel: 'silent',
    // Synthetic DOM verifies lifecycle, not CSS asset loading/rendering.
    loader: {'.css': 'empty'},
    plugins: [{name: 'native-acquisition-scheduling', setup(ctx) {
      // Test-only references and a storage-read scheduling edge. Both wrappers
      // delegate to the authored owners; no preparation/queue policy is replaced.
      ctx.onResolve({filter: /^(captured-browser-session|gated-package-read|gated-metadata-read|captured-acquisition|captured-account-client|cloud-sync-release-features|book-statistics-release-features)$/}, args => ({path: args.path, namespace: 'session-edge'}));
      ctx.onResolve({filter: /release-features$/}, args => {
        const importer = args.importer.replaceAll('\\', '/');
        const path = importer.endsWith('/app/session/browser-session.ts') ? 'cloud-sync-release-features'
          : importer.endsWith('/BookGameStatistics.tsx') ? 'book-statistics-release-features' : undefined;
        return path ? {path, namespace:'session-edge'} : undefined;
      });
      ctx.onResolve({filter: /account-client$/}, args => /\/(account-session\.ts|cloud-save-sync\.ts|cloud-saves\.ts|browser-session\.ts|CompetitionReplayArchive\.tsx|DuelReplayGroup\.tsx)$/.test(args.importer.replaceAll('\\', '/')) ? {path:'captured-account-client',namespace:'session-edge'} : undefined);
      ctx.onResolve({filter: /session\/browser-session$/}, args => args.importer.replaceAll('\\', '/').endsWith('/app/BrowserLauncher.tsx') ? {path: 'captured-browser-session', namespace: 'session-edge'} : undefined);
      ctx.onResolve({filter: /package-store\.mjs$/}, args => args.importer.replaceAll('\\', '/').endsWith('/app/services/package-acquisition.ts') ? {path: 'gated-package-read', namespace: 'session-edge'} : undefined);
      ctx.onResolve({filter: /package-store\.mjs$/}, args => /\/app\/services\/(metadata|local-package-maintenance)\.ts$/.test(args.importer.replaceAll('\\', '/')) ? {path: 'gated-metadata-read', namespace: 'session-edge'} : undefined);
      ctx.onResolve({filter: /services\/app-shell$/}, args => args.importer.endsWith('browser-session.ts') ? {path:'captured-site-reload', namespace:'session-edge'} : undefined);
      ctx.onResolve({filter: /services\/package-acquisition$/}, args => args.importer.replaceAll('\\', '/').endsWith('/app/session/browser-session.ts') ? {path:'captured-acquisition', namespace:'session-edge'} : undefined);
      ctx.onLoad({filter: /.*/, namespace: 'session-edge'}, args => ({loader: 'ts', resolveDir: project, contents: args.path === 'captured-browser-session' ? `
        import {createBrowserSession as create} from './app/session/browser-session.ts';
        let session; export const getTestSession = () => session;
        export function createBrowserSession(options) {return session = create(options);}
      ` : args.path === 'captured-site-reload' ? `
        import {createAppShellService as create} from './app/services/app-shell.ts';
        export function createAppShellService(options) {
          return create({...options, reload: window.captureSiteReload ?? options.reload});
        }
      ` : args.path === 'captured-account-client' ? `
        let sessionResult=new Error('account service offline');
        let accountRequestHandler;
        export let bookStatisticsEnabled=false;
        export function setBookStatisticsEnabled(value){bookStatisticsEnabled=value;}
        export function setAccountSessionResult(value){sessionResult=value;}
        export function setAccountRequest(value){accountRequestHandler=value;}
        export async function accountRequest(path, body, options){
          if(path!=='auth/get-session'){
            if(accountRequestHandler) return accountRequestHandler(path, options, body);
            throw Error('Unexpected account request '+path);
          }
          if(sessionResult instanceof Error)throw sessionResult;
          return sessionResult;
        }
        export function cancelAccountRequests(){}
        export class AccountRequestError extends Error {constructor(code,status){super(code);this.name='AccountRequestError';this.status=status;}}
      ` : args.path === 'captured-acquisition' ? `
        import {createPackageAcquisition as create} from './app/services/package-acquisition.ts';
        let options; export const getAcquisitionOptions = () => options;
        export function createPackageAcquisition(value) {options = value; return create(value);}
      ` : args.path === 'cloud-sync-release-features' ? `
        export let accountsEnabled = false;
        export function setCloudSavesEnabled(value) {accountsEnabled = value;}
      ` : args.path === 'book-statistics-release-features' ? `
        export {bookStatisticsEnabled as accountsEnabled} from 'captured-account-client';
      ` : `
        import {readCurrentPackageGeneration as readCurrent, readPackageObject} from './package/package-store.mjs';
        export {readPackageObject};
          export {packageObjectMatches, reuseVerifiedPackageObjects, garbageCollectPackageStore} from './package/package-store.mjs';
        let gate; export function setPackageReadGate(value) {gate = value;}
        export function readCurrentPackageGeneration(...args) {
          const wait = gate?.(args[0], args[1]?.gameVersion);
          return wait ? Promise.resolve(wait).then(() => readCurrent(...args)) : readCurrent(...args);
        }
      `}));
    }}, {name: 'settings-render-observer', setup(ctx) {
      ctx.onResolve({filter: /captured-settings-render$|components\/settings\/SettingsBody$/}, args =>
        args.path === 'captured-settings-render' || args.importer.replaceAll('\\', '/').endsWith('/app/LauncherApplication.tsx')
          ? {path: 'settings', namespace: 'settings-render-observer'} : undefined);
      ctx.onLoad({filter: /.*/, namespace: 'settings-render-observer'}, () => ({loader:'ts',resolveDir:project,contents:`
        import {createElement} from 'react';
        import {SettingsBody as ActualSettingsBody} from './app/components/settings/SettingsBody.tsx';
        let renders=0;
        export const getSettingsRenderCount=()=>renders;
        export function SettingsBody(props){renders++;return createElement(ActualSettingsBody,props);}
      `}));
    }}, authoredSourcesPlugin(project)],
  });
  api = await import(pathToFileURL(outfile).href);
});
afterEach(async () => {
  api?.setPackageReadGate(null);
  api?.setMetadataReadGate(null);
  api?.setCloudSavesEnabled(false);
  api?.setBookStatisticsEnabled(false);
  api?.setAccountRequest(undefined);
  api?.setAccountSessionResult(new Error('account service offline'));
  if (mounted?.root) {
    const current = mounted;
    await React.act(async () => {
      current.root.unmount(); current.releaseHost?.(); current.releaseFirstUse?.();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    current.router.dispose();
    assert.equal(env.document.querySelectorAll('#gameFrame').length, 0);
    assert.equal(env.window.__eaglerPrepareManagedRuntimeDataV1, undefined, 'unmounted actual session releases its sole managed DATA host callback');
    assert.deepEqual(env.errors, [], 'actual BrowserLauncher emits no uncaught DOM/React errors');
  }
  mounted = null; env.document.body.replaceChildren();
});
after(async () => {
  console.warn = originalWarn;
  for (const [key, descriptor] of originals) {if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];}
  env?.close(); if (work) await rm(work, {recursive: true, force: true});
});
class MemoryStorage {
  values = new Map(); writes = []; removals = []; blocked = false;
  getItem(key) {return this.values.get(key) ?? null;}
  setItem(key, value) {this.writes.push([key, String(value)]); if (this.blocked) throw new Error('Synthetic blocked storage'); this.values.set(key, String(value));}
  removeItem(key) {this.removals.push(key); if (this.blocked) throw new Error('Synthetic blocked storage'); this.values.delete(key);}
}
/** Native transport edge only. The actual room owner parses/normalizes every
 * message and owns membership, preparation, persistence and leave semantics. */
function installSocketBoundary(enabled, directoryTransport = false) {
  class Socket extends env.window.EventTarget {
    readyState = 0; sent = []; closes = [];
    constructor(url) {
      super(); this.url = String(url);
      assert.equal(enabled, true, 'Unexpected WebSocket construction in this fixture');
      const target = new URL(this.url);
      assert.equal(target.hostname, 'relay.invalid'); assert.ok(target.searchParams.get('lobby') || directoryTransport && target.searchParams.get('directory') === '1', 'only the opted-in actual room/directory transport is accepted');
      mounted.sockets.push(this);
    }
    open() {this.readyState = 1; this.dispatchEvent(new env.window.Event('open'));}
    message(value) {this.dispatchEvent(new env.window.MessageEvent('message', {data: JSON.stringify(value)}));}
    send(value) {assert.equal(this.readyState, 1); this.sent.push(JSON.parse(value));}
    close(code = 1000, reason = '') {this.closes.push({code, reason}); this.readyState = 3; this.dispatchEvent(new env.window.CloseEvent('close', {code, reason}));}
  }
  env.window.WebSocket = Socket; expose('WebSocket', Socket);
}
function createNativeEndpoint(frame) {
  const owner = mounted, native = new env.window.EventTarget();
  native.HTMLIFrameElement = env.window.HTMLIFrameElement;
  native.document = env.document.implementation.createHTMLDocument('Synthetic native Runtime');
  native.focus = () => owner.order.push('native-focus');
  native.Module = {}; native.FS = {mkdirTree() {}, writeFile(path, bytes) {owner.nativeWrites.push({path, bytes: [...bytes]});}};
  native.location = {href: 'about:blank', replace(url) {
    owner.order.push(url === 'about:blank' ? 'native-retired' : 'native-navigation');
    owner.navigations.push(url); this.href = url;
    native.document = env.document.implementation.createHTMLDocument('Synthetic native Runtime');
    if (url !== 'about:blank') {
      const parsed = new URL(url), parts = parsed.pathname.split('/');
      const game = Object.keys(PRODUCT_GAMES).find(id => parts.some(part => [id, id + 'mp', id + '.html'].includes(part)));
      assert.ok(game, `Unknown fixture Runtime: ${parsed.pathname}`);
      native.envelope = {protocol: 'eagler-touhou/1', game, epoch: Number(parsed.searchParams.get(api.RUNTIME_EPOCH_QUERY_PARAMETER))};
      if (owner.autoReady) queueMicrotask(async () => {
        if (parsed.searchParams.get('managedData') === '1') {
          const managed = parsed.searchParams.get('managedPackage') === '1';
          const data = await env.window.__eaglerPrepareManagedRuntimeDataV1({game: native.envelope.game, generation: parsed.searchParams.get('gameGeneration'), epoch: native.envelope.epoch,
            ...(managed ? {packageVersion: 'th128-dat-ogg/1'} : {}),
            ...(game === 'th075' ? {th075Resources: 1} : {})});
          const bytes = game === 'th075' ? await data.th075Resources.read('/music/catalog.bin') : new Uint8Array(data.buffer);
          owner.dataReads.push([...bytes]);
          if (managed) owner.th128MusicRead = [...new Uint8Array((await data.managedPackage.readFile('music-00')).buffer)];
        }
        native.emit('ready');
      });
    }
  }};
  const setAttribute = frame.setAttribute.bind(frame), removeAttribute = frame.removeAttribute.bind(frame);
  frame.setAttribute = (name, value) => {if (name === 'src') native.location.replace(value); else setAttribute(name, value);};
  frame.removeAttribute = name => {if (name === 'src') native.location.replace('about:blank'); else removeAttribute(name);};
  native.emit = (event, extra = {}) => {
    const message = new env.window.Event('message');
    Object.defineProperties(message, {origin: {value: env.window.location.origin}, source: {value: native}, data: {value: {...native.envelope, event,
      ...(event === 'ready' ? {...(owner.nativeRoomPreview === 'preview-only' ? {} : {roomReturn:true}),
        ...(owner.nativeRoomPreview ? {roomPreview:true} : {})}
        : event === 'first-frame' ? {launchSerial:native.launchSerial} : {}), ...extra}}});
    env.window.dispatchEvent(message);
  };
  native.respond = (message, values = {}) => {
    const event = new env.window.Event('message');
    Object.defineProperties(event, {origin: {value: env.window.location.origin}, source: {value: native}, data: {value: {protocol: message.protocol, game: message.game, epoch: message.epoch, request: message.request, ok: true, ...values}}});
    env.window.dispatchEvent(event);
  };
  native.postMessage = (message, target) => {
    assert.equal(target, env.window.location.origin);
    owner.outbound.push(message); owner.order.push(message.command);
    if (message.command === 'configure') native.options = message.options;
    if (message.command === 'launch') native.launchSerial = message.launchSerial;
    if (!message.request) return;
    if (message.command === 'sync' && owner.syncMode === 'hold') {owner.pendingSync.push(message); return;}
    if (message.command === 'write' && owner.writeMode === 'hold') {owner.pendingWrite.push(message); return;}
    if (message.command === 'prepare-room' && owner.holdRoomPreview) {owner.pendingRoomPreview = message; return;}
    if (message.command === 'configure' && message.options?.netplayMode === 'lan' && owner.holdRoomConfigure) {owner.pendingRoomConfigure = message; return;}
    if (message.command === 'list' && owner.holdImportedList && owner.storedFiles.size) {owner.pendingList.push(message); return;}
    if (message.command === 'write' && owner.writeMode !== 'fail') owner.storedFiles.set(message.path, [...message.bytes]);
    if (message.command === 'remove') owner.storedFiles.delete(message.path);
    const response = message.command === 'configure' && owner.failConfigure ? {ok: false, error: 'Synthetic native configure failure'}
      : message.command === 'sync' && owner.syncMode === 'fail' ? {ok: false, error: 'Synthetic native sync failure'}
      : message.command === 'write' && owner.writeMode === 'fail' ? {ok: false, error: 'Synthetic native write failure'}
      : message.command === 'read' ? {bytes: owner.corruptRead ? [255] : owner.storedFiles.get(message.path) ?? [3, 4, 5]}
      : message.command === 'list' ? {files: [...owner.storedFiles].map(([path, bytes]) => ({path, size: bytes.length}))}
      : message.command === 'return-room' || message.command === 'prepare-room' ? {presented:true} : {};
    queueMicrotask(() => {native.respond(message, response);if(message.command==='launch'&&native.options?.replayViewer&&!owner.holdReplayFirstFrame)native.emit('first-frame');});
  };
  owner.native = native; owner.frame = frame; return native;
}
function siteManifest(mode = 'hosted') {
  const hash = createHash('sha256').update(new Uint8Array([1, 2, 3])).digest('hex');
  return {schema: 'eagler-touhou/site-manifest/1', protocol: 'eagler-touhou/1', profile: 'web-validation-test',
    shared: mode === 'import' ? {resourceMode: mode} : {resourceMode: mode, vanillaFont: 'msgothic.ttc', unicodeFont: 'unifont.otf'},
    games: {th06: {runtime: 'runtime/th06/th06.html', multiplayerRuntime: 'runtime/th06mp/th06.html',
      gameData: {path: 'th06.data', bytes: 3, sha256: hash, version: `sha256-${hash}`, layout: `sha256-${'b'.repeat(64)}`},
      ...(mode === 'import' ? {offlineCompatibility: {schema: 'eagler-touhou/offline-game-pack/1', runtimeCompatibility: {protocol: 'eagler-touhou/1', dataLayout: `sha256-${'b'.repeat(64)}`, versionSource: 'offline-pack'}, requiredShared: ['/msgothic.ttc', '/unifont.otf'], languages: {source: 'offline-pack', baseline: ['ja']}}} : {}),
      languages: [], languageOptions: [{id: 'ja', title: '日本語', pack: null}], music: {midi: {files: []}}}}};
}
// The direct preload path only accepts the historical TH06 container.
// Normal save tests instead install the current game package into IndexedDB.
function directTh06Host() {
  const host = siteManifest();
  const bytes = 8064942;
  const sha256 = createHash('sha256').update(new Uint8Array(bytes)).digest('hex');
  host.games.th06.gameData = {path:'th06.data', bytes, sha256, version:'sha256-' + sha256,
    layout:'sha256-76aa8caba0fe81153fb27d4f46ab2bbb37288526fc3507b98702687c949d6e00'};
  return host;
}
async function mountBrowser({initial = '/?game=th06&keep=a%20b', autoReady = true, nativeRoomPreview = false, strictMode = false, blockStorage = false, resourceMode = 'hosted', touchDevice = false, mobileDevice = false,
  hydrate = false, host = siteManifest(resourceMode), holdHost = false, holdFirstUse = false, seedStorage = () => {}, seedPackages = [], socketBoundary = false, directoryTransport = false, actualHistory = false, routeLoader, fetchBoundary = () => null, extra = null} = {}) {
  api.validateSiteManifest(host); api.validateReleaseCatalog({schema: 'eagler-touhou/release-catalog/1', games: {}});
  Object.defineProperty(env.window.navigator, 'maxTouchPoints', {configurable:true,value:touchDevice ? 2 : 0});
  Object.defineProperty(env.window.navigator, 'userAgentData', {configurable:true,value:{mobile:mobileDevice}});
  env.errors.length = 0; env.window.history.replaceState(null, '', initial);
  const storage = new MemoryStorage(), sessionStorage = new MemoryStorage();
  storage.values.set('eagler-touhou-first-use-notice-seen-v1', '1');
  storage.values.set('eagler-touhou-less-motion-v1', '1');
  storage.values.set('browser-warning-dismissed', '1');
  storage.values.set('eagler-touch-help-seen-v8', '1');
  storage.values.set(api.gamePreferenceStorageKey('th06'), JSON.stringify({music: 'none', options: {touchEnabled: false, thpracEnabled: false}}));
  seedStorage(storage, sessionStorage);
  storage.blocked = !!blockStorage;
  Object.defineProperty(env.window, 'localStorage', {configurable: true, get() {
    if (blockStorage === 'access' && storage.blocked) throw new DOMException('Storage disabled', 'SecurityError');
    return storage;
  }});
  expose('localStorage', storage);
  Object.defineProperty(env.window, 'sessionStorage', {configurable: true, value: sessionStorage}); expose('sessionStorage', sessionStorage);
  const idb = new IDBFactory(); expose('IDBKeyRange', IDBKeyRange); Object.defineProperty(env.window, 'IDBKeyRange', {configurable: true, value: IDBKeyRange}); Object.defineProperty(env.window, 'indexedDB', {configurable: true, value: idb}); expose('indexedDB', idb);
  for (const game of seedPackages) {
    const file = game instanceof NativeFile ? game : game === 'th075' ? await th075RoomPackage(host) :
      game === 'th128' ? th128MusicPackage(host) : importPackageFile(game);
    await api.installParsedPackageZip(await api.parsePackageZip(file));
  }
  installSocketBoundary(socketBoundary, directoryTransport);
  const fetches = [], order = [];
  let releaseHost;
  const hostReady = holdHost ? new Promise(resolve => {releaseHost = resolve;}) : Promise.resolve();
  let releaseFirstUse;
  const firstUseReady = holdFirstUse ? new Promise(resolve => {releaseFirstUse = resolve;}) : Promise.resolve();
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input), env.window.location.href); fetches.push({url: url.href, init});
    const handled = fetchBoundary(url, init); if (handled) return handled;
    if (url.pathname.endsWith('/site-manifest.json')) {
      // The document Launcher starts first; the independent directory request
      // can finish while its metadata response is still outstanding.
      if (holdHost !== 'launcher' || fetches.filter(item => new URL(item.url).pathname.endsWith('/site-manifest.json')).length === 1) await hostReady;
      return Response.json(host);
    }
    if (url.pathname.endsWith('/release-catalog.json')) return Response.json({schema: 'eagler-touhou/release-catalog/1', games: {}});
    if (url.pathname.endsWith('/content/FIRST_USE_NOTICE.html')) {await firstUseReady; return new Response(await readFile(resolve(project, 'public/content/FIRST_USE_NOTICE.html'), 'utf8'));}
    if (url.pathname.endsWith('/content/MULTIPLAYER.html')) return new Response(await readFile(resolve(project, 'public/content/MULTIPLAYER.html'), 'utf8'));
    throw new Error(`Unexpected fixture network ${url.pathname}`);
  };
  env.window.fetch = fetchImpl; expose('fetch', fetchImpl);
  // Original public/index.html bootstrap mark semantics; this fixture does not
  // emulate its critical-visual/preload rendering or emergency UI.
  const boot = {done: false, stage: 'fixture',
    mark(stage) {if (boot.done) return; boot.stage = String(stage || boot.stage);},
    ready() {boot.done = true; order.push('boot-ready');},
    fail() {assert.fail('Original bootstrap failure is unexpected');}};
  env.window.__eaglerBoot = boot;
  mounted = {storage, sessionStorage, sockets: [], scrolls: [], order, fetches, releaseHost, releaseFirstUse, autoReady, syncMode: 'auto', pendingSync: [], writeMode: 'auto', pendingWrite: [], pendingList: [], holdImportedList: false, storedFiles: new Map(), corruptRead: false, outbound: [], navigations: [], nativeWrites: [], dataReads: [], downloads: [], fullscreen: null, routeEvents: [], warnings: []};
  mounted.nativeRoomPreview = nativeRoomPreview;
  const element = React.createElement(React.Fragment, null, React.createElement(api.BrowserLauncher), extra);
  const routes = [{path: '*', element: strictMode ? React.createElement(React.StrictMode, null, element) : element}];
  // Opt-in address integration for actual directory→room navigation. The
  // production session reads window.location after a committed Router change.
  if (routeLoader) Object.assign(routes[0], {loader: routeLoader, HydrateFallback: () => null});
  const router = actualHistory ? createBrowserRouter(routes, {window: env.window})
    : createMemoryRouter(routes, {initialEntries: ['/?keep=a%20b', initial]});
  router.subscribe(state => mounted.routeEvents.push({action: state.historyAction, location: state.location}));
  const container = env.document.createElement('div'); env.document.body.append(container);
  const tree = React.createElement(RouterProvider, {router});
  let root;
  if (hydrate) {
    container.innerHTML = renderToString(tree);
    mounted.initialNodes = [...container.querySelectorAll('[id]')];
    assert.ok(container.querySelector('.book-game-link[data-game=th08]'), 'actual SSR entry retains original cards before hydration');
    assert.equal(container.querySelector('iframe'), null, 'initial presentation owns no Runtime');
    Object.assign(mounted, {router});
    await React.act(async () => {root = hydrateRoot(container, tree); mounted.root = root;});
  } else {
    root = createRoot(container); Object.assign(mounted, {root, router});
    await React.act(async () => {root.render(tree);});
  }
  await until(() => env.document.querySelector('#gameFrame') && (holdHost || (actualHistory && initial.startsWith('/lobby') ? api.getTestSession()?.directory.getSnapshot().initialized : mounted.order.includes('boot-ready'))), 'actual browser entry initialized');
  mounted.initialRouteCount = mounted.routeEvents.length;
  return mounted;
}
function node(selector) {const value = env.document.querySelector(selector); assert.ok(value, `Actual node missing: ${selector}`); return value;}
function playerOpen() {return env.document.querySelector('#player')?.getAttribute('aria-hidden') === 'false';}
function commands() {return mounted.outbound.map(value => value.command);}
function currentUrl() {const loc = mounted.router.state.location; return loc.pathname + loc.search + loc.hash;}
async function tick() {await React.act(async () => {await new Promise(resolve => setTimeout(resolve, 20));});}
async function until(predicate, message, timeoutMs = 2500) {const deadline = Date.now() + timeoutMs; while (!predicate() && Date.now() < deadline) await tick(); assert.ok(predicate(), `${message}; evidence=${JSON.stringify({url: currentUrl(), playerOpen: playerOpen(), routerState: mounted.router.state.location.state, order: mounted.order, fetches: mounted.fetches.map(x => x.url), status: env.document.querySelector('#status')?.textContent, startup: api.getTestSession()?.startupError.getSnapshot(), runtime: api.getTestSession()?.getRuntime()?.getSnapshot(), roomPreparation: api.getTestSession()?.room.service.getSnapshot().preparation, body: env.document.body.textContent.slice(-1600)})}`);}
async function click(selector) {await React.act(async () => {
  const element = node(selector);
  if (element.getAttribute('role') === 'tab' || (element.getAttribute('aria-haspopup') === 'menu' && element.hasAttribute('data-state'))) {
    element.dispatchEvent(new env.window.KeyboardEvent('keydown', {key: element.getAttribute('role') === 'tab' ? 'Enter' : 'ArrowDown', bubbles:true}));
  } else element.click();
}); await tick();}
async function openGameSettingsGroup(id) {
  const trigger = '#' + id + ' .options-group-head';
  if (node(trigger).getAttribute('aria-expanded') !== 'true') await click(trigger);
}
async function back() {await React.act(async () => {void mounted.router.navigate(-1);}); await tick();}
async function browserBack() {
  const before = mounted.router.state.location.key;
  await React.act(async () => {
    env.window.history.back();
    const deadline = Date.now() + 5000;
    while (mounted.router.state.location.key === before && Date.now() < deadline)
      await new Promise(resolve => setTimeout(resolve, 10));
  });
}
async function requestRuntimeStart() {
  const session = api.getTestSession();
  await React.act(async () => {void session.launch(session.settings.getSnapshot().context.productId).catch(session.reportError);});
  await tick();
}
async function openLaunchDecision() {
  const session = api.getTestSession();
  await until(() => !node('#launch').disabled && node('#launchText').textContent === api.translate(session.getSnapshot().locale, 'action.start'),
    'installed game is ready for Start');
  await click('#launch');
  await until(() => node('#decisionDialog').open, 'Start presents its input or music decision');
}
async function start({install = true} = {}) {
  if (install) {
    await until(() => !node('#launch').disabled, 'the selected game action is ready');
    const label = key => api.translate(api.getTestSession().getSnapshot().locale, key);
    if (node('#launchText').textContent === label('downloadTasks.acquire')) {
      await click('#launch');
      await until(() => node('#launchText').textContent === label('action.start') && !node('#launch').disabled,
        'the explicit installation commits before the separate Start action', 5000);
    }
    await click('#launch');
  } else {
    // Acquisition races enter the existing runtime owner independently of the install queue UI.
    await requestRuntimeStart();
  }
  await until(() => node('#decisionDialog').open, 'main no-music warning gates launch');
  assert.equal(playerOpen(), false, 'Player stays closed before original input/music confirmation');
  await click('#decisionConfirm');
}

test('music warning offers recommended settings and opens preparation when OGG is unavailable',async()=>{
  env.window.AudioContext=class {};
  try {
  await mountBrowser({seedPackages:['th06']});
  const session=api.getTestSession();
  await until(()=>node('#launchText').textContent===api.translate(session.getSnapshot().locale,'action.start')&&!node('#launch').disabled,'installed game is ready');
  await click('#launch');
  await until(()=>node('#decisionDialog').open,'music warning');
  assert.equal(node('#decisionSecondary').textContent,api.translate(session.getSnapshot().locale,'music.useRecommended'));
  assert.equal(node('#decisionDialog').dataset.variant,'music-recommendation');
  assert.equal(env.document.querySelector('.launch-actions-status'),null);
  assert.ok(node('#launch .loading-activity[data-wordmark-only]'));
  assert.equal(env.document.querySelector('#launch [data-loading-scene]'),null);
  await click('#decisionSecondary');
  await until(()=>!!session.getSnapshot().installationJob,'music preparation opens');
  assert.equal(session.getSnapshot().installationJob.music,true);
  assert.equal(session.getRuntime().getSnapshot().launched,false);
  } finally {delete env.window.AudioContext;}
});

for (const {game, touchDevice, rail} of [
  {game: 'th13', touchDevice: false, rail: true},
  {game: 'th06', touchDevice: false, rail: false},
  {game: 'th13', touchDevice: true, rail: false},
]) test(`TH13 desktop tool rail follows ${game}, touch=${touchDevice} and player lifetime`, async () => {
  const host = installedHost(game === 'th13' && !touchDevice ? ['th13', 'th06'] : [game]);
  host.shared.testBuild = true;
  const f = await mountBrowser({initial: `/?game=${game}`, host, touchDevice, seedPackages: Object.keys(host.games),
    seedStorage(storage) {
      storage.values.set(api.gamePreferenceStorageKey(game), JSON.stringify({music: 'none', options: {touchEnabled: false, thpracEnabled: false}}));
    }});
  assert.equal(node('#player').classList.contains('th13-desktop-tool-rail'), false);
  await start();
  await until(() => commands().includes('launch'), 'runtime launched');
  assert.equal(node('#player').classList.contains('th13-desktop-tool-rail'), rail);
  await React.act(async () => {f.native.emit('exit', {status: 'success'});});
  await until(() => !playerOpen(), 'player closes after runtime exit');
  assert.equal(node('#player').classList.contains('th13-desktop-tool-rail'), false);
  assert.equal(node('#player').style.getPropertyValue('--th13-rail-offset'), '');
  if (game === 'th13' && !touchDevice) {
    await click('.book-game-detail-back');
    await until(() => env.document.querySelector('.book-game-link[data-game="th06"]'), 'the detail returns to the library');
    await click('.book-game-link[data-game="th06"]');
    await start();
    await until(() => api.getTestSession().getRuntime()?.getSnapshot().game === 'th06', 'new game starts');
    // The game ID is visible while the new frame is still reading DATA.
    await until(() => api.getTestSession().getRuntime()?.getSnapshot().launched, 'TH06 acknowledges launch');
    assert.equal(f.outbound.findLast(message => message.command === 'launch')?.game, 'th06');
    assert.equal(node('#player').classList.contains('th13-desktop-tool-rail'), false);
  }
});

for (const exitScenario of ['success', 'error', 'error-on-exit', 'error-without-reason', 'success-with-error-code']) test(`actual BrowserLauncher: original warning, fullscreen, ready/configure/ACK launch and native ${exitScenario} Exit preserve one frame`, async () => {
  const exitStatus=exitScenario.startsWith('success')?'success':'error';
  const f = await mountBrowser({seedPackages: ['th06'], initial: '/en.html?game=th06&keep=a%20b'}), frame = node('#gameFrame'), before = currentUrl();
  await openGameSettingsGroup('mobileOptions');
  await start(); await until(() => commands().includes('launch'), 'actual Runtime issues launch');
  assert.equal(playerOpen(), true); assert.equal(node('#gameFrame'), frame); assert.equal(env.document.querySelectorAll('iframe').length, 1);
  assert.equal(currentUrl(), before, 'Start reuses the selected product entry');
  assert.ok(f.order.indexOf('fullscreen-enter') < f.order.indexOf('native-navigation'));
  assert.ok(f.order.indexOf('configure') < f.order.indexOf('launch'));
  const nativeDocument = f.native.document, source = f.native.location.href, locationKey = f.router.state.location.key, commandsBeforeEdit = commands();
  await React.act(async () => {node('#touchLayoutEdit').click();});
  assert.equal(node('#toastText').textContent, 'Exit the running game before editing the touch layout', 'main app7187/8711 and i18n317 keep the launched guard at the real Settings action');
  assert.equal(node('#status').textContent, 'Error: Exit the running game before editing the touch layout');
  assert.equal(node('#toast').classList.contains('show'), true);
  assert.equal(env.document.querySelector('#touchLayoutEditor'), null); assert.equal(playerOpen(), true);
  assert.equal(currentUrl(), before); assert.equal(f.router.state.location.key, locationKey);
  assert.equal(f.native.document, nativeDocument); assert.equal(f.native.location.href, source); assert.deepEqual(commands(), commandsBeforeEdit);
  if(exitScenario==='error'){
    await React.act(async()=>{f.native.emit('error',{error:'Spectator stream stopped; players continue'});});
    assert.equal(node('#toast').classList.contains('show'),true);
    assert.match(node('#toastText').textContent,/Spectator stream stopped; players continue/);
  }
  await React.act(async () => {f.native.emit('exit', {status: exitStatus,...(exitScenario==='success-with-error-code'?{code:1}:{}),...(exitScenario==='error-on-exit'?{error:'spectator transport disconnected'}:{})});});
  await until(() => !playerOpen() && currentUrl() === before, 'native Exit retires the completed engine and returns to its options');
  assert.equal(commands().includes('sync'), false, 'native Exit has no surviving sync receiver (main app5493–5522)'); assert.equal(node('#gameFrame'), frame);
  assert.equal(node('#decisionDialog').open, false, 'main app5502–5506 skips sync and save decisions for either native exit status');
  assert.equal(f.navigations.at(-1), 'about:blank');
  if(exitScenario==='error')assert.match(node('#toastText').textContent,/Spectator stream stopped; players continue/,'native error remains visible after the player closes');
  if(exitScenario==='error-on-exit')assert.equal(node('#toastText').textContent,'spectator transport disconnected');
  if(exitScenario==='error-without-reason'||exitScenario==='success-with-error-code'){
    assert.equal(node('#toast').classList.contains('show'),true);
    assert.equal(node('#toastText').textContent,'Game exited unexpectedly');
  }
});

const touchStartupDevices = [
  {name: 'desktop mouse', touchDevice: false, coarse: false, mobileDevice: false},
  {name: 'touchscreen laptop', touchDevice: true, coarse: false, mobileDevice: false},
  {name: 'desktop coarse pointer', touchDevice: false, coarse: true, mobileDevice: false},
  {name: 'touchscreen desktop coarse pointer', touchDevice: true, coarse: true, mobileDevice: false},
  {name: 'mobile without touch input', touchDevice: false, coarse: false, mobileDevice: true},
  {name: 'Android phone', touchDevice: true, coarse: true, mobileDevice: false, agent: 'Mozilla/5.0 (Linux; Android 14) Mobile', reminder: true},
  {name: 'iPad desktop agent', touchDevice: true, coarse: true, mobileDevice: false, agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15', reminder: true},
];
for (const device of touchStartupDevices) test(`touch startup: device classification ${device.name}`, async t => {
  const agent = Object.getOwnPropertyDescriptor(env.window.navigator, 'userAgent'), media = env.window.matchMedia;
  t.onTestFinished(() => {
    if (agent) Object.defineProperty(env.window.navigator, 'userAgent', agent); else delete env.window.navigator.userAgent;
    env.window.matchMedia = media;
  });
  Object.defineProperty(env.window.navigator, 'userAgent', {configurable: true, value: device.agent ?? 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'});
  env.window.matchMedia = query => ({...media(query), ...(query === '(pointer: coarse)' ? {matches: device.coarse} : {})});
  const f = await mountBrowser({seedPackages: ['th06'], initial: '/en.html?game=th06', touchDevice: device.touchDevice, mobileDevice: device.mobileDevice});
  await openLaunchDecision();
  if (device.reminder) {
    assert.equal(node('#decisionTitle').textContent, 'Touch controls are disabled');
    assert.equal(commands().includes('launch'), false);
    return;
  }
  assert.match(node('#decisionMessage').textContent, /without music/i, 'start continues directly to the ordinary music choice');
  assert.equal(f.storage.getItem('eagler-external-input-confirmed-v1'), null, 'desktop users need no remembered exemption');
  await click('#decisionConfirm');
  await until(() => api.getTestSession().getRuntime().getSnapshot().launched, 'desktop launch keeps its chosen input');
  assert.equal(f.outbound.find(value => value.command === 'configure').options.touchEnabled, false);
});

test('touch startup: touchscreen desktop room preparation keeps touch disabled', async () => {
  const host = siteManifest(); host.shared.netplayRelay = 'wss://relay.invalid/socket';
  const f = await mountBrowser({touchDevice: true, initial: '/en.html?game=th06mp&mpRoom=1234', host, socketBoundary: true, seedPackages: ['th06']});
  const session = api.getTestSession();
  await until(() => f.sockets.length > 0, 'desktop room socket');
  const socket = f.sockets[0];
  await React.act(async () => {socket.open(); socket.message({type: 'state', roomDirectory: {version: 1, controlModes: true}, room: {
    code: '1234', playerCount: 2, difficulty: 1, phase: 'lobby', inputDelay: 0, predictionLimit: 8, startSerial: 0,
    seats: [{clientId: new URL(socket.url).searchParams.get('lobby'), name: 'A', loadout: 0, ready: false}, null], spectators: [],
  }});});
  await until(() => session.room.service.getSnapshot().preparation?.status === 'ready' || node('#decisionDialog').open, 'desktop prepares without a touch reminder', 15_000);
  if (node('#decisionDialog').open) {
    assert.match(node('#decisionMessage').textContent, /without music/i);
    await click('#decisionConfirm');
  }
  await until(() => session.room.service.getSnapshot().preparation?.status === 'ready', 'desktop room is prepared', 15_000);
  assert.equal(session.settings.getSnapshot().options.touchEnabled, false);
  assert.equal(f.outbound.findLast(value => value.command === 'configure').options.touchEnabled, false);
  assert.equal(f.storage.getItem('eagler-external-input-confirmed-v1'), null);
  await React.act(async () => {void session.room.service.toggleReady();});
  await until(() => socket.sent.some(value => value.type === 'set-ready' && value.ready), 'desktop player can become ready');
});

for (const locale of ['zh-CN', 'en']) test(`touch startup: ${locale} enable-and-continue persists controls before fullscreen and native launch`, async () => {
  const f = await mountBrowser({seedPackages: ['th06'], touchDevice: true, mobileDevice: true, seedStorage(storage) {storage.values.set('eagler-touhou-ui-locale-v1', locale);}});
  const session = api.getTestSession();
  await React.act(async () => {session.setLocale(locale);});
  await openLaunchDecision();
  assert.equal(session.getPlayerMode(), 'singleplayer');
  assert.equal(node('#decisionTitle').textContent, locale === 'zh-CN' ? '未启用触控' : 'Touch controls are disabled');
  if (locale === 'zh-CN') {
    assert.equal(node('#decisionMessage').textContent, '如果您只有触屏而没有外接键盘或是其他输入设备，您将无法正常进行游戏');
    assert.equal(node('#decisionConfirm').textContent, '启用触控并继续');
    assert.equal(node('#decisionSecondary').textContent, '我有外接设备');
  }
  assert.equal(env.document.querySelector('#decisionCancel')?.hidden ?? true, true);
  assert.equal(f.order.includes('fullscreen-enter'), false);
  assert.equal(commands().includes('launch'), false);
  await click('#decisionConfirm');
  assert.equal(session.settings.getSnapshot().options.touchEnabled, true);
  assert.equal(JSON.parse(f.storage.getItem(api.gamePreferenceStorageKey('th06'))).options.touchEnabled, true);
  assert.match(node('#decisionMessage').textContent, locale === 'zh-CN' ? /无音乐/ : /without music/i);
  await click('#decisionConfirm');
  await until(() => session.getRuntime().getSnapshot().launched, 'enabled touch reaches native launch');
  assert.equal(f.outbound.find(value => value.command === 'configure').options.touchEnabled, true);
});

test('touch startup: external input is remembered across document reload and a different game', async () => {
  const f = await mountBrowser({seedPackages: ['th06'], touchDevice: true, mobileDevice: true});
  await React.act(async () => {api.getTestSession().setLocale('en');});
  await openLaunchDecision(); await click('#decisionSecondary');
  assert.equal(api.getTestSession().settings.getSnapshot().options.touchEnabled, false);
  assert.equal(f.storage.getItem('eagler-external-input-confirmed-v1'), '1');
  await click('#decisionConfirm');
  await until(() => api.getTestSession().getRuntime().getSnapshot().launched, 'external input continues launch');
  const saved = new Map(f.storage.values);
  await React.act(async () => {f.root.unmount();}); f.router.dispose(); mounted = null;
  await mountBrowser({touchDevice: true, mobileDevice: true, initial: '/?game=th07', host: installedHost(['th07']), seedPackages: ['th07'], seedStorage(storage) {
    for (const [key, value] of saved) storage.values.set(key, value);
    storage.values.set(api.gamePreferenceStorageKey('th07'), JSON.stringify({music: 'none', options: {touchEnabled: false}}));
  }});
  await React.act(async () => {api.getTestSession().setLocale('en');});
  await openLaunchDecision();
  assert.match(node('#decisionMessage').textContent, /without music/i, 'the remembered external device skips the touch prompt across games');
});

test('touch startup: dismissing the reminder cancels this launch and never acknowledges external input', async () => {
  const f = await mountBrowser({seedPackages: ['th06'], touchDevice: true, mobileDevice: true});
  await React.act(async () => {api.getTestSession().setLocale('en');});
  await openLaunchDecision();
  await React.act(async () => {node('#decisionDialog').dispatchEvent(new env.window.Event('cancel', {cancelable: true}));});
  await until(() => !node('#decisionDialog').open, 'dismissal stops the launch');
  assert.equal(f.order.includes('fullscreen-enter'), false);
  assert.equal(commands().includes('launch'), false);
  assert.equal(f.storage.getItem('eagler-external-input-confirmed-v1'), null);
  await openLaunchDecision(); assert.equal(node('#decisionTitle').textContent, 'Touch controls are disabled');
});

test('touch startup: mobile defaults to touch with an existing preference that has no touch choice', async () => {
  const f = await mountBrowser({seedPackages: ['th06'], initial: '/en.html?game=th06', touchDevice: true, mobileDevice: true, seedStorage(storage) {
    storage.values.set(api.gamePreferenceStorageKey('th06'), JSON.stringify({music: 'none', options: {thpracEnabled: false}}));
  }});
  assert.equal(api.getTestSession().settings.getSnapshot().options.touchEnabled, true);
  await start();
  await until(() => commands().includes('launch'), 'launch forwards the default touch mode');
  assert.equal(f.outbound.find(value => value.command === 'configure').options.touchEnabled, true);
  assert.equal(node('#player').classList.contains('touch-enabled'), true);
});

test('touch startup: enabled controls skip the reminder', async () => {
  await mountBrowser({seedPackages: ['th06'], touchDevice: true, mobileDevice: true, seedStorage(storage) {
    storage.values.set(api.gamePreferenceStorageKey('th06'), JSON.stringify({music: 'none', options: {touchEnabled: true}}));
  }});
  await React.act(async () => {api.getTestSession().setLocale('en');});
  await openLaunchDecision(); assert.match(node('#decisionMessage').textContent, /without music/i);
});

for (const choice of ['confirm', 'secondary']) test(`touch startup: room player ${choice} settles input before readiness`, async () => {
  const host = siteManifest(); host.shared.netplayRelay = 'wss://relay.invalid/socket';
  const f = await mountBrowser({touchDevice: true, mobileDevice: true, initial: '/en.html?game=th06mp&mpRoom=1234', host, socketBoundary: true, seedPackages: ['th06']});
  const session = api.getTestSession();
  await until(() => f.sockets.length > 0, 'room socket');
  const socket = f.sockets[0];
  await React.act(async () => {socket.open(); socket.message({type: 'state', roomDirectory: {version: 1, controlModes: true}, room: {
    code: '1234', playerCount: 2, difficulty: 1, phase: 'lobby', inputDelay: 0, predictionLimit: 8, startSerial: 0,
    seats: [{clientId: new URL(socket.url).searchParams.get('lobby'), name: 'A', loadout: 0, ready: false}, null], spectators: [],
  }});});
  await until(() => node('#decisionDialog').open, 'room preparation shows the input reminder');
  assert.equal(node('#decisionTitle').textContent, 'Touch controls are disabled');
  assert.equal(session.getPlayerMode(), 'multiplayer');
  assert.equal(socket.sent.some(value => value.type === 'set-ready' && value.ready), false);
  await click(choice === 'confirm' ? '#decisionConfirm' : '#decisionSecondary');
  await until(() => session.room.service.getSnapshot().preparation?.status === 'ready' || node('#decisionDialog').open && /without music/i.test(node('#decisionMessage').textContent), 'room continues its ordinary preparation', 15_000);
  if (node('#decisionDialog').open) await click('#decisionConfirm');
  await until(() => session.room.service.getSnapshot().preparation?.status === 'ready', 'room prepares the chosen input configuration', 15_000);
  assert.notEqual(session.getSnapshot().roomReloadPending, true);
  assert.equal(session.settings.getSnapshot().options.touchEnabled, choice === 'confirm');
  assert.equal(f.outbound.findLast(value => value.command === 'configure').options.touchEnabled, choice === 'confirm');
  assert.equal(node('#decisionDialog').open, false);
  await React.act(async () => {void session.room.service.toggleReady();});
  await until(() => socket.sent.some(value => value.type === 'set-ready' && value.ready), 'the chosen input configuration can become ready', 15_000);
  assert.equal(node('#decisionDialog').open, false);
});

test('touch startup: unavailable storage still remembers external input for the document lifetime', async () => {
  await mountBrowser({seedPackages: ['th06'], touchDevice: true, mobileDevice: true, blockStorage: true});
  await React.act(async () => {api.getTestSession().setLocale('en');});
  await openLaunchDecision(); await click('#decisionSecondary');
  await click('#decisionCancel'); await openLaunchDecision();
  assert.match(node('#decisionMessage').textContent, /without music/i);
});

async function mountSyncedRoom({roomDirectory, ...options}) {
  const f = await mountBrowser({...options, socketBoundary: true});
  const roomSocket = () => f.sockets.find(socket => new URL(socket.url).searchParams.has('lobby'));
  await until(roomSocket, 'room transport');
  const socket = roomSocket();
  await React.act(async () => {
    socket.open();
    socket.message({type: 'state', roomDirectory, room: {playerCount: 2, difficulty: 1, phase: 'lobby', seats: [null, null], spectators: []}});
  });
  return f;
}

test('touch startup: terminal room closure dismisses its pending reminder without acknowledging external input', async () => {
  const host = siteManifest(); host.shared.netplayRelay = 'wss://relay.invalid/socket';
  const f = await mountSyncedRoom({touchDevice: true, mobileDevice: true, initial: '/en.html?game=th06mp&mpRoom=1234', host, directoryTransport: true, seedPackages: ['th06']});
  await until(() => f.sockets.length > 0 && node('#decisionDialog').open, 'room owns the pending reminder');
  const socket = f.sockets.find(value => new URL(value.url).searchParams.has('lobby'));
  await React.act(async () => {socket.close(4004);});
  await until(() => !node('#decisionDialog').open && api.getTestSession().room.service.getSnapshot().room === null, 'closed room releases its reminder');
  assert.equal(f.storage.getItem('eagler-external-input-confirmed-v1'), null);
  assert.equal(commands().includes('launch'), false);
});

test('touch startup: spectator preparation never asks for gameplay input', async () => {
  const host = siteManifest(); host.shared.netplayRelay = 'wss://relay.invalid/socket';
  const invite = api.encodeRoomInvite({g: 'th06mp', r: '1234', f: true, a: 'join', s: true});
  await mountSyncedRoom({touchDevice: true, mobileDevice: true, initial: '/?j=' + invite, host, seedPackages: ['th06']});
  const session = api.getTestSession();
  await until(() => session.room.service.getSnapshot().preparation?.status === 'ready', 'spectator loads the native menu without a gameplay prompt', 15_000);
  assert.equal(session.getPlayerMode(), 'spectator');
  assert.equal(node('#decisionDialog').open, false);
});

for (const retired of [false,true]) test(`actual BrowserLauncher: failed offline-first update stays quiet after retirement=${retired}`, async () => {
  let rejectDescriptor, descriptorStarted=false;
  const descriptor=new Promise((_resolve,reject)=>{rejectDescriptor=reject;});void descriptor.catch(()=>{});
  const catalog={schema:'eagler-touhou/release-catalog/1',games:{th06:{revision:'published-next',descriptor:'th06.package.json'}}};
  const f=await mountBrowser({seedPackages:['th06'],fetchBoundary(url){
    if(url.pathname.endsWith('/release-catalog.json'))return Response.json(catalog);
    if(url.pathname.endsWith('/th06.package.json')){descriptorStarted=true;return descriptor;}
  }}),session=api.getTestSession(),frame=node('#gameFrame');
  await start();await until(()=>session.getRuntime().getSnapshot().launched&&descriptorStarted,'local launch starts before update download');
  assert.equal(node('#decisionDialog').open,false,'no update prompt before completion');
  const original=session.getRuntime().getSnapshot();
  if(retired){await back();await until(()=>!playerOpen(),'close old game');}
  const feedback=session.feedback.getSnapshot();
  await React.act(async()=>{rejectDescriptor(new Error('fixture background descriptor unavailable'));});await tick();
  assert.deepEqual(session.feedback.getSnapshot(),feedback);assert.equal(node('#decisionDialog').open,false);
  await React.act(async()=>{assert.equal((await api.readCurrentPackageGeneration('th06')).generation.id,original.generationId);});
  assert.equal(node('#gameFrame'),frame);
});

for(const choice of ['next','restart','save-stay','back-then-stay','back-during-save']) test(`actual BrowserLauncher: downloaded update popup ${choice} saves before restart and keeps one frame`,async()=>{
  let finishDescriptor,descriptorStarted=false;
  const descriptor=new Promise(resolve=>{finishDescriptor=resolve;});
  const catalog={schema:'eagler-touhou/release-catalog/1',games:{th06:{revision:'published-next',descriptor:'th06.package.json'}}};
  const f=await mountBrowser({initial:'/en.html?game=th06',seedPackages:['th06'],fetchBoundary(url){
    if(url.pathname.endsWith('/release-catalog.json'))return Response.json(catalog);
    if(url.pathname.endsWith('/th06.package.json')){descriptorStarted=true;return descriptor;}
  }}),session=api.getTestSession(),frame=node('#gameFrame');
  let installed;await React.act(async()=>{installed=await api.readCurrentPackageGeneration('th06');});
  await start();await until(()=>session.getRuntime().getSnapshot().launched&&descriptorStarted,'old installed version launches');
  const original=session.getRuntime().getSnapshot(),nativeDocument=f.native.document;
  assert.equal(node('#decisionDialog').open,false);
  await React.act(async()=>{finishDescriptor(Response.json({...installed.generation.descriptor,revision:'published-next'}));});
  await until(()=>node('#decisionDialog').open&&node('#decisionTitle').textContent==='th06 update ready','verified download displays update popup');
  assert.equal(node('#decisionConfirm').textContent,'Restart now');assert.equal(node('#decisionCancel').textContent,'Use on next launch');
  assert.equal(env.document.querySelector('#decisionSecondary')?.hidden ?? true,true);assert.equal(env.document.activeElement,node('#decisionCancel'));
  assert.equal(f.native.document,nativeDocument);assert.equal(session.getRuntime().getSnapshot().generationId,original.generationId);
  const startIndex=f.order.length;
  if (choice === 'next' || choice === 'back-during-save') {
    if (choice === 'next') {
      await click('#decisionCancel');assert.equal(f.native.document,nativeDocument);assert.equal(session.getRuntime().getSnapshot().epoch,original.epoch);
      assert.equal(f.order.slice(startIndex).includes('sync'),false);
      await back();
    } else {
      f.syncMode = 'hold';
      await click('#decisionConfirm');
      await until(() => f.pendingSync.length === 1, 'restart waits for the current save');
      await back();
      assert.equal(f.native.document, nativeDocument);
      assert.equal(env.document.fullscreenElement, node('#player'));
      f.syncMode = 'auto';
      await React.act(async () => {f.native.respond(f.pendingSync[0]);});
    }
    await until(() => !playerOpen() && session.getSnapshot().activity === 0, 'return to options without starting another game');
    const order = f.order.slice(startIndex);
    assert.equal(order.filter(command => command === 'sync').length, 1);
    assert.ok(order.indexOf('sync') < order.indexOf('fullscreen-exit'));
    assert.ok(order.indexOf('fullscreen-exit') < order.indexOf('native-retired'));
    assert.equal(order.includes('native-navigation'), false);
    assert.equal(session.getRuntime().getSnapshot().epoch, null);
    assert.equal(env.document.fullscreenElement, null);
    await start();
    await until(()=>session.getRuntime().getSnapshot().launched,'next launch uses downloaded generation');
  }else{
    if (choice === 'back-then-stay') {
      f.syncMode = 'fail';
      await back();
      await until(() => node('#decisionMessage').textContent.includes('Synthetic native sync failure'), 'Back gives the save failure priority');
      await click('#decisionCancel');
      await until(() => node('#decisionDialog').open && node('#decisionTitle').textContent === 'th06 update ready', 'Stay restores the update question');
      assert.equal(session.getRuntime().getSnapshot().epoch, original.epoch);
      assert.equal(playerOpen(), true);
      f.syncMode = 'auto';
    }
    if(choice==='save-stay')f.syncMode='fail';
    await click('#decisionConfirm');
    if(choice==='save-stay'){
      await until(()=>node('#decisionDialog').open&&node('#decisionMessage').textContent.includes('Synthetic native sync failure'),'save failure uses original retry/leave/stay prompt');
      await click('#decisionCancel');assert.equal(f.native.document,nativeDocument);assert.equal(session.getRuntime().getSnapshot().epoch,original.epoch);
      assert.equal(session.getRuntime().getSnapshot().launched,true);f.syncMode='auto';return;
    }
    await until(()=>session.getRuntime().getSnapshot().launched&&session.getRuntime().getSnapshot().epoch!==original.epoch,'immediate restart creates new Runtime');
    const order=f.order.slice(startIndex);assert.ok(order.indexOf('sync')<order.indexOf('native-retired'));
    assert.ok(order.indexOf('native-retired')<order.indexOf('native-navigation'));
  }
  let latest;await React.act(async()=>{latest=await api.readCurrentPackageGeneration('th06');});
  assert.equal(latest.generation.descriptor.revision,'published-next');assert.equal(session.getRuntime().getSnapshot().generationId,latest.generation.id);
  assert.equal(node('#gameFrame'),frame);assert.equal(env.document.querySelectorAll('iframe').length,1);
  assert.equal(node('#decisionDialog').open,false);
});

test('actual BrowserLauncher: Start mounts the visual pack selected in game settings', async () => {
  const f = await mountBrowser({initial: '/en.html?game=th06', seedPackages: ['th06']});
  const session = api.getTestSession();
  await React.act(async () => {
    await session.acquisition.importPackage({game: 'th06', file: importPackageFile('th06', 'beauty', Uint8Array.of(4, 5, 6))});
  });
  await click('#gameSettingsOpen');
  const version = node('#gameVersionSelect');
  await until(() => !version.querySelector('option[value="beauty"]').disabled, 'visual pack is selectable');
  await React.act(async () => {version.value = 'beauty'; version.dispatchEvent(new env.window.Event('change', {bubbles: true}));});
  await click('#libraryBack');
  await start();
  await until(() => session.getRuntime().getSnapshot().launched, 'game is running');
  assert.deepEqual(f.nativeWrites.find(write => write.path === '/紅魔郷CM.DAT')?.bytes, [4, 5, 6]);
});

test('actual BrowserLauncher: Stay after a failed save cancels all queued visual pack switches', async () => {
  const f = await mountBrowser({initial: '/en.html?game=th06', seedPackages: ['th06']});
  const session = api.getTestSession();
  await React.act(async () => {
    await session.acquisition.importPackage({game: 'th06', file: importPackageFile('th06', 'beauty', Uint8Array.of(4, 5, 6))});
  });
  await until(() => session.settings.getSnapshot().context.beautyInstalled, 'visual pack is available');
  await start();
  await until(() => session.getRuntime().getSnapshot().launched, 'original game is running');
  const original = f.native.document;
  f.syncMode = 'hold';
  await React.act(async () => {session.settings.setGameVersion('beauty');});
  await until(() => f.pendingSync.length === 1, 'visual pack switch waits for save');
  await React.act(async () => {
    session.settings.setGameVersion('original');
    f.native.respond(f.pendingSync[0], {ok: false, error: 'Synthetic native sync failure'});
  });
  await until(() => node('#decisionDialog').open, 'save decision appears');
  await click('#decisionCancel');
  assert.equal(commands().filter(command => command === 'sync').length, 1);
  assert.equal(f.native.document, original);
  assert.equal(session.getActiveSettings().gameVersion, 'original');
  assert.equal(session.getRuntime().getSnapshot().phase, 'running');
  assert.equal(playerOpen(), true);
});

test('actual BrowserLauncher: Back waits for native sync; repeated Back does not create a second close', async () => {
  const f = await mountBrowser({seedPackages: ['th06']}); await start(); await until(() => commands().includes('launch'), 'launch ACK');
  f.syncMode = 'hold'; const previous = currentUrl();
  await back(); await until(() => f.pendingSync.length === 1, 'actual session requested one save sync');
  assert.equal(playerOpen(), true); assert.equal(currentUrl(), previous); assert.notEqual(f.native.location.href, 'about:blank');
  await back(); assert.equal(f.pendingSync.length, 1, 'repeated navigation shares the current close');
  await React.act(async () => {f.native.respond(f.pendingSync[0]);});
  await until(() => !playerOpen() && currentUrl() === previous, 'successful native sync returns to its options');
});

async function th075RoomPackage(host) {
  const catalog = strToU8('catalog');
  const sha256 = createHash('sha256').update(catalog).digest('hex');
  const {descriptor, payloads} = await api.th075ResourcePackage({
    schema: api.RESOURCE_SCHEMA, gameplayIdentity: 'eagler-touhou/th075-netplay/1:' + sha256,
    files: [{path: '/music/catalog.bin', bytes: catalog.length, sha256}],
  });
  const index = descriptor.files['game-data'];
  host.games.th075.gameData = {path: index.target.slice(1), bytes: index.bytes, sha256: index.sha256,
    version: 'sha256-' + index.sha256, layout: descriptor.runtimeRequirement.dataLayout};
  const archive = {};
  for (const [id, file] of Object.entries(descriptor.files)) {
    archive[file.source] = file.target === '/music/catalog.bin' ? catalog : new Uint8Array(await payloads.get(id).arrayBuffer());
  }
  for (const [source, marker] of [['msgothic.ttc', 'ttcf'], ['unifont.otf', 'OTTO']]) {
    const bytes = strToU8(marker);
    descriptor.files[source] = {source, target: '/' + source, revision: marker, bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex')};
    descriptor.base.files.push(source);
    archive[source] = bytes;
  }
  archive['package.json'] = strToU8(JSON.stringify(descriptor));
  return new NativeFile([zipSync(archive, {level: 0})], 'th075.zip');
}

function mountedRoomFixture(game, versioned = game === 'th128') {
  const host = game === 'th128' ? th128ImportHost() : developmentAcquisitionHost([game]);
  host.shared.netplayRelay = 'wss://relay.invalid/socket';
  host.shared.testBuild = PRODUCT_GAMES[game].testOnly === true;
  const fixture = {host, seedPackages: [game]};
  if (!versioned) return fixture;

  const programs = new Map();
  const entry = game + '.html';
  const base = 'runtime/' + game + '/';
  const groups = (game === 'th09' ? [base] : [base, base + 'multiplayer/']).map(root => {
    const body = strToU8('<!doctype html><title>' + root + '</title>');
    const files = [{path: entry, bytes: body.length, sha256: createHash('sha256').update(body).digest('hex')}];
    const generation = createHash('sha256').update(api.canonicalRuntimePayload(entry, files)).digest('hex');
    const current = {entry, files, generation};
    programs.set('/' + api.runtimeGenerationEntry(root, current), body);
    return {root, current, previous: []};
  });
  const [normal, multiplayer = normal] = groups;
  host.shared.runtimeManifest = api.RUNTIME_MANIFEST_FILE;
  host.games[game].runtime = api.runtimeGenerationEntry(normal.root, normal.current);
  host.games[game].multiplayerRuntime = api.runtimeGenerationEntry(multiplayer.root, multiplayer.current);
  return {...fixture, roomDirectory: {version: 1, runtimeVersions: true}, runtimeGeneration: multiplayer.current.generation,
    fetchBoundary(url) {
      if (url.pathname === '/' + host.shared.runtimeManifest) {
        return Response.json({schema: api.RUNTIME_MANIFEST_SCHEMA, protocol: host.protocol, groups});
      }
      if (programs.has(url.pathname)) return new Response(programs.get(url.pathname));
    }};
}

function connectRoomRuntime(native, game, fixture, role) {
  const spectator = role === 'spectator';
  if (game === 'th128') {
    assert.equal(new URL(native.location.href).pathname, '/' + fixture.host.games[game].multiplayerRuntime);
    assert.equal(new URL(native.options.netplayUrl).searchParams.get('runtimeGeneration'), fixture.runtimeGeneration);
    return {firstFrame: {th128RoomPath: spectator ? 'spectator-relay' : 'relay'}};
  }
  const peer = {peers: new Map(), relay: {readyState: 1}};
  native.Module = {eaglerOptions: {netplayMode: 'lan'}};
  native.__eaglerNetplayTransport = spectator ? 'spectator' : 'relay';
  if (spectator) native.__eaglerNetplaySpectator = true;
  native[api.multiplayerConfigForProduct(game + 'mp').peerTransportGlobal] = peer;
  return {peer, firstFrame: {}};
}

function th128MusicPackage(host) {
  const files = {}, archive = {};
  function add(id, target, body = strToU8(id)) {
    const source = `fixture/${id}`;
    const sha256 = createHash('sha256').update(body).digest('hex');
    files[id] = {source, target, sha256, bytes: body.length, revision: `${id}-music-test`};
    archive[source] = body;
  }
  add('game-data', '/th128.dat', Uint8Array.of(1, 2, 3));
  add('language-zh', '/__eagler/language/lang_zh-hans.zip');
  add('font', '/msgothic.ttc', strToU8('ttcf'));
  add('unicode', '/unifont.otf', strToU8('OTTO'));
  const tracks = ['00', '01', '02', '05', '06', '07', '08', '09', '10', '11'];
  for (const id of tracks) add(`music-${id}`, `/music/th128_${id}.ogg`);
  archive['package.json'] = strToU8(JSON.stringify({schema: 'eagler-touhou/package/1', game: 'th128', revision: 'th128-music-test',
    runtimeRequirement: {protocol: host.protocol, target: 'th128', dataFile: 'game-data', dataLayout: host.games.th128.gameData.layout},
    files, base: {files: ['game-data', 'font', 'unicode']}, components: {ogg: {type: 'ogg', files: tracks.map(id => `music-${id}`)},
      language: {type: 'language', entries: [{id: 'lang_zh-hans', file: 'language-zh'}]}}}));
  return new NativeFile([zipSync(archive, {level: 0})], 'th128-test.zip', {type: 'application/zip'});
}
function th128ImportHost() {
  const layout = 'sha256-58cd45fe7cac9af281d9de993a527ccfbbe6f27b89bcd0ca98a7031333fce200';
  const sha256 = createHash('sha256').update(Uint8Array.of(1, 2, 3)).digest('hex');
  const languageOptions = [{id: 'lang_zh-hans', title: '简体中文', pack: null}];
  return {schema: 'eagler-touhou/site-manifest/1', protocol: 'eagler-touhou/1', profile: 'web-development', shared: {resourceMode: 'import', testBuild: true}, games: {th128: {
    runtime: 'runtime/th128/th128.html', gameData: {path: 'th128.dat', bytes: 3, sha256, version: 'sha256-'+sha256, layout},
    languageOptions, languages: [], features: {thprac: true}, music: {midi: {files: [], supported: false}, ogg: null},
    offlineCompatibility: {schema: 'eagler-touhou/offline-game-pack/1',
      runtimeCompatibility: {protocol: 'eagler-touhou/1', dataLayout: layout, versionSource: 'offline-pack'},
      requiredShared: [], languages: {source: 'offline-pack', baseline: ['lang_zh-hans']}},
  }}};
}

test('TH128 uses the shared install sheet for local and published DATA', async () => {
  const host = th128ImportHost(), descriptor = 'th128.package.json';
  Object.assign(host.shared, {resourceMode: 'hosted', vanillaFont: 'shared/msgothic.ttc', unicodeFont: 'shared/unifont.otf'});
  host.games.th128.package = {revision: '0123456789abcdef', descriptor};
  let revision = 'fedcba9876543210';
  await mountBrowser({initial: '/en.html?game=th128&test', host, fetchBoundary(url) {
    if (url.pathname.endsWith('/release-catalog.json')) return Response.json({
      schema: 'eagler-touhou/release-catalog/1', games: {th128: {revision, descriptor}},
    });
  }});
  const session = api.getTestSession();
  const acquire = api.translate('en','downloadTasks.acquire');
  await until(() => node('#launchText').textContent === acquire && !node('#launch').disabled, 'shared acquisition action');
  await click('#launch');
  await until(() => env.document.querySelector('.game-install-dialog input[type=file]'), 'shared file picker');
  const dataStatus = () => env.document.querySelector('.install-resource-required li .install-resource-status')?.textContent;
  await until(() => dataStatus() === api.translate('en','installResources.importOnly'), 'mismatched package requires local files');
  // Ready is published before the current metadata refresh has settled.
  await React.act(async () => {await session.metadata.initialize();});
  assert.equal(session.metadata.getSnapshot().releaseCatalog.games.th128.revision, revision);
  revision = host.games.th128.package.revision;
  await React.act(async () => {await session.metadata.initialize();});
  await until(() => dataStatus() === api.translate('en','installResources.downloadable'), 'matching package can download');
  assert.equal(node('#launchText').textContent, acquire);
});

test('TH128 interrupted music download reuses saved tracks and fetches each missing track once', async () => {
  const host = th128ImportHost(), revision = '0123456789abcdef', pointer = {revision, descriptor:'th128.package.json'};
  Object.assign(host.shared,{resourceMode:'hosted',vanillaFont:'shared/msgothic.ttc',unicodeFont:'shared/unifont.otf'});
  host.games.th128.package = pointer;
  const parsed = await api.parsePackageZip(th128MusicPackage(host));
  const descriptor = structuredClone(parsed.descriptor), downloads = [];
  descriptor.revision = revision;
  const tracks = descriptor.components.ogg.files;
  descriptor.files['language-en']={...descriptor.files['language-zh'],source:'fixture/language-en',target:'/__eagler/language/lang_en.zip'};
  descriptor.components.language.entries.push({id:'lang_en',file:'language-en'});
  const parts = new Map();
  for (const [id,row] of Object.entries(descriptor.files)) {
    const bytes = new TextEncoder().encode(id);
    row.sha256 = createHash('sha256').update(bytes).digest('hex');
    row.bytes = bytes.length;
    parts.set('/'+row.source,{id,bytes});
  }
  let interrupt = true;
  await mountBrowser({initial:'/en.html?game=th128&test',host,fetchBoundary(url) {
    if (url.pathname.endsWith('/release-catalog.json')) return Response.json({schema:'eagler-touhou/release-catalog/1',games:{th128:pointer}});
    if (url.pathname.endsWith('/'+pointer.descriptor)) return Response.json(descriptor);
    const part=parts.get(url.pathname);
    if (part) {
      downloads.push(part.id);
      if (interrupt && part.id===tracks[2]) return new Response(null,{status:503});
      return new Response(part.bytes);
    }
  }});
  const session=api.getTestSession(), job={game:'th128',version:'original',music:true,languages:['lang_zh-hans']};
  const download=()=>session.installation.download(job,{signal:new AbortController().signal,onTotals(){}},
    session.acquisition.getPackageFetch('th128'));
  await React.act(async()=>{
    await assert.rejects(download);
    const partial=(await session.acquisition.readCurrent('th128')).generation;
    const saved = tracks.filter(id => partial.files[id]?.objectId);
    assert.ok(partial.files['game-data']?.objectId);
    assert.ok(downloads.includes(tracks[2]), 'the missing track returned 503');
    assert.ok(saved.length >= 2, 'multiple tracks were committed before the interruption');
    assert.deepEqual(saved.toSorted(), downloads.filter(id => tracks.includes(id) && id !== tracks[2]).sort());
    assert.equal(partial.files[tracks[2]], undefined);
    interrupt=false;
    downloads.length=0;
    await download();
    assert.deepEqual(downloads.toSorted(), tracks.filter(id => !saved.includes(id)).sort());
    const complete=(await session.acquisition.readCurrent('th128')).generation;
    for (const id of tracks) assert.ok(complete.files[id]?.objectId, id);
    for (const id of Object.keys(partial.files)) assert.equal(complete.files[id].objectId,partial.files[id].objectId);
    downloads.length=0;
    await download();
    assert.deepEqual(downloads,[]);
    job.languages=['lang_zh-hans','lang_en'];
    await download();
    assert.deepEqual(downloads,['language-en']);
    const editions=(await session.acquisition.readCurrent('th128')).generation;
    assert.equal(editions.files['language-zh'].objectId,complete.files['language-zh'].objectId);
    assert.ok(editions.files['language-en'].objectId);
  });
});

test('TH128 waits for metadata before enabling the same acquisition action as other games', async () => {
  const f = await mountBrowser({initial: '/en.html?game=th128&test', host: th128ImportHost(), holdHost: 'launcher'});
  const session = api.getTestSession();
  let publication;
  await React.act(async () => {publication=session.metadata.initialize();});
  try {
    assert.equal(node('#launch').disabled, true);
    assert.equal(node('#launchText').textContent, api.translate('en','downloadTasks.acquire'));
  } finally {
    await React.act(async () => {f.releaseHost(); await publication;});
  }
  await click('#launch');
  await until(() => env.document.querySelector('.game-install-dialog input[type=file]'), 'standard install sheet');
});

for (const choice of ['ogg-full', 'none']) test(`TH128 startup consults installed music when the settings hint is stale (${choice})`, async () => {
  env.window.AudioContext = class {};
  try {
    const host = th128ImportHost();
    const f = await mountBrowser({initial: '/?game=th128&test', host, seedStorage(storage) {
      storage.values.set(api.gamePreferenceStorageKey('th128'), JSON.stringify({music: choice, musicPreferenceExplicit: true}));
    }});
    const settings = api.getTestSession().settings;
    assert.equal(settings.getSnapshot().gameId, 'th128');
    assert.equal(settings.getSnapshot().musicPreference, choice);
    await React.act(async () => {await api.installParsedPackageZip(await api.parsePackageZip(th128MusicPackage(host)));});
    assert.equal(settings.getSnapshot().music, 'none', 'the display hint has not seen the installed package');
    await React.act(async () => {await api.getTestSession().metadata.refreshInstalled('th128');});
    await click('#launch');
    if (choice === 'none') {
      await until(() => node('#decisionDialog').open, 'the explicit no-music choice opens confirmation');
      assert.equal(commands().includes('launch'), false);
      await click('#decisionConfirm');
    } else {
      assert.equal(node('#decisionDialog').open, false, 'installed OGG must not show the no-music warning');
    }
    await until(() => commands().includes('launch'), 'TH128 starts with the chosen mode');
    assert.equal(f.outbound.find(message => message.command === 'configure').music, choice === 'none' ? 'none' : 'ogg');
    assert.deepEqual(f.th128MusicRead, [...strToU8('music-00')]);
  } finally {delete env.window.AudioContext;}
});

for (const local of [true, false]) test(`actual BrowserLauncher: volume can be retried when access to localStorage itself was denied (local=${local})`, async () => {
  const localKey = api.gamePreferenceStorageKey('th06'), globalKey = api.gamePreferenceStorageKey('global');
  const original = {music: 'none', options: {bgmVolume: 12, sfxVolume: 31, touchEnabled: false}};
  const global = {options: {bgmVolume: 74, sfxVolume: 66, pixelPerfectEnabled: true}};
  const f = await mountBrowser({initial: '/en.html', actualHistory: true, blockStorage: 'access',
    seedStorage(storage) {
      if (local) storage.values.set(localKey, JSON.stringify(original));
      else storage.values.delete(localKey);
      storage.values.set(globalKey, JSON.stringify(global));
    }});
  const session = api.getTestSession();
  await until(() => node('#firstUseNoticeDialog').open, 'no saved first-use notice');
  await click('#firstUseNoticeClose');
  await click('.book-game-link[data-game=th06]');
  await click('#gameSettingsOpen');
  await openGameSettingsGroup('audioOptions');
  const change = async () => {
    await React.act(async () => session.settings.previewOption('bgmVolume', 49));
    assert.equal(node('.game-audio-control output').textContent, '49%');
    await React.act(async () => session.settings.commitPreview('bgmVolume'));
  };
  await change();
  assert.equal(node('.game-audio-control output').textContent, '100%');
  assert.equal(node('#toastText').textContent, api.translate(session.getSnapshot().locale, 'settings.profileSaveFailed'));
  f.storage.blocked = false;
  const before = new Map(f.storage.values);
  await change();
  assert.equal(node('.game-audio-control output').textContent, '49%');
  const target = local ? original : global;
  before.set(local ? localKey : globalKey, JSON.stringify({...target, options: {...target.options, bgmVolume: 49}}));
  assert.deepEqual(f.storage.values, before, 'retry writes only the selected volume in the original profile');
  assert.equal(session.settings.getSnapshot().useGlobalSettings, !local);
  const reopened = api.createGameSettingsModel({storage: f.storage});
  reopened.hydrate(session.settings.getSnapshot().context);
  assert.equal(reopened.getSnapshot().options.bgmVolume, 49);
  assert.equal(reopened.getSnapshot().options.sfxVolume, target.options.sfxVolume);
});

test('actual BrowserLauncher: game audio and touch callbacks save only confirmed changes', async () => {
  const key = api.gamePreferenceStorageKey('th11');
  const f = await mountBrowser({initial:'/?game=th11', host:installedHost(['th11']), autoReady:false, seedPackages:['th11'], seedStorage(storage) {
    storage.values.set(key, JSON.stringify({music:'none', options:{touchEnabled:true, thpracEnabled:false}}));
  }});
  await start();
  await until(() => !!f.native?.envelope, 'Runtime frame opened');
  const levels = [];
  const mod = f.native.Module;
  mod.eaglerSetGameVolumes = (music, effects) => levels.push([music, effects]);
  mod.FS = f.native.FS;
  f.native.core = {eagler_touch_configure: enabled => enabled};
  await React.act(async () => f.native.emit('ready'));
  await until(() => api.getTestSession().getRuntime().getSnapshot().launched, 'game is running');
  const session = api.getTestSession();
  const saved = () => {
    const {bgmVolume = 100, sfxVolume = 100} = JSON.parse(f.storage.getItem(key)).options;
    return [bgmVolume, sfxVolume];
  };
  const fire = session.touchFireState.getEnabled();
  f.storage.blocked = true;
  await React.act(async () => mod.onGameVolume(12, 31));
  assert.deepEqual(levels.at(-1), [100, 100]);
  assert.deepEqual(saved(), [100, 100]);
  const failed = api.translate(session.getSnapshot().locale, 'settings.profileSaveFailed');
  assert.equal(node('#toast').classList.contains('show'), true);
  assert.equal(node('#toastText').textContent, failed);
  await React.act(async () => mod.onTouchPreferences(49, 100));
  await React.act(async () => mod.onTouchPreferences(49, 100, fire));
  assert.deepEqual(levels.at(-1), [100, 100]);
  f.storage.blocked = false;
  await React.act(async () => mod.onTouchPreferences(49, 100));
  await React.act(async () => mod.onTouchPreferences(49, 100, fire));
  assert.deepEqual(saved(), [49, 100]);
  await React.act(async () => mod.onGameVolume(100, 100));
  const otherPage = api.createGameSettingsModel({storage: f.storage});
  otherPage.hydrate(session.settings.getSnapshot().context);
  await React.act(async () => mod.onTouchPreferences(38, 100));
  await React.act(async () => mod.onTouchPreferences(100, 100));
  otherPage.setOption('bgmVolume', 49);
  await React.act(async () => mod.onTouchPreferences(100, 31));
  await React.act(async () => mod.onTouchPreferences(100, 31, fire));
  assert.deepEqual(saved(), [49, 31]);
  otherPage.setOption('bgmVolume', 100);
  await React.act(async () => mod.onGameVolume(100, 100));
  await React.act(async () => mod.onTouchPreferences(38, 100));
  assert.deepEqual(levels.at(-1), [38, 100]);
  assert.deepEqual(saved(), [100, 100]);
  await React.act(async () => mod.onGameVolume(38, 0));
  assert.deepEqual(levels.at(-1), [38, 0]);
  assert.deepEqual(saved(), [100, 0]);
  await React.act(async () => mod.onTouchPreferences(38, 0, !fire));
  assert.equal(session.touchFireState.getEnabled(), !fire);
  assert.deepEqual(saved(), [100, 0]);
  await React.act(async () => mod.onTouchPreferences(38, 0, !fire));
  assert.deepEqual(saved(), [38, 0]);
  levels.length = 0;
  await React.act(async () => mod.onGameVolume(65, 74));
  assert.deepEqual(saved(), [65, 74]);
  assert.deepEqual(levels, [[65, 74]]);
  levels.length = 0;
  await React.act(async () => mod.onTouchPreferences(18, 48, !fire));
  assert.deepEqual(levels, [[18, 48]]);
  assert.deepEqual(saved(), [18, 48]);
  await back();
  await until(() => !playerOpen(), 'game exited');
  await React.act(async () => mod.onGameVolume(9, 9));
  assert.deepEqual(saved(), [18, 48]);
});

test('actual BrowserLauncher: in-game settings show volume and exit waits for a native save', async () => {
  const f = await mountBrowser({host: installedHost(['th06']), seedPackages:['th06']});
  await start();
  await until(() => api.getTestSession()?.getRuntime()?.getSnapshot().launched === true, 'game is running');
  f.syncMode = 'hold';
  const previous = currentUrl(), gameDocument = f.native.document;
  await click('.touch-utility-row .game-settings-toggle');
  await until(() => !!env.document.querySelector('.game-settings-popover'), 'in-game settings opened');
  assert.equal(env.document.querySelectorAll('.game-settings-popover [role="slider"]').length, 2);
  await click('.game-settings-exit');
  await until(() => f.pendingSync.length === 1, 'the exit action starts the normal native save');
  assert.equal(playerOpen(), true);
  assert.equal(f.native.document, gameDocument, 'Runtime remains until the save completes');
  await React.act(async () => {f.native.respond(f.pendingSync[0]);});
  await until(() => !playerOpen() && currentUrl() === previous, 'successful save returns to its options');
  assert.equal(env.document.querySelector('.game-settings-popover'), null);
});

test('actual BrowserLauncher: fullscreen locks Escape before delayed native preparation and releases it on exit', async t => {
  const prior = Object.getOwnPropertyDescriptor(env.window.navigator, 'keyboard'), calls = [];
  Object.defineProperty(env.window.navigator, 'keyboard', {configurable:true, value:{
    async lock(codes) {calls.push({type:'lock',codes:[...codes]});}, unlock() {calls.push({type:'unlock'});}
  }});
  t.onTestFinished(() => {if(prior) Object.defineProperty(env.window.navigator,'keyboard',prior); else delete env.window.navigator.keyboard;});
  const f = await mountBrowser({seedPackages: ['th06'], autoReady:false}); await start();
  await until(() => f.navigations.some(url => url !== 'about:blank'), 'native preparation is waiting');
  assert.equal(api.getTestSession().getRuntime().getSnapshot().launched,false);
  assert.ok(calls.some(call => call.type==='lock' && call.codes.includes('Escape')), 'browser hold-Escape policy begins before Runtime Ready');
  assert.equal(commands().includes('launch'),false);
  await back(); await until(() => !playerOpen(), 'preparation cancellation closes fullscreen Player');
  assert.equal(f.fullscreen,null);assert.equal(calls.at(-1).type,'unlock');
});

for (const compact of [false, true]) test(`actual BrowserLauncher: fullscreen exit during native preparation conceals options (compact=${compact}); Back cancels before configure or launch`, async t => {
  const matchMedia = env.window.matchMedia;
  t.onTestFinished(() => {env.window.matchMedia = matchMedia;});
  env.window.matchMedia = query => {
    const media = matchMedia.call(env.window, query);
    if (query === '(max-width: 780px)') Object.defineProperty(media, 'matches', {value: compact});
    return media;
  };
  const f = await mountBrowser({seedPackages: ['th06'], autoReady: false}); await start();
  await until(() => f.navigations.some(url => url !== 'about:blank'), 'actual native preparation started');
  const surface = compact ? '[data-options-panel][data-full-page]' : '[data-game-detail="th06"]';
  const frame=node('#gameFrame'),panel=node(surface),url=currentUrl();
  const assertInactive = () => {
    assert.equal(node(surface),panel);
    assert.equal(panel.hasAttribute('inert'),true);
    if (compact) assert.equal(panel.dataset.state,'closed');
    else assert.equal(env.document.querySelector('[data-options-panel]'),null);
  };
  assert.equal(api.getTestSession().getRuntime().getSnapshot().launched,false);
  assertInactive();
  await React.act(async()=>env.document.exitFullscreen());await tick();
  assert.equal(f.fullscreen,null);assert.equal(playerOpen(),true);
  assert.equal(node('#gameFrame'),frame);assert.equal(currentUrl(),url);
  assertInactive();
  await back(); await until(() => !playerOpen(), 'Back closes unlaunched Player');
  await React.act(async () => {f.native.emit('ready');}); await tick();
  assert.equal(commands().includes('configure'), false); assert.equal(commands().includes('launch'), false);
  assert.equal(f.native.location.href, 'about:blank'); assert.equal(currentUrl(), '/?game=th06&keep=a%20b');
});

function enableCloudSessions({member = true, registration, onList, pending = []} = {}) {
  api.setCloudSavesEnabled(true);
  api.setAccountSessionResult(member ? {user: {username: 'alice', name: 'Alice'}} : null);
  const requests = [], reads = [], writes = [];
  const products = ['th06', 'th07'].map(game => ({
    id: game, game, multiplayer: false, files: ['score.dat'], requiredFiles: ['score.dat'], revision: 0,
  }));
  api.setAccountRequest(async (path, {signal}, body) => {
    const user = api.testAccountSession.getSnapshot().user?.username;
    requests.push(path);
    if (path === 'v1/me/cloud-saves') {
      reads.push(user);
      if (onList) await onList(signal);
      return {products, saves: [], pending, limits: {fileBytes: 4194304, totalBytes: 8388608, files: 6}};
    }
    writes.push({path, user, body, signal});
    const product = products.find(({id}) => path === `v1/me/cloud-saves/${id}/sessions`);
    if (product) {
      if (registration) await registration;
      signal.throwIfAborted();
      pending.push({product: product.id, ...body, startedAt: '2026-11-06T00:00:00.000Z'});
      return {started: true};
    }
    if (path.endsWith('/sessions/complete')) return {completed: true};
    throw Error('Unexpected cloud request ' + path);
  });
  return {requests, reads, writes};
}

const NativeFormData = globalThis.FormData;
const comparisonFiles = [['score.dat',[4,5,6]], [PRODUCT_GAMES.th06.storage.configFiles[0],[0,255,7]]];
async function withSaveComparison(entry, exercise, onPreview) {
  enableCloudSessions();
  const requests = [];
  const product = {id:'th06', game:'th06', multiplayer:false, files:comparisonFiles.map(([name])=>name), requiredFiles:['score.dat'], revision:1};
  const score = Uint8Array.of(7,8,9);
  const cloud = {product:'th06', revision:1, uploadedAt:'2026-11-05T00:00:00.000Z',
    files:[{name:'score.dat', bytes:score.length, sha256:createHash('sha256').update(score).digest('hex')}],
    statistics:{game:'th06', parserVersion:1, format:'test', complete:true, playtimeSeconds:null,
      applicationTimeSeconds:null, playCount:12, clearCount:null, loadouts:[], progress:[], warnings:[]}};
  api.setAccountRequest(async (path, {signal}, body) => {
    if (path === 'v1/me/cloud-saves') return {products:[product], saves:[cloud], limits:{fileBytes:4194304,totalBytes:8388608,files:6}};
    if (body instanceof FormData) {
      const files=await Promise.all(body.getAll('files').map(async file =>
        [file.name,Array.from(new Uint8Array(await file.arrayBuffer()))]));
      requests.push({path, user:api.testAccountSession.getSnapshot().user?.username, revision:body.get('baseRevision'),
        fields:[...body.keys()], files});
    }
    if (path.endsWith('/preview')) {
      await onPreview?.(signal);
      return {...cloud, statistics:{...cloud.statistics,playCount:731}};
    }
    if (path === 'v1/me/cloud-saves/th06/1/download') return new NativeBlob([zipSync({'score.dat':score})]);
    if (path === 'v1/me/cloud-saves/th06') return {...cloud,revision:2};
    throw Error('Unexpected request '+path);
  });
  let root, panel;
  globalThis.FormData = NativeFormData;
  try {
    await mountBrowser({seedPackages:['th06']});
    const session = api.getTestSession();
    await until(() => session.cloudSync && api.testAccountSession.getSnapshot().status === 'member', 'cloud sync is ready');
    await React.act(async () => {
      const database = await new Promise((resolve, reject) => {
        const open = env.window.indexedDB.open('/savesth06',21);
        open.onupgradeneeded = () => open.result.createObjectStore('FILE_DATA');
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      await new Promise((resolve, reject) => {
        const tx = database.transaction('FILE_DATA','readwrite');
        for (const [name,bytes] of [...comparisonFiles, ['unlisted.dat',[99]]])
          tx.objectStore('FILE_DATA').put({mode:0o100666,timestamp:1,contents:new Uint8Array(bytes)}, '/savesth06/'+name);
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
      });
      database.close();
    });
    if (entry === 'launch') await start();
    else {
      panel = env.document.body.appendChild(env.document.createElement('div'));
      root = createRoot(panel);
      await React.act(async () => root.render(React.createElement(api.CloudSaves,{readLocalSaves:session.readLocalSaves,sync:session.cloudSync})));
      await until(() => env.document.querySelector('.cloud-save-row'), 'the manager lists the save');
      await click('.cloud-save-row');
    }
    await until(() => env.document.querySelector('.decision-version details'), 'the local files are listed');
    await exercise(requests);
  } finally {
    globalThis.FormData = env.window.FormData;
    if (root) await React.act(async () => root.unmount());
    panel?.remove();
  }
}

for (const entry of ['management','launch']) test(`actual BrowserLauncher: cloud save preview requires a separate choice in ${entry}`, () =>
  withSaveComparison(entry, async requests => {
    const local = node('.decision-version');
    assert.deepEqual([...local.querySelectorAll('details li span')].map(el=>el.textContent),comparisonFiles.map(([name])=>name));
    assert.deepEqual(requests, [], 'viewing the comparison keeps the file on this device');
    assert.match(node('.decision-comparison button').textContent,/alice/);
    await click('.decision-comparison button');
    await until(() => local.textContent.includes('731'), 'the preview belongs to the local card');
    assert.deepEqual(requests,[{path:'v1/me/cloud-saves/th06/preview',user:'alice',revision:null,fields:['files','files'],files:comparisonFiles}]);
    if (entry === 'launch') {
      await click('#decisionCancel');
      await until(() => api.getTestSession().getRuntime().getSnapshot().launched, 'the local-only game starts');
      assert.equal(requests.length, 1);
    }
  }));

for (const intact of [true,false]) test(`actual BrowserLauncher: cloud restore double failure with original ${intact?'intact':'changed'}`, () =>
  withSaveComparison('launch', async requests => {
    const f=mounted, session=api.getTestSession();
    f.storedFiles=new Map(comparisonFiles);
    f.writeMode='fail';
    const respond=f.native.respond;
    let writes=0;
    f.native.respond=(message,response)=>{
      if (message.command==='write' && ++writes===1 && !intact)
        f.storedFiles.set(message.path,[99]); // A write may fail after modifying a file.
      respond(message,response);
    };
    const startAt=f.outbound.length;
    await click('#decisionConfirm');
    const expected=intact?'cloudSave.restoreFailed':'cloudSave.restoreIncomplete';
    await until(()=>session.cloudSync.getSnapshot()?.error,'the actual restore reports its recovery state');
    assert.equal(session.cloudSync.getSnapshot().error,expected);
    await until(()=>intact?session.getRuntime().getSnapshot().launched:!playerOpen(),'the launch follows the recovery result');
    const commands=f.outbound.slice(startAt);
    assert.deepEqual(commands.filter(m=>m.command==='write').map(m=>[m.path,m.bytes]),
      [['score.dat',[7,8,9]],['score.dat',[4,5,6]]]);
    assert.equal(writes,2);
    const synced=commands.findIndex(m=>m.command==='sync');
    assert.ok(synced>=0);
    assert.equal(commands[synced+1]?.command,'read');
    assert.equal(commands[synced+1]?.path,'score.dat');
    assert.equal(commands.some(m=>m.command==='launch'),intact);
    assert.deepEqual(requests,[]);
    assert.equal(f.downloads.length,0);
    if (intact) assert.equal(session.cloudSync.getRecoveries().length,0);
    else {
      assert.equal(commands.filter(m=>m.command==='sync').length,1,'closing must not sync unverified bytes again');
      assert.equal(node('#toastText').textContent,api.translate(session.getSnapshot().locale,expected));
      await until(()=>env.document.querySelector('.cloud-save-recovery button[data-original]'),'recovery offers the pre-write files');
      const description=node('.cloud-save-recovery').getAttribute('aria-describedby');
      assert.equal(env.document.getElementById(description)?.textContent,
        api.translate(session.getSnapshot().locale,'cloudSave.saveBeforeClosing'));
      await click('.cloud-save-recovery button[data-original]');
      await until(()=>f.downloads.length===1,'download requested');
      assert.equal(f.downloads[0].name,'th06-original-1.zip');
      const zip=unzipSync(new Uint8Array(await resolveObjectURL(f.downloads[0].url).arrayBuffer()));
      assert.deepEqual(Object.keys(zip),comparisonFiles.map(([name])=>name));
      for(const [name,bytes] of comparisonFiles) assert.deepEqual([...zip[name]],bytes);
      const [{id}]=session.cloudSync.getRecoveries();
      await React.act(async()=>{
        const pending=session.cloudSync.downloadRecovery(id);
        api.testAccountSession.confirmRecipient('alice',{user:{username:'bob',name:'Bob'}});
        await pending;
      });
      assert.equal(f.downloads.length,1,'a pending ZIP cannot cross accounts');
      assert.deepEqual(requests,[]);
    }
  }));

test('actual BrowserLauncher: a lost file session cannot report a verified cloud rollback', () =>
  withSaveComparison('launch', async requests => {
    const f=mounted, session=api.getTestSession();
    f.storedFiles=new Map(comparisonFiles);
    f.writeMode='hold';
    await click('#decisionConfirm');
    await until(()=>f.pendingWrite.length===1,'cloud replacement reaches the file session');
    await React.act(async()=>f.native.emit('exit',{status:'success'}));
    await until(()=>session.cloudSync.getSnapshot()?.error==='cloudSave.restoreUnverified','lost writer is marked for review');
    await until(()=>!playerOpen(),'lost file session cannot launch a game');
    const count=f.outbound.length;
    await React.act(async()=>f.native.respond(f.pendingWrite[0]));
    await tick();
    assert.deepEqual(f.outbound.slice(count).filter(m=>['write','sync','launch'].includes(m.command)),[]);
    assert.equal(session.cloudSync.getSnapshot()?.error,'cloudSave.restoreUnverified');
    assert.deepEqual(requests,[]);
  }));

test('actual BrowserLauncher: manual restore keeps the local original for retry only on this page and account', () =>
  withSaveComparison('management', async requests => {
    const f=mounted, session=api.getTestSession(), original=[4,5,6];
    f.writeMode='fail';
    const respond=f.native.respond;
    let writes=0;
    f.native.respond=(message,response)=>{
      if (message.command==='write') writes++;
      if (message.command==='read') {
        response=message.path!=='score.dat'?{ok:false,errno:44,error:'Absent'}
          :writes?{ok:false,error:'Local storage unavailable'}:{bytes:[...original]};
      }
      respond(message,response);
    };
    await click('.cloud-save-actions button');
    await until(()=>env.document.querySelector('#decisionDialog .decision-version details'),'manual comparison');
    await click('#decisionConfirm');
    const download='.cloud-save-recovery button[data-original]';
    await until(()=>env.document.querySelector(download),'manual recovery opens');
    assert.equal(writes,2);
    assert.equal(session.cloudSync.getSnapshot().error,'cloudSave.restoreUnverified');
    assert.equal(f.downloads.length,0);
    const anchor=env.window.HTMLAnchorElement.prototype;
    const save=anchor.click;
    let failedUrl;
    try {
      anchor.click=function(){failedUrl=this.href;throw Error('Download unavailable');};
      await click(download);
      await until(()=>env.document.querySelector('.cloud-save-recovery [role="alert"]'),'the download can be retried');
    } finally {anchor.click=save;}
    assert.ok(failedUrl);
    assert.equal(resolveObjectURL(failedUrl),undefined);
    await click('.cloud-save-recovery .ui-kit-dialog-close');
    await click('.cloud-save-reopen');
    await click(download);
    assert.equal(f.downloads.length,1);
    assert.equal(f.downloads[0].name,'score.dat');
    assert.deepEqual([...new Uint8Array(await resolveObjectURL(f.downloads[0].url).arrayBuffer())],original);
    const old=node(download), [{id}]=session.cloudSync.getRecoveries();
    await React.act(async()=>api.testAccountSession.confirmRecipient('alice',{user:{username:'bob',name:'Bob'}}));
    assert.deepEqual(session.cloudSync.getRecoveries(),[]);
    old.click();
    await session.cloudSync.downloadRecovery(id);
    assert.equal(f.downloads.length,1);
    assert.equal(env.document.querySelector('.cloud-save-reopen'),null);
    assert.deepEqual(requests,[]);
  }));

test('actual BrowserLauncher: cloud save preview never authorizes the separate manual overwrite', () =>
  withSaveComparison('management', async requests => {
    await click('.cloud-save-actions button');
    await until(() => env.document.querySelector('#decisionDialog .decision-version details'), 'manual comparison opens');
    assert.deepEqual(requests, []);
    await click('#decisionDialog .decision-comparison button');
    await until(() => node('#decisionDialog .decision-version').textContent.includes('731'), 'manual preview finishes');
    await click('#decisionCancel');
    await until(() => !node('#decisionDialog').open && !node('.cloud-save-row').disabled, 'the manual choice is cancelled');
    assert.equal(requests.length, 1);
    await click('.cloud-save-actions button');
    await until(() => env.document.querySelector('#decisionDialog .decision-version details'), 'manual comparison reopens');
    assert.doesNotMatch(node('#decisionDialog .decision-version').textContent,/731/);
    await click('#decisionSecondary');
    await until(() => requests.length === 2, 'the explicit overwrite sends a revision');
    assert.deepEqual(requests.map(({path,revision,fields,files}) => [path,revision,fields,files]),[
      ['v1/me/cloud-saves/th06/preview',null,['files','files'],comparisonFiles],
      ['v1/me/cloud-saves/th06','1',['baseRevision','files','files'],comparisonFiles],
    ]);
  }));

for (const change of ['row','account','dialog']) test(`actual BrowserLauncher: pending cloud save preview belongs to its ${change}`, async () => {
  let release, signal;
  const response = new Promise(resolve => {release = resolve;});
  await withSaveComparison(change === 'dialog' ? 'launch' : 'management', async requests => {
    await click('.decision-comparison button');
    await until(() => signal, 'the account receives the preview');
    if (change === 'row') {
      await click('.cloud-save-row');
      await click('.cloud-save-row');
      await until(() => env.document.querySelector('.decision-version details'), 'the same row is reopened');
    } else if (change === 'account') {
      api.setAccountSessionResult({user:{username:'bob',name:'Bob'}});
      await React.act(async () => env.window.dispatchEvent(new env.window.StorageEvent('storage',{key:'account-session-changed'})));
      await until(() => api.testAccountSession.getSnapshot().user?.username === 'bob', 'the account changed');
    } else {
      await click('#decisionCancel');
      await until(() => !node('#decisionDialog').open, 'the comparison closes');
    }
    assert.equal(signal.aborted, true);
    await React.act(async () => release());
    await tick();
    if (change === 'account') await click('.decision-comparison button');
    assert.equal(requests.length,1);
    assert.equal(requests[0].user,'alice');
    assert.ok(!env.document.querySelector('.decision-comparison')?.textContent.includes('731'));
  }, current => {signal = current; return response;});
});

test('actual BrowserLauncher: red mist starts and saves locally while session registration is pending', async () => {
  let release;
  const registration = new Promise(resolve => {release = resolve;});
  const {writes} = enableCloudSessions({registration});
  const f = await mountBrowser({seedPackages: ['th06']});
  const respond = f.native.respond;
  let launch;
  f.native.respond = (message, reply) => {
    if (message.command === 'launch') launch = message;
    else respond(message, reply);
  };
  try {
    await start();
    await until(() => launch, 'the game receives Start');
    assert.deepEqual(writes, [], 'an unacknowledged Start has no session');
    await React.act(async () => respond(launch));
    await until(() => writes.length > 0, 'the running game registers its session');
    const {deviceId, runId, baseRevision} = writes[0].body;
    assert.equal(writes[0].path, 'v1/me/cloud-saves/th06/sessions');
    assert.equal(writes[0].user, 'alice');
    assert.equal(baseRevision, 0);
    await React.act(async () => f.native.emit('first-frame'));
    f.syncMode = 'hold';
    await back();
    await until(() => f.pendingSync.length === 1, 'Back saves the running game');
    assert.equal(playerOpen(), true);
    await React.act(async () => f.native.respond(f.pendingSync[0]));
    await until(() => !playerOpen(), 'the local save is enough to exit');
    assert.equal(writes.length, 1);
    assert.equal(writes[0].signal.aborted, false);
    await React.act(async () => release());
    await until(() => writes.length > 1, 'the account receives the saved session after registration');
    assert.deepEqual(writes.map(({path, user}) => [path, user]), [
      ['v1/me/cloud-saves/th06/sessions', 'alice'],
      ['v1/me/cloud-saves/th06/sessions/complete', 'alice'],
    ]);
    assert.deepEqual(writes[1].body, {deviceId, runId, baseRevision});
  } finally {release();}
});

test('actual BrowserLauncher: cancelling local preparation never starts a cloud run', async () => {
  const {reads, writes} = enableCloudSessions();
  const f = await mountBrowser({autoReady: false, seedPackages: ['th06']});
  await start();
  await until(() => f.navigations.some(url => url !== 'about:blank') && reads.includes('alice'), 'local and cloud preparation begin');
  await back();
  await until(() => !playerOpen(), 'cancelled Player closes');
  await React.act(async () => f.native.emit('ready'));
  await tick();
  assert.equal(commands().includes('launch'), false);
  assert.deepEqual(writes, []);
});

for (const login of [true, false]) test('actual BrowserLauncher: an account change during fullscreen leaves local Start active, login=' + login, async () => {
  const {reads, writes} = enableCloudSessions({member: !login});
  const f = await mountBrowser({seedPackages: ['th06']});
  let releaseFullscreen;
  f.fullscreenReady = new Promise(resolve => {releaseFullscreen = resolve;});
  try {
    await start();
    await until(() => f.order.includes('fullscreen-enter'), 'fullscreen is pending');
    assert.equal(api.testAccountSession.getSnapshot().status, login ? 'guest' : 'member');
    assert.deepEqual(writes, []);
    api.setAccountSessionResult(login ? {user: {username: 'alice', name: 'Alice'}} : null);
    await React.act(async () => env.window.dispatchEvent(new env.window.StorageEvent('storage', {key: 'account-session-changed', newValue: 'other-tab'})));
    await until(() => api.testAccountSession.getSnapshot().status === (login ? 'member' : 'guest'), 'account change is confirmed');
    await React.act(async () => releaseFullscreen());
    await until(() => api.getTestSession().getRuntime().getSnapshot().launched, 'the installed game launches');
    assert.equal(playerOpen(), true);
    if (login) await until(() => writes.length > 0, 'the new login checks and registers the empty save');
    await React.act(async () => f.native.emit('first-frame'));
    await back();
    await until(() => !playerOpen(), 'the player exits locally');
    if (login) await until(() => writes.length > 1, 'the new login completes the session');
    assert.ok(login ? reads.includes('alice') : !reads.length);
    assert.deepEqual(writes.map(({path, user}) => [path, user]), login ? [
      ['v1/me/cloud-saves/th06/sessions', 'alice'],
      ['v1/me/cloud-saves/th06/sessions/complete', 'alice'],
    ] : []);
  } finally {releaseFullscreen();}
});

test('actual BrowserLauncher: warning cancel has no fullscreen/native side effect, repeated Start owns one launch', async () => {
  const f = await mountBrowser({seedPackages: ['th06']}); await openLaunchDecision(); await click('#decisionCancel');
  assert.equal(playerOpen(), false); assert.equal(f.navigations.length, 0); assert.equal(f.order.includes('fullscreen-enter'), false);
  assert.equal(node('#launch').disabled, false);
  await React.act(async () => {node('#launch').click(); node('#launch').click();}); await tick();
  assert.equal(node('#decisionDialog').open, true); await click('#decisionConfirm');
  await until(() => commands().includes('launch'), 'one confirmed Start launches');
  assert.equal(commands().filter(command => command === 'launch').length, 1);
  await back(); await until(() => !playerOpen(), 'cleanup through actual close');
});

test('actual BrowserLauncher: manual close exits fullscreen before retiring the native writer', async () => {
  const f = await mountBrowser({seedPackages: ['th06']}); await start();
  await until(() => api.getTestSession().getRuntime()?.getSnapshot().launched, 'the native writer has started');
  const index = f.order.length;
  await React.act(async () => {assert.equal(await api.getTestSession().requestRuntimeClose(), true);});
  const closing = f.order.slice(index);
  assert.ok(closing.includes('sync'));
  assert.ok(closing.indexOf('sync') < closing.indexOf('fullscreen-exit'));
  assert.ok(closing.indexOf('fullscreen-exit') < closing.indexOf('native-retired'));
  assert.equal(playerOpen(), false);
});

test('actual BrowserLauncher: failed native sync offers Stay and retry without retiring the save writer', async () => {
  const f = await mountBrowser({initial:'/en.html?game=th06&keep=a%20b', host:installedHost(['th06']), seedPackages:['th06']});
  await start(); await until(() => commands().includes('launch'), 'launch ACK');
  const source = f.native.location.href, frame = node('#gameFrame'), previous = currentUrl(); f.syncMode = 'fail';
  await back(); await until(() => node('#decisionDialog').open, 'original save-failure decision appears');
  assert.match(node('#decisionMessage').textContent, /Synthetic native sync failure/);
  assert.equal(node('#decisionCancel').textContent, 'Stay in game');
  await click('#decisionCancel'); assert.equal(playerOpen(), true); assert.equal(currentUrl(), previous);
  assert.equal(f.native.location.href, source); assert.equal(node('#gameFrame'), frame);
  f.syncMode = 'auto'; await back(); await until(() => !playerOpen(), 'retry sync allows navigation');
  assert.equal(commands().filter(command => command === 'sync').length, 2); assert.equal(node('#gameFrame'), frame);
});

test('actual BrowserLauncher: mounted player input is gated by launch and removed after native Exit', async () => {
  const f = await mountBrowser({seedPackages: ['th06']});
  const key = type => env.window.dispatchEvent(new env.window.KeyboardEvent(type, {code: 'KeyZ', key: 'z', keyCode: 90, bubbles: true, cancelable: true}));
  await React.act(async () => {key('keydown'); key('keyup');});
  assert.equal(commands().includes('keyboard'), false);
  await start(); await until(() => commands().includes('launch'), 'launch ACK');
  await React.act(async () => {key('keydown'); key('keyup');});
  assert.deepEqual(f.outbound.filter(message => message.command === 'keyboard').map(message => [message.code, message.down]), [['KeyZ', true], ['KeyZ', false]]);
  await React.act(async () => {f.native.emit('exit', {status: 'success'});}); await until(() => !playerOpen(), 'native Exit removed input owner');
  const count = f.outbound.filter(message => message.command === 'keyboard').length;
  await React.act(async () => {key('keydown'); key('keyup');});
  assert.equal(f.outbound.filter(message => message.command === 'keyboard').length, count);
});

test('actual BrowserLauncher: same-card reopen preserves session-only settings and disclosure when durable storage is blocked', async () => {
  const f = await mountBrowser({initial: '/en.html?game=th06', blockStorage: true, actualHistory: true});
  await click('#gameSettingsOpen');
  await openGameSettingsGroup('displayOptions');
  assert.equal(node('#focusHitboxToggle').closest('[hidden],[inert]'), null);
  assert.equal(node('#focusHitboxToggle').getAttribute('aria-checked'), 'false');
  assert.equal(node('#mobileOptionsToggle').getAttribute('aria-expanded'), 'true');
  await click('#focusHitboxToggle'); await click('#mobileOptionsToggle');
  assert.equal(node('#focusHitboxToggle').getAttribute('aria-checked'), 'true');
  assert.equal(node('#mobileOptionsToggle').getAttribute('aria-expanded'), 'false');
  await click('#libraryBack');
  await click('[data-book-category="all"]'); await until(() => !visibleOptions(), 'options close');
  await click('.book-grid [data-book-product="th06"]');
  await until(() => !!visibleOptions(), 'same selected product reopens');
  assert.equal(node('#status').textContent, 'Selected 東方紅魔郷');
  assert.equal(node('#toast').getAttribute('aria-hidden'), 'true', 'selection is announced without opening a toast');
  await click('#gameSettingsOpen');
  assert.equal(node('#focusHitboxToggle').getAttribute('aria-checked'), 'true');
  assert.equal(node('#mobileOptionsToggle').getAttribute('aria-expanded'), 'false');
  assert.equal(JSON.parse(f.storage.getItem(api.gamePreferenceStorageKey('th06'))).options.focusHitboxEnabled, undefined);
});

async function putLocalFiles(root, files) {
  const db = await new Promise((resolve, reject) => {
    const open = env.window.indexedDB.open(root, 21);
    open.onupgradeneeded = () => open.result.createObjectStore('FILE_DATA');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction('FILE_DATA', 'readwrite');
      for (const [path, bytes] of Object.entries(files)) {
        tx.objectStore('FILE_DATA').put({mode: 0o100666, timestamp: 1, contents: Uint8Array.from(bytes)}, root + '/' + path);
      }
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
  } finally {db.close();}
}

test('actual BrowserLauncher: TH16 keeps the queued directory and owner across account changes', async () => {
  enableCloudSessions();
  const game = 'th16', name = 'scoreth16.dat', key = 'eagler-cloud-sync-v1:save:' + game;
  const product = {id:game, game, multiplayer:false, files:[name], requiredFiles:[name], revision:0};
  const uploads = [];
  let unblock, listing;
  const hold = new Promise(resolve => {unblock = resolve;});
  api.setAccountRequest(async (path, {signal}, body) => {
    if (path === 'v1/me/cloud-saves') {
      listing = signal;
      await hold;
      return {products:[product], saves:[], pending:[], limits:{fileBytes:4194304,totalBytes:8388608,files:6}};
    }
    assert.equal(path, 'v1/me/cloud-saves/th16');
    const owner = api.testAccountSession.getSnapshot().user?.username;
    const file = body.get('files');
    const bytes = new Uint8Array(await file.arrayBuffer());
    uploads.push([owner, body.get('baseRevision'), file.name, ...bytes]);
    return {product:game,revision:1,uploadedAt:'2026-11-05T00:00:00.000Z',
      files:[{name,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}],
      statistics:{game,parserVersion:1,format:'test',complete:true,playtimeSeconds:null,
        applicationTimeSeconds:null,playCount:1,clearCount:null,loadouts:[],progress:[],warnings:[]}};
  });
  const account = async username => {
    api.setAccountSessionResult({user:{username,name:username}});
    await React.act(async () => env.window.dispatchEvent(new env.window.StorageEvent('storage',{key:'account-session-changed'})));
    await until(() => api.testAccountSession.getSnapshot().user?.username === username, 'login as ' + username);
  };
  const prior = globalThis.FormData;
  globalThis.FormData = NativeFormData;
  try {
    const host = developmentAcquisitionHost([game]);
    host.shared.testBuild = true;
    const language = {id:'lang_zh-hans', title:'简体中文', pack:{url:'lang/zh.zip',bytes:2,runtimeVersion:'fixture',sha256:'a'.repeat(64),files:1}};
    host.games[game].languages.push(language);
    host.games[game].languageOptions.push(language);
    const f = await mountBrowser({initial:'/en.html?game=th16&test',host,seedStorage(storage) {
      storage.values.set(api.languagePreferenceStorageKey(game), 'ja');
    }});
    const session = api.getTestSession();
    assert.equal(session.settings.getSnapshot().context.productId, game);
    await until(() => session.cloudSync && api.testAccountSession.getSnapshot().status === 'member', 'cloud sync ready');
    await React.act(async () => putLocalFiles('/savesth16', {['jp/'+name]:[22], ['chs/'+name]:[33]}));
    const local = async selected => {
      let file;
      await React.act(async () => {[file] = await session.readLocalSaves(game, [name], selected);});
      return [...new Uint8Array(await file.arrayBuffer())];
    };
    assert.deepEqual(await local(), [22]);
    const journal = {owner:'alice',product:game,revision:0,language:'ja',runId:crypto.randomUUID(),fingerprint:'',verifiedBase:true};
    f.storage.setItem(key,JSON.stringify(journal));
    await React.act(async () => {session.settings.setLanguage('lang_zh-hans');});
    assert.equal(session.settings.getSnapshot().language,'lang_zh-hans');
    assert.deepEqual(await local(),[33]);
    listing = undefined;
    let first;
    await React.act(async () => {first = session.cloudSync.flush();});
    await until(() => listing, 'queued upload starts listing');
    await account('bob');
    assert.equal(listing.aborted, true);
    unblock();
    await first;
    await React.act(async () => {await session.cloudSync.flush();});
    assert.deepEqual(uploads, []);
    assert.deepEqual(JSON.parse(f.storage.getItem(key)), journal);
    await account('alice');
    await React.act(async () => {await session.cloudSync.flush();});
    await until(() => !session.cloudSync.hasLocalPending(game), 'original owner completes the queued upload');
    await React.act(async () => {await session.cloudSync.flush();});
    assert.deepEqual(uploads, [['alice','0',name,22]]);
    assert.deepEqual(await local('ja'),[22]);
    assert.deepEqual(await local(),[33]);
    const saved = JSON.parse(f.storage.getItem(key));
    assert.deepEqual([saved.owner,saved.language,saved.revision,saved.runId],['alice','ja',1,null]);
  } finally {unblock(); globalThis.FormData = prior;}
});


for (const [product, entry] of [['th07','settings'], ['th07mp','settings'], ['th07','manager']]) {
  test(`actual BrowserLauncher: ${entry} downloads the original ${product} file without an installation`, async () => {
    const f = await mountBrowser({initial: '/en.html?game='+product, host: subsetHost(['th07'])});
    const frame = node('#gameFrame'), previous = currentUrl(), before = f.navigations.length;
    const normal = [0x50,0x31,0,255,0x4b], multiplayer = [0x50,0x32,0,255,0x4b];
    await React.act(async () => {
      await putLocalFiles('/savesth07', {'score.dat':normal});
      await putLocalFiles('/savesth07-multiplayer', {'score.dat':multiplayer});
    });
    if (entry === 'manager') {
      await click('#gamePackageImport');
      await click('.local-resource-manager .settings-navigation-row:last-child');
      const button = '.local-file-list button[aria-label="Download score.dat"]';
      await until(() => env.document.querySelector(button), 'score listed');
      await click(button);
    } else {
      if (product === 'th07') {
        await click('#gameSettingsOpen');
        await openGameSettingsGroup('fileOptions');
      }
      await click('[data-action="export-save"]');
    }
    await until(() => f.downloads.length === 1, 'local score downloaded');
    assert.equal(f.downloads[0].name,'score.dat');
    const blob = resolveObjectURL(f.downloads[0].url);
    assert.equal(blob.type,'application/octet-stream');
    assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())],product === 'th07' ? normal : multiplayer);
    assert.equal(f.navigations.length,before);
    assert.equal(commands().length,0);
    assert.equal(playerOpen(),false);
    if (entry === 'settings') assert.equal(currentUrl(),previous);
    assert.equal(node('#gameFrame'),frame);
  });
}


for (const [product, name, files, omitted] of [
  ['th15','scoreth15.zip',{'scoreth15.dat':[1,2,3],'autosave/save0_0.dat':[4,5],'autosave/save3_4.dat':[254,0]},'autosave/save4_0.dat'],
  ['hsob','hsob-save.zip',{'Package_common_SaveData.dat':[82,80],'Package_common_Config.dat':[1],'config.dat':[9,0]},'Main_replay01.dat'],
  ['th09mp',/^th09-replay-\d{4}-\d{2}-\d{2}\.zip$/,{
    'replay/match/th9_01.rpy':[84,57,82],
    'replay/match/th9_01.json':strToU8(JSON.stringify({schema:'eagler-touhou/th09-match-replay/1',names:['甲','乙'],startedAt:1000,frames:600,winner:1})),
  },'replay/match/th9_02.json'],
]) test(`actual BrowserLauncher: committed ${product} archive includes only matching files`, async () => {
  const host = developmentAcquisitionHost([product.replace(/mp$/,'')]);
  host.shared.testBuild = true;
  if (product === 'hsob') {
    const entry = host.games.hsob;
    delete entry.gameData.source;
    entry.offlineCompatibility = structuredClone(siteManifest('import').games.th06.offlineCompatibility);
    entry.offlineCompatibility.runtimeCompatibility.dataLayout = entry.gameData.layout;
  }
  const f = await mountBrowser({initial:'/en.html?game='+product+'&test',host});
  const root = product === 'hsob' ? '/savehsob' : '/saves'+product;
  await React.act(async () => {await putLocalFiles(root,{...files,[omitted]:[0]});});
  if (!product.endsWith('mp')) await click('#gameSettingsOpen');
  await click(product==='th09mp'?'[data-action="export-replay"]':'[data-action="export-save"]');
  await until(()=>f.downloads.length===1,'archive downloaded');
  const download = f.downloads[0], blob = resolveObjectURL(download.url);
  if (typeof name === 'string') assert.equal(download.name,name);
  else assert.match(download.name,name);
  assert.equal(blob.type,'application/zip');
  const entries = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  assert.deepEqual(Object.keys(entries).sort(),Object.keys(files).sort());
  for (const [path,expected] of Object.entries(files)) assert.deepEqual([...entries[path]],[...expected]);
  assert.equal(commands().length,0);
});


async function delayScoreRead(root) {
  const db = env.window.indexedDB, open = db.open.bind(db);
  let resume;
  db.open = (...args) => {
    const request = open(...args);
    if (args[0] === root) {
      db.open = open;
      request.addEventListener('success', event => {
        event.stopImmediatePropagation();
        resume = () => request.onsuccess(event);
      });
    }
    return request;
  };
  await click('[data-action="export-save"]');
  await until(()=>resume,'read waiting on IndexedDB');
  return () => resume();
}

async function seedLegacyRuntime(game, epoch = 1) {
  const {generation} = await api.readCurrentPackageGeneration(game);
  await api.retainPackageGeneration(game, generation.id, {leaseId: `runtime-${game}-${epoch}-abc123`});
}

async function mountSoloForLeaseCheck(game, {legacy = false} = {}) {
  const f = await mountBrowser({initial:'/en.html?game=' + game, autoReady:false,
    host:developmentAcquisitionHost([game]), seedPackages:[game], seedStorage(storage) {
      storage.values.set(api.gamePreferenceStorageKey(game), JSON.stringify({music:'none', options:{touchEnabled:false, thpracEnabled:false}}));
    }});
  if (legacy) await React.act(async () => seedLegacyRuntime(game));
  return f;
}

for (const game of ['th08', 'th10']) test(`${game} first save migration waits for confirmation of a legacy runtime lease`, async () => {
  const f = await mountSoloForLeaseCheck(game, {legacy:true});
  // Exercise both an existing save without the marker and a first-ever mount.
  if (game === 'th08') await putLocalFiles('/savesth08', {'previous.bin':[7]});
  const session = api.getTestSession();
  const navigated = () => f.navigations.some(url => url !== 'about:blank');
  const warning = async () => {
    await start();
    await until(() => navigated() || node('#decisionDialog').open, 'migration check before game navigation');
    assert.equal(navigated(), false, 'the game can migrate files before sending ready');
    assert.deepEqual(commands(), []);
    assert.equal(node('#decisionTitle').textContent, api.translate('en', 'cloudSave.legacyMigrationTitle'));
    assert.equal(node('#decisionMessage').textContent, api.translate('en', 'cloudSave.legacyMigrationWarning'));
    assert.equal(node('#decisionConfirm').textContent, api.translate('en', 'cloudSave.legacyMigrationContinue'));
  };

  await warning();
  await click('#decisionCancel');
  await until(() => !playerOpen() && !node('#launch').disabled, 'cancelling returns to Start');
  assert.equal(navigated(), false);
  assert.equal(session.startupError.getSnapshot().open, false);

  await warning();
  await click('#decisionConfirm');
  await until(navigated, 'the confirmed game may now open');
  const firstDocument = f.native.document;
  // Only TH08 gets a second old tab while the new game is loading.
  if (game === 'th08') await React.act(async () => seedLegacyRuntime(game, 2));
  // The real shell commits this marker before reporting ready.
  await putLocalFiles('/saves' + game, {'.migration-v3':[1]});
  await React.act(async () => f.native.emit('ready'));
  if (game === 'th08') {
    await until(() => node('#decisionDialog').open || commands().includes('launch'), 'check the later lease before launch');
    assert.equal(node('#decisionTitle').textContent, api.translate('en', 'cloudSave.legacyMigrationTitle'));
    assert.deepEqual(commands(), [], 'the potentially stale document must never be configured');
    await click('#decisionConfirm');
    await until(() => f.native.document !== firstDocument && f.native.location.href !== 'about:blank',
      'a fresh document reads the saves after the second confirmation');
    await React.act(async () => f.native.emit('ready'));
  }
  await until(() => session.getRuntime().getSnapshot().launched, 'first migration completes');
  assert.equal(commands().filter(command => command === 'launch').length, 1);
  await back();
  await until(() => (!playerOpen() && !node('#launch').disabled) || node('#decisionDialog').open,
    'exit after the first migration');
  assert.equal(node('#decisionDialog').open, false, 'the same leases were already confirmed during migration');

  const before = f.navigations.length;
  await start();
  await until(() => f.navigations.slice(before).some(url => url !== 'about:blank') || node('#decisionDialog').open,
    'the same old record does not require confirmation after migration');
  assert.equal(node('#decisionDialog').open, false);
  await React.act(async () => f.native.emit('ready'));
  await until(() => commands().filter(command => command === 'launch').length === 2, 'restart after migration');
});

async function checkSoloWriterAvailability(game, available) {
  const {navigator, localStorage} = env.window;
  const product = await api.acquireProductSaveLock(game, navigator.locks, localStorage);
  const writer = await api.reserveSaveWriter(env.window, api.runtimeSaveKey(game, 'normal'));
  try {
    assert.equal(!!product, available, 'another launcher requesting the product lock');
    assert.equal(!!writer, available, 'another launcher requesting the save writer');
  } finally {
    product?.release();
    writer?.release();
  }
}

async function launchSoloForLeaseCheck(game, options) {
  const f = await mountSoloForLeaseCheck(game, options);
  // TH09 has no migration, so its save never needs a marker.
  if (game !== 'th09') await React.act(async () => putLocalFiles('/saves' + game, {'.migration-v3':[1]}));
  await start();
  await until(() => f.native.location.href !== 'about:blank' || node('#decisionDialog').open, 'solo navigation');
  assert.equal(node('#decisionDialog').open, false);
  await React.act(async () => f.native.emit('ready'));
  const session = api.getTestSession();
  await until(() => session.getRuntime().getSnapshot().launched, 'solo launch');
  return {f, session};
}

for (const game of ['th08', 'th09', 'th10']) test(`${game} legacy runtime lease allows solo play and prompts before saving on exit`, async () => {
  const {f, session} = await launchSoloForLeaseCheck(game, {legacy:true});
  const gameDocument = f.native.document;
  f.syncMode = 'hold';
  const warning = async () => {
    await until(() => node('#decisionDialog').open || f.pendingSync.length, 'exit checks for legacy tabs');
    assert.equal(f.pendingSync.length, 0, 'wait for confirmation before starting a save');
    assert.equal(node('#decisionTitle').textContent, api.translate('en', 'cloudSave.legacyExitTitle'));
    assert.equal(node('#decisionMessage').textContent, api.translate('en', 'cloudSave.legacyExitWarning'));
    assert.equal(node('#decisionConfirm').textContent, api.translate('en', 'cloudSave.legacyExitContinue'));
    assert.equal(node('#decisionCancel').textContent, api.translate('en', 'action.stayInGame'));
  };

  await click('.touch-utility-row .game-settings-toggle');
  await until(() => !!env.document.querySelector('.game-settings-popover'), 'settings opened');
  await click('.game-settings-exit');
  await warning();
  await click('#decisionCancel');
  await until(() => !node('#decisionDialog').open && session.getRuntime().getSnapshot().launched, 'Stay in game');
  assert.equal(playerOpen(), true);
  assert.equal(f.native.document, gameDocument);
  assert.equal(f.pendingSync.length, 0);
  await checkSoloWriterAvailability(game, false);

  await back();
  await warning();
  await click('#decisionConfirm');
  await until(() => f.pendingSync.length === 1, 'confirmed exit starts the native save');
  assert.equal(f.native.document, gameDocument);
  await React.act(async () => f.native.respond(f.pendingSync.shift()));
  await until(() => !playerOpen() && !node('#launch').disabled, 'successful save closes the game');
  assert.equal(commands().filter(command => command === 'sync').length, 1);
  await checkSoloWriterAvailability(game, true);
});

for (const game of ['th08', 'th09', 'th10']) test(`${game} title Quit keeps both locks until the old tab warning is acknowledged`, async () => {
  const {f} = await launchSoloForLeaseCheck(game);
  await React.act(async () => f.native.emit('first-frame'));
  await React.act(async () => seedLegacyRuntime(game));
  const previous = currentUrl();
  await React.act(async () => f.native.emit('exit', {status:'success', code:0}));
  await until(() => node('#decisionDialog').open || !playerOpen(), 'successful native Quit checks for old tabs');
  assert.equal(node('#decisionDialog').open, true);
  assert.equal(node('#decisionTitle').textContent, api.translate('en', 'cloudSave.legacyQuitTitle'));
  assert.equal(node('#decisionMessage').textContent, api.translate('en', 'cloudSave.legacyQuitWarning'));
  assert.equal(node('#decisionConfirm').textContent, api.translate('en', 'cloudSave.legacyQuitContinue'));
  assert.equal(env.document.querySelector('#decisionCancel'), null, 'the game has already exited');
  // Escape dispatches a cancel event on a modal dialog. It is not an acknowledgement.
  await React.act(async () => node('#decisionDialog').dispatchEvent(new env.window.Event('cancel', {cancelable:true})));
  await tick();
  await until(() => node('#decisionDialog').open || !playerOpen(), 'the warning survives Escape');
  assert.equal(node('#decisionDialog').open, true);
  await checkSoloWriterAvailability(game, false);
  assert.equal(commands().includes('sync'), false, 'there is no live receiver after native Quit');
  await click('#decisionConfirm');
  await until(() => !node('#decisionDialog').open && !playerOpen() && !node('#launch').disabled, 'return to the game in the library');
  assert.equal(currentUrl(), previous);
  assert.equal(commands().includes('sync'), false);
  assert.equal(commands().filter(command => command === 'launch').length, 1);
  await checkSoloWriterAvailability(game, true);
});

for (const [game, scenario, exit] of [
  ['th09', 'no other tab', {status:'success'}],
  ['th10', 'current leases', {status:'success'}],
  ['th08', 'nonzero code', {status:'success', code:1}],
  ['th09', 'abnormal exit', {status:'error'}],
]) test(`${game} title Quit skips the old tab warning for ${scenario}`, async () => {
  const {f} = await launchSoloForLeaseCheck(game);
  if (scenario === 'current leases') await React.act(async () => {
    const {generation} = await api.readCurrentPackageGeneration(game);
    for (const mode of ['normal', 'multiplayer'])
      await api.retainPackageGeneration(game, generation.id, {leaseId:`runtime-${game}-${mode}-2-abc123`});
  });
  else if (scenario !== 'no other tab') await React.act(async () => seedLegacyRuntime(game));
  await React.act(async () => f.native.emit('exit', exit));
  await until(() => !playerOpen() || node('#decisionDialog').open, 'native exit returns without confirmation');
  assert.equal(node('#decisionDialog').open, false);
  assert.equal(commands().includes('sync'), false);
  await checkSoloWriterAvailability(game, true);
});

test('th09 title Quit from a multiplayer game check returns to its room despite a legacy solo lease', async () => {
  const f = await mountBrowser({initial:'/en.html?game=th09mp&mpRoom=1234', ...mountedRoomFixture('th09'), socketBoundary:true});
  const session = api.getTestSession();
  await until(() => f.sockets.length, 'room transport');
  const socket = f.sockets[0], clientId = new URL(socket.url).searchParams.get('lobby');
  await React.act(async () => {
    socket.open();
    socket.message({type:'state', room:{code:'1234', playerCount:2, difficulty:1, phase:'lobby', startSerial:0,
      seats:[{clientId, name:'A', loadout:0, ready:false}, null], spectators:[]}});
  });
  await until(() => session.room.service.getSnapshot().preparation?.status === 'ready', 'room game check available', 15_000);
  await click('[data-mp-seat="0"] .mp-seat-edit');
  await click('#mpCheckGame');
  await until(() => session.getRuntime().getSnapshot().launched, 'room game check launched');
  assert.equal(session.getRuntime().getSnapshot().runtimeVariant, 'multiplayer');
  await React.act(async () => f.native.emit('first-frame'));
  await React.act(async () => seedLegacyRuntime('th09'));
  await React.act(async () => f.native.emit('exit', {status:'success', code:0}));
  await until(() => (!session.getSnapshot().playerOpen && !session.getRuntime().getSnapshot().launched) ||
    node('#decisionDialog').open, 'return to room without a solo warning');
  assert.equal(node('#decisionDialog').open, false);
  assert.equal(session.room.service.getSnapshot().room.code, '1234');
  assert.equal(node('#player').classList.contains('room-workspace'), true);
});

for (const game of ['th08', 'th09', 'th10']) test(`${game} legacy runtime lease does not block the separate room save`, async () => {
  const f = await mountBrowser({initial:'/en.html?game=' + game + 'mp&mpRoom=1234', ...mountedRoomFixture(game),
    holdHost:true, socketBoundary:true, nativeRoomPreview:true});
  await React.act(async () => seedLegacyRuntime(game));
  await acceptHeldHost(f);
  await until(() => f.sockets.length, 'room transport');
  const socket = f.sockets[0];
  await React.act(async () => {
    socket.open();
    socket.message({type:'state', room:{playerCount:2, difficulty:1, phase:'lobby', seats:[null, null], spectators:[]}});
  });
  await until(() => api.getTestSession().getRuntime().getSnapshot().roomPreview || node('#decisionDialog').open,
    'multiplayer preview', 15_000);
  assert.equal(node('#decisionDialog').open, false);
  assert.match(f.native.location.href, /runtimeVariant=multiplayer/);
  await click('#mpLeaveRoom');
  await until(() => !api.getTestSession().room.service.getSnapshot().room || node('#decisionDialog').open,
    'leaving the room uses its own save');
  assert.equal(node('#decisionDialog').open, false);
});

for (const [game, cloud, legacy = false] of [
  ['th08', 'disabled'], ['th09', 'guest'], ['th10', 'disabled'], ['th10', 'unavailable'],
  ['th08', 'guest', true], ['th10', 'unavailable', true],
]) test(`actual BrowserLauncher: ${game} keeps the first solo save writer until exit (cloud ${cloud})${legacy ? ' with a previous launcher' : ''}`, async t => {
  const solo = 'eagler:solo-save:/saves' + game, product = 'eagler-cloud-sync-v1:product:' + game;
  const key = legacy ? product : solo;
  const navigator = env.window.navigator, previous = Object.getOwnPropertyDescriptor(navigator, 'locks');
  const held = new Set(), exit = Promise.withResolvers();
  const locks = {async request(name, options, run) {
    if (typeof options === 'function') return options({name});
    if (name !== solo && name !== product) return run({name});
    assert.deepEqual(options, {mode:'exclusive', ifAvailable:true});
    if (held.has(name)) return run(null);
    held.add(name);
    try {return await run({name});} finally {held.delete(name);}
  }};
  Object.defineProperty(navigator, 'locks', {configurable:true, value:locks});
  t.onTestFinished(() => {
    exit.resolve();
    if (previous) Object.defineProperty(navigator, 'locks', previous);
    else delete navigator.locks;
  });
  if (cloud !== 'disabled') enableCloudSessions({member:false});
  if (cloud === 'unavailable') {
    // Let the real cloud service fail during initialization, before it can reserve a product.
    const channel = Object.getOwnPropertyDescriptor(env.window, 'BroadcastChannel');
    t.onTestFinished(() => {
      if (channel) Object.defineProperty(env.window, 'BroadcastChannel', channel);
      else delete env.window.BroadcastChannel;
    });
    env.window.BroadcastChannel = class {constructor() {throw Error('Cloud sync could not initialize');}};
  }
  const first = locks.request(key, {mode:'exclusive', ifAvailable:true}, () => exit.promise);
  const f = await mountBrowser({initial:'/en.html?game=' + game, autoReady:false,
    host:developmentAcquisitionHost([game]), seedPackages:[game], seedStorage(storage) {
      storage.values.set(api.gamePreferenceStorageKey(game), JSON.stringify({music:'none', options:{touchEnabled:false, thpracEnabled:false}}));
    }});
  const session = api.getTestSession();
  assert.equal(Boolean(session.cloudSync), cloud === 'guest');
  await start();
  // A fresh TH08/10 document can migrate and write IDBFS before sending ready.
  const navigated = () => f.navigations.some(url => url !== 'about:blank');
  await until(() => navigated() || node('#decisionDialog').open || session.startupError.getSnapshot().open, 'check save ownership before mounting');
  assert.equal(navigated(), false, 'the second page cannot even mount a game that might migrate saves');
  assert.equal(session.startupError.getSnapshot().open, false);
  assert.equal(node('#decisionDialog').open, true);
  assert.equal(node('#decisionTitle').textContent, 'Another tab is still open');
  assert.equal(node('#decisionMessage').textContent, 'Close the game in the other tab, then start it here.');
  assert.equal(node('#decisionConfirm').textContent, 'Stop and check');
  await click('#decisionConfirm');
  await until(() => !playerOpen() && !node('#launch').disabled, 'the second page returns to Start');
  assert.equal(navigated(), false);
  assert.deepEqual(commands(), []);
  assert.deepEqual(held, new Set([key]), 'stopping this attempt only releases the second page’s locks');

  exit.resolve();
  await first;
  await start();
  await until(navigated, 'Start retries after the first page exits');
  assert.deepEqual(held, new Set([solo, product]), 'new writer owns both save locks before ready');
  await React.act(async () => f.native.emit('ready'));
  await until(() => session.getRuntime().getSnapshot().launched, 'retry opens the game');
  assert.equal(commands().filter(command => command === 'launch').length, 1);
  if (legacy) {
    f.syncMode = 'fail';
    await back();
    await until(() => node('#decisionDialog').open, 'save error before retirement');
    assert.match(node('#decisionMessage').textContent, /Synthetic native sync failure/);
    await click('#decisionCancel');
    assert.equal(playerOpen(), true);
    assert.deepEqual(held, new Set([solo, product]), 'remaining in the game retains both locks');
  }
  f.syncMode = 'hold';
  await back();
  await until(() => f.pendingSync.length === 1 || node('#decisionDialog').open, 'Back waits for the active game to save');
  assert.equal(node('#decisionDialog').open, false, 'no old runtime lease, no exit confirmation');
  assert.deepEqual(held, new Set([solo, product]));
  await React.act(async () => f.native.respond(f.pendingSync.shift()));
  await until(() => !playerOpen() && !held.size, 'save and exit release the writer');
});

for (const [game, accounts, occupied] of [
  ['th11', false, 'local'], ['th15', true, 'product'], ['th17', true, 'local'], ['th20', false, 'product'],
  ['th15', true, 'restart'],
]) test(`actual BrowserLauncher: ${game} temporary solo copy (${occupied}) skips cloud and keeps its warning until exit`, async t => {
  const product = 'eagler-cloud-sync-v1:product:' + game, local = 'eagler:solo-save:/saves' + game;
  const update = occupied === 'restart' ? Promise.withResolvers() : null;
  const first = occupied === 'product' ? product : local, held = new Set(update ? [] : [first]);
  let claimOnRelease = false;
  const navigator = env.window.navigator, previous = Object.getOwnPropertyDescriptor(navigator, 'locks');
  Object.defineProperty(navigator, 'locks', {configurable:true, value:{async request(name, options, run) {
    if (typeof options === 'function') return options({name});
    if (name !== local && name !== product) return run({name});
    assert.deepEqual(options, {mode:'exclusive', ifAvailable:true});
    if (held.has(name)) return run(null);
    held.add(name);
    try {return await run({name});} finally {
      // Another tab opens local files between the old and new game documents.
      if (!claimOnRelease || name !== local) held.delete(name);
    }
  }}});
  t.onTestFinished(() => {
    if (previous) Object.defineProperty(navigator, 'locks', previous);
    else delete navigator.locks;
  });
  const cloud = accounts ? enableCloudSessions() : null;
  let oldProgram = game === 'th11';
  const fixture = mountedRoomFixture(game);
  if (update) {
    fixture.host.profile = 'web-validation-test';
    delete fixture.host.games[game].gameData.source;
  }
  const f = await mountBrowser({...fixture, initial:'/en.html?game=' + game, autoReady:false,
    fetchBoundary(url) {
      if (update && url.pathname.endsWith('/release-catalog.json')) return Response.json({
        schema:'eagler-touhou/release-catalog/1', games:{[game]:{revision:'published-next', descriptor:game + '.package.json'}}});
      if (update && url.pathname.endsWith('/' + game + '.package.json')) return update.promise;
      if (url.pathname.endsWith('/shell.mjs')) return new Response(oldProgram ? '// old program' : 'export const temporarySaveVersion=1;\n');
    },
    seedStorage(storage) {
      storage.values.set(api.gamePreferenceStorageKey(game), JSON.stringify({music:'none', options:{touchEnabled:false, thpracEnabled:false}}));
    }});
  const session = api.getTestSession(), runtime = session.getRuntime();
  assert.equal(Boolean(session.cloudSync), accounts);
  let requests = cloud?.requests.slice();
  if (oldProgram) {
    await start();
    await until(() => node('#decisionDialog').open, 'old program cannot safely load a copy');
    assert.equal(node('#decisionTitle').textContent, 'Another tab is still open');
    assert.equal(f.navigations.some(url => url !== 'about:blank'), false);
    await click('#decisionConfirm');
    await until(() => !playerOpen() && !node('#launch').disabled, 'return to start');
    oldProgram = false;
  }
  await start();
  await until(() => f.native?.envelope, 'first document');
  if (update) {
    const epoch = f.native.envelope.epoch;
    assert.equal(new URL(f.native.location.href).searchParams.get('saveOwner'), '1');
    await React.act(async () => f.native.emit('ready'));
    await until(() => runtime.getSnapshot().launched, 'original writable launch');
    await React.act(async () => f.native.emit('first-frame'));
    assert.deepEqual(held, new Set([local, product]));
    await React.act(async () => {
      const installed = await api.readCurrentPackageGeneration(game);
      update.resolve(Response.json({...installed.generation.descriptor, revision:'published-next'}));
    });
    await until(() => node('#decisionDialog').open, 'update ready');
    assert.equal(node('#decisionConfirm').textContent, 'Restart now');
    requests = cloud.requests.slice();
    claimOnRelease = true;
    await click('#decisionConfirm');
    await until(() => f.native?.envelope?.epoch !== epoch, 'updated document');
    claimOnRelease = false;
  }
  assert.equal(new URL(f.native.location.href).searchParams.get('temporarySave'), '1');
  await React.act(async () => f.native.emit('ready', {temporarySave:true, temporarySaveVersion:1}));
  await until(() => runtime.getSnapshot().launched, 'temporary solo launch');
  await React.act(async () => f.native.emit('first-frame'));
  assert.equal(session.getSnapshot().roomSaveNotice, undefined);
  assert.equal(node('#fullscreenToggle .temporary-save-badge').textContent, api.translate('en', 'room.temporarySaveBadge'));
  assert.equal(node('#fullscreenToggle').getAttribute('aria-description'), api.translate('en', 'room.temporarySave'));
  assert.ok(node('#toast').textContent.includes(api.translate('en', 'room.temporarySave')));
  assert.deepEqual(held, new Set([first]), 'copy releases any transient product reservation');
  await React.act(async () => {
    for (const [kind, name] of [['replay',game + '_01.rpy'], ['save','score' + game + '.dat']]) {
      const file = new NativeFile([new Uint8Array([1])], name);
      await assert.rejects(session.importFile(kind, file, game), error => error.message === api.translate('en', 'room.saveInUse'));
    }
  });
  assert.equal(runtime.getSnapshot().launched, true);
  assert.equal(commands().some(command => command === 'write' || command === 'remove'), false);
  await back();
  await until(() => !playerOpen(), 'temporary player closes normally');
  assert.equal(node('#toast').classList.contains('show'), false, 'do not label the next run as temporary');
  assert.deepEqual(held, new Set([first]));
  assert.deepEqual(cloud?.requests, requests, 'no account writes or restores during a temporary game');
  held.delete(first);
  const previousEpoch = f.native.envelope.epoch;
  await start();
  await until(() => f.native?.envelope?.epoch !== previousEpoch, 'new start after first writer exits');
  assert.equal(new URL(f.native.location.href).searchParams.has('temporarySave'), false);
  assert.deepEqual(held, new Set([local, product]));
  await React.act(async () => f.native.emit('ready'));
  await until(() => runtime.getSnapshot().launched, 'new writable solo launch');
  assert.equal(env.document.querySelector('.temporary-save-badge'), null);
  await back();
  await until(() => !playerOpen() && held.size === 0, 'ordinary exit releases both locks');
});

function th10SaveFixture(product = 'th10') {
  const host = developmentAcquisitionHost(['th10']);
  if (product === 'th10mp') host.shared.netplayRelay = 'wss://relay.invalid/socket';
  const id = 'lang_zh-hans';
  const manifest = {schema:'eagler-touhou/thcrap-static-pack/1', game:'th10', language:id, runtimeVersion:'fixture',
    files:[{path:'/thcrap/th10/translation.json', bytes:2}]};
  const archive = zipSync({'manifest.json':strToU8(JSON.stringify(manifest)), 'thcrap/th10/translation.json':strToU8('{}')});
  const language = {id, title:'简体中文', pack:{url:'lang/zh.zip', bytes:archive.length, runtimeVersion:'fixture',
    sha256:createHash('sha256').update(archive).digest('hex'), files:1}};
  host.games.th10.languages.push(language);
  host.games.th10.languageOptions.push(language);
  const corrupt = archive.slice();
  corrupt[0] ^= 1;
  let repaired = false;
  const options = {host, seedPackages:['th10'], seedStorage(storage) {
    storage.values.set(api.gamePreferenceStorageKey('th10'), JSON.stringify({music:'none', options:{touchEnabled:false, thpracEnabled:false}}));
    storage.values.set(api.languagePreferenceStorageKey('th10'), id);
  }, fetchBoundary(url) {
    if (url.pathname.endsWith('/lang/zh.zip')) return new Response(repaired ? archive : corrupt);
  }};
  return {options, repair() {repaired = true;}};
}

async function mountTh10ScoreComparison({label, prior = false, local, cloudBytes = [7,8,9]}) {
  enableCloudSessions();
  const fixture = th10SaveFixture();
  fixture.repair();
  const requests = [], score = Uint8Array.from(cloudBytes), digest = createHash('sha256').update(score).digest('hex');
  const product = {id:'th10', game:'th10', multiplayer:false, files:['scoreth10.dat','scoreth10c.dat'],
    requiredFiles:['scoreth10.dat','scoreth10c.dat'], revision:1};
  const saved = {product:'th10', revision:1, uploadedAt:'2026-11-05T00:00:00.000Z',
    files:[{name:label, bytes:score.length, sha256:digest}],
    statistics:{game:'th10',parserVersion:1,format:'test',complete:true,playtimeSeconds:null,
      applicationTimeSeconds:null,playCount:12,clearCount:null,loadouts:[],progress:[],warnings:[]}};
  api.setAccountRequest(async path => {
    requests.push(path);
    if (path === 'v1/me/cloud-saves') return {products:[product], saves:[saved], limits:{fileBytes:4194304,totalBytes:8388608,files:6}};
    if (path === 'v1/me/cloud-saves/th10/1/download') return new NativeBlob([zipSync({[label]:score})]);
    if (path.endsWith('/sessions')) return {started:true};
    throw Error('Unexpected cloud request ' + path);
  });
  const f = await mountBrowser({initial:'/en.html?game=th10', ...fixture.options}), session = api.getTestSession();
  await until(() => session.cloudSync && api.testAccountSession.getSnapshot().status === 'member','cloud sync ready');
  if (prior) {
    product.files.push('th10.cfg');
    f.storage.setItem('eagler-cloud-sync-v1:save:th10',JSON.stringify({
      product:'th10',owner:'alice',revision:1,runId:null,verifiedBase:true,unclaimed:false,fingerprint:label + ':' + digest,
    }));
  }
  await React.act(async () => {await putLocalFiles('/savesth10',Object.fromEntries(Object.entries(local).map(([name,bytes]) => ['chs/'+name,bytes])));});
  f.storedFiles = new Map(Object.entries(local));
  await start();
  await until(() => env.document.querySelector('.decision-version details'),'compare the selected TH10 files');
  return {f,session,requests};
}

test('actual BrowserLauncher: TH10 old c score alone does not block offline local play', async () => {
  const fixture = th10SaveFixture();
  fixture.repair();
  const f = await mountBrowser({initial:'/en.html?game=th10', ...fixture.options}), session = api.getTestSession();
  await React.act(async () => {await putLocalFiles('/savesth10',{'chs/scoreth10c.dat':[7,8,9]});});
  await start();
  await until(() => session.getRuntime().getSnapshot().launched,'local game opens with no account');
  assert.match(node('#toastText').textContent,/scoreth10c\.dat/);
  assert.equal(f.outbound.some(m => m.command === 'write' || m.command === 'remove' || m.path === 'scoreth10c.dat'),false);
  // Player controls can still update while IndexedDB completes the read.
  await React.act(async () => {
    const [legacy] = await api.readLocalManagedFiles('th10','lang_zh-hans',env.window.indexedDB,'scoreth10c.dat');
    assert.deepEqual([...legacy.bytes],[7,8,9]);
  });
});

test('actual BrowserLauncher: TH10 old c score alone cannot authorize replacing its previous cloud copy', async () => {
  const label = 'scoreth10c.dat', local = {[label]:[7,8,9],'th10.cfg':[4]};
  const {f,session,requests} = await mountTh10ScoreComparison({label,prior:true,local});
  assert.deepEqual(requests,['v1/me/cloud-saves']);
  assert.equal(commands().includes('launch'),false);
  await click('#decisionCancel');
  await until(() => session.getRuntime().getSnapshot().launched,'continue with local files only');
  assert.match(node('#toastText').textContent,/scoreth10c\.dat/);
  assert.equal(f.storage.getItem('eagler-cloud-sync-v1:review:th10'),'1');
  assert.deepEqual(f.storedFiles.get(label),local[label]);
  assert.equal(f.outbound.some(m => m.command === 'write' || m.command === 'remove'),false);
  await React.act(async () => {await putLocalFiles('/savesth10',{'chs/scoreth10.dat':[1]});});
  await back();
  await until(() => !playerOpen(),'finish local session');
  await session.cloudSync.flush();
  assert.deepEqual(requests,['v1/me/cloud-saves']);
});

for (const label of ['scoreth10c.dat','scoreth10.dat']) test('actual BrowserLauncher: TH10 restore maps only the selected cloud label ' + label, async () => {
  const local = {'scoreth10.dat':[1,2,3],'scoreth10c.dat':[4,5,6]};
  const {f, session, requests} = await mountTh10ScoreComparison({label,local});
  await click('#decisionConfirm');
  const compatible = label === 'scoreth10c.dat';
  await until(() => session.getRuntime().getSnapshot().launched,'launch follows verified restore');
  assert.deepEqual(f.outbound.filter(m => m.command === 'write').map(m => [m.path,m.bytes]),
    compatible ? [['scoreth10.dat',[7,8,9]]] : []);
  assert.equal(f.outbound.some(m => m.command === 'remove' || m.path === 'scoreth10c.dat'),false);
  assert.deepEqual(f.storedFiles.get('scoreth10c.dat'),[4,5,6]);
  assert.deepEqual(f.storedFiles.get('scoreth10.dat'),compatible ? [7,8,9] : [1,2,3]);
  assert.equal(requests.some(path => path.endsWith('/preview') || path.endsWith('/th10')),false);
  if (!compatible) assert.equal(session.cloudSync.getSnapshot()?.error,'cloudSave.restoreFailed');
});

for (const choice of ['retry', 'japanese', 'cancel', 'skip']) test('actual BrowserLauncher: TH10 save selection after language failure — ' + choice, async () => {
  enableCloudSessions();
  const fixture = th10SaveFixture();
  const requests = [], previews = [];
  const product = {id:'th10', game:'th10', multiplayer:false, files:['scoreth10.dat','th10.cfg'], requiredFiles:['scoreth10.dat'], revision:1};
  const localNames = [...product.files];
  if (choice === 'retry') {
    product.files.splice(1, 0, 'scoreth10c.dat');
    product.requiredFiles.push('scoreth10c.dat');
  }
  const saved = {product:'th10', revision:1, uploadedAt:'2026-11-05T00:00:00.000Z',
    files:[{name:'scoreth10.dat', bytes:3, sha256:createHash('sha256').update(Uint8Array.of(7,8,9)).digest('hex')}],
    statistics:{game:'th10', parserVersion:1, format:'test', complete:true, playtimeSeconds:null,
      applicationTimeSeconds:null, playCount:12, clearCount:null, loadouts:[], progress:[], warnings:[]}};
  api.setAccountRequest(async (path, _options, body) => {
    requests.push(path);
    if (path === 'v1/me/cloud-saves') return {products:[product], saves:[saved], limits:{fileBytes:4194304,totalBytes:8388608,files:6}};
    if (path === 'v1/me/cloud-saves/th10/preview') {
      for (const file of body.getAll('files')) previews.push([file.name, [...new Uint8Array(await file.arrayBuffer())]]);
      return saved;
    }
    throw Error('Unexpected cloud request ' + path);
  });
  const originals = {'jp/scoreth10.dat':[1,2,3], 'chs/scoreth10.dat':[4,5,6], 'chs/scoreth10c.dat':[9,9,9], 'jp/th10.cfg':[1], 'chs/th10.cfg':[2]};
  globalThis.FormData = NativeFormData;
  try {
    const f = await mountBrowser({initial:'/en.html?game=th10', ...fixture.options}), session = api.getTestSession();
    await until(() => session.cloudSync && api.testAccountSession.getSnapshot().status === 'member', 'cloud sync ready');
    await React.act(async () => {await putLocalFiles('/savesth10', originals);});
    const preference = () => f.storage.getItem(api.languagePreferenceStorageKey('th10'));
    if (choice === 'skip') await React.act(async () => {void session.launch('th10', true);});
    else await start();
    await until(() => node('#decisionDialog').open && /Japanese/.test(node('#decisionSecondary').textContent), 'offer a language choice');
    assert.equal(preference(), 'lang_zh-hans');
    assert.equal(commands().some(cmd => ['configure','launch','write','remove'].includes(cmd)), false);
    assert.deepEqual(requests, []);
    if (choice === 'cancel') {
      await click('#decisionCancel');
      await until(() => !playerOpen(), 'cancel returns to TH10');
      assert.equal(preference(), 'lang_zh-hans');
      assert.deepEqual(requests, []);
      assert.equal(commands().includes('launch'), false);
    } else {
      const japanese = choice === 'japanese';
      if (!japanese) fixture.repair();
      await click(japanese ? '#decisionSecondary' : '#decisionConfirm');
      await until(() => env.document.querySelector('.decision-version details'), 'show this language’s local files');
      assert.deepEqual(previews, []);
      await click('.decision-comparison button');
      await until(() => previews.length === 2, 'send only the authorized preview');
      const root = japanese ? 'jp' : 'chs';
      assert.deepEqual(previews, [[choice === 'retry' ? 'scoreth10c.dat' : 'scoreth10.dat', originals[root + '/scoreth10.dat']],
        ['th10.cfg', originals[root + '/th10.cfg']]]);
      await click('#decisionCancel');
      await until(() => session.getRuntime().getSnapshot().launched, 'start the selected local game');
      assert.equal(preference(), japanese ? 'ja' : 'lang_zh-hans');
      assert.deepEqual(f.outbound.filter(m => m.command === 'configure').map(m => m.language), [preference()]);
      assert.equal(commands().filter(cmd => cmd === 'launch').length, 1);
      assert.deepEqual(requests, ['v1/me/cloud-saves','v1/me/cloud-saves/th10/preview']);
    }
    assert.equal(commands().some(cmd => ['write','remove'].includes(cmd)), false);
    await React.act(async () => {
      for (const [language, root] of [['ja','jp'], ['lang_zh-hans','chs']]) {
        const files = await api.readLocalSaveFiles('th10', localNames, language, env.window.indexedDB);
        assert.deepEqual(await Promise.all(files.map(async file => [file.name, [...new Uint8Array(await file.arrayBuffer())]])),
          localNames.map(name => [name, originals[root + '/' + name]]));
      }
      const [legacy] = await api.readLocalManagedFiles('th10', 'lang_zh-hans', env.window.indexedDB, 'scoreth10c.dat');
      assert.deepEqual([...legacy.bytes], originals['chs/scoreth10c.dat']);
    });
  } finally {globalThis.FormData = env.window.FormData;}
});

for (const [game, description, notice, selector, badge] of [
  ...['th10','th11','th15','th17'].map(game => [game, 'temporary multiplayer saves', 'temporarySave', '.room-temporary-save', '.temporary-save-badge']),
  ['th10', 'legacy multiplayer save warnings', 'legacySaveRisk', '.room-legacy-save-risk', '.legacy-save-risk-badge'],
]) test(`actual BrowserLauncher: ${game} ${description} stay visible without blocking room or gameplay controls`, async t => {
  const temporary = notice === 'temporarySave';
  const product = game + 'mp', storageLock = 'eagler:multiplayer-save:/saves' + (game === 'th10' ? 'th10-multiplayer' : product);
  const navigator = env.window.navigator, previous = Object.getOwnPropertyDescriptor(navigator, 'locks');
  let busy = true, denied = 0, checked = 0;
  t.onTestFinished(() => {
    if (previous) Object.defineProperty(navigator, 'locks', previous);
    else delete navigator.locks;
  });
  Object.defineProperty(navigator, 'locks', {configurable: true, value: temporary ? {
    async request(name, options, run) {
      if (typeof options === 'function') return options({name});
      if (name !== storageLock || !busy) return run({name});
      assert.equal(options.mode, 'exclusive');
      assert.equal(options.ifAvailable, true);
      denied++;
      return run(null);
    },
  } : undefined});
  const f = await mountBrowser({
    ...mountedRoomFixture(game), initial: '/en.html?game=' + product + '&mpRoom=1234', socketBoundary: true, autoReady: false,
    fetchBoundary(url) {
      if (url.pathname.endsWith('/shell.mjs')) {
        checked++;
        return new Response('export const temporarySaveVersion=1;\n');
      }
    },
    seedStorage(storage) {
      storage.values.set(api.gamePreferenceStorageKey(product), JSON.stringify({music: 'none', options: {thpracEnabled: false}}));
    },
  });
  const session = api.getTestSession(), runtime = session.getRuntime(), socket = f.sockets[0];
  const id = new URL(socket.url).searchParams.get('lobby');
  const room = {code: '1234', playerCount: 2, difficulty: 1, phase: 'lobby', startSerial: 0,
    seats: [{clientId: id, name: 'A', loadout: 0, ready: false}, {clientId: 'peer12345', name: 'B', loadout: 1, ready: false}],
    spectators: [], inputDelay: 0, predictionLimit: game === 'th10' ? 8 : 12};
  await React.act(async () => {socket.open(); socket.message({type: 'state', room});});
  await until(() => f.native?.envelope, 'room preview started', 15000);
  assert.equal(denied, temporary ? 1 : 0);
  assert.equal(checked, temporary ? 1 : 0);
  if (!temporary) assert.equal(session.getSnapshot().roomSaveNotice, undefined, 'wait for the mounted program to declare its save behavior');
  await React.act(async () => f.native.emit('ready', {roomPreview: true,
    ...(temporary ? {temporarySave: true, temporarySaveVersion: 1} : {})}));
  await until(() => node('#decisionDialog').open || session.room.service.getSnapshot().preparation?.status === 'ready', 'room consent');
  if (node('#decisionDialog').open) await click('#decisionConfirm');
  await until(() => runtime.getSnapshot().roomPreview, 'room preview');
  const epoch = runtime.getSnapshot().epoch;
  assert.equal(runtime.getSnapshot().temporarySave, temporary);
  assert.equal(runtime.getSnapshot().legacySaveRisk === true, !temporary);
  assert.equal(session.getSnapshot().roomSaveNotice, notice);
  assert.equal(env.document.querySelectorAll('.room-temporary-save, .room-legacy-save-risk').length, 1);
  for (const locale of ['zh-CN', 'ja', 'en']) {
    await React.act(async () => session.setLocale(locale));
    assert.equal(node(selector).textContent, api.translate(locale, 'room.' + notice));
    assert.equal(node(selector).closest('#gameViewport'), null);
  }
  assert.equal(node('#mpLeaveRoom').disabled, false);
  assert.equal(node('#mpReady').disabled, false);
  await click('#mpReady');
  await until(() => socket.sent.some(message => message.type === 'set-ready' && message.ready), 'save notice does not block ready');
  await React.act(async () => socket.message({type: 'start', serial: 1, room: {...room, phase: 'starting', startSerial: 1,
    seats: room.seats.map(seat => ({...seat, ready: true}))}}));
  await until(() => runtime.getSnapshot().launched, 'save notice does not block launch');
  await React.act(async () => f.native.emit('first-frame'));
  assert.equal(runtime.getSnapshot().epoch, epoch);
  assert.equal(node('#fullscreenToggle ' + badge).textContent, api.translate('en', 'room.' + notice + 'Badge'));
  assert.equal(node('#fullscreenToggle').getAttribute('aria-description'), api.translate('en', 'room.' + notice));
  await click('.touch-utility-row .game-settings-toggle');
  assert.equal(node('.game-settings-popover [role="status"]').textContent, api.translate('en', 'room.' + notice));
  await click('.game-settings-exit');
  await until(() => !runtime.getSnapshot().launched && env.document.querySelector(selector), 'retained preview keeps its save notice');
  assert.equal(runtime.getSnapshot().epoch, epoch);
  await React.act(async () => socket.message({type: 'state', room: {...room, startSerial: 1}}));
  busy = false;
  await React.act(async () => session.room.service.resourcesChanged());
  await until(() => f.native?.envelope?.epoch !== epoch, 'new mount');
  if (!temporary) {
    const {game, epoch} = f.native.envelope;
    assert.ok(env.window.__eaglerRoomSaveSignalV1(game, epoch, 'reconcile'));
  }
  await React.act(async () => f.native.emit('ready', {roomPreview: true}));
  await until(() => node('#decisionDialog').open || runtime.getSnapshot().roomPreview, 'new preview consent');
  if (node('#decisionDialog').open) await click('#decisionConfirm');
  await until(() => runtime.getSnapshot().roomPreview, 'writable preview');
  await React.act(async () => f.native.emit('ready', {epoch, roomPreview: true, temporarySave: true, temporarySaveVersion: 1}));
  assert.equal(session.getSnapshot().roomSaveNotice, undefined);
  assert.equal(env.document.querySelector('.room-temporary-save, .temporary-save-badge, .room-legacy-save-risk, .legacy-save-risk-badge'), null);
  await click('#mpLeaveRoom');
  await until(() => !session.room.service.getSnapshot().room, 'leave room');
  assert.equal(session.getSnapshot().roomSaveNotice, undefined);
});

for (const next of ['lang_zh-hans', 'ja']) test('actual BrowserLauncher: TH10 room retries with ' + next + ' before becoming ready', async () => {
  const fixture = th10SaveFixture('th10mp');
  const f = await mountSyncedRoom({initial:'/en.html?game=th10mp&mpRoom=1234', ...fixture.options});
  const room = api.getTestSession().room.service;
  await until(() => room.getSnapshot().preparation?.status === 'failed', 'the selected language failed', 15_000);
  assert.match(room.getSnapshot().preparation.error, /Japanese/);
  assert.equal(commands().some(cmd => ['configure','prepare-room','launch','write','remove'].includes(cmd)), false);
  assert.equal(f.sockets[0].sent.some(message => message.type === 'set-ready' && message.ready), false);
  await React.act(async () => {await putLocalFiles('/savesth10-multiplayer',{'chs/scoreth10c.dat':[1,2,3]});});
  if (next === 'lang_zh-hans') fixture.repair();
  else await React.act(async () => {
    const language = node('#mpLanguageSelect');
    language.value = 'ja';
    language.dispatchEvent(new env.window.Event('change', {bubbles:true}));
  });
  await click('#mpRoomResourceRetry');
  await until(() => room.getSnapshot().preparation?.status === 'ready', 'retry prepares the same room', 15_000);
  assert.deepEqual(f.outbound.filter(m => m.command === 'configure').map(m => m.language), [next]);
  assert.equal(node('#toastText').textContent.includes('scoreth10c.dat'), next === 'lang_zh-hans');
});

test('actual BrowserLauncher: changing TH10 language discards the old read and exports the score opened by the game', async () => {
  const host = developmentAcquisitionHost(['th10']);
  const language = {id:'lang_zh-hans',title:'简体中文',pack:{url:'lang/zh.zip',bytes:3,sha256:'c'.repeat(64),runtimeVersion:'fixture',files:1}};
  host.games.th10.languages.push(language);
  host.games.th10.languageOptions.push(language);
  const f = await mountBrowser({initial:'/en.html?game=th10',host});
  await React.act(async () => {await putLocalFiles('/savesth10',{
    'jp/scoreth10.dat':[1], 'chs/scoreth10.dat':[2], 'chs/scoreth10c.dat':[3],
  });});
  await click('#gameSettingsOpen');
  const session = api.getTestSession();
  assert.equal(session.settings.getSnapshot().language,'ja');
  const resume = await delayScoreRead('/savesth10');
  await React.act(async () => {session.settings.setLanguage('lang_zh-hans'); resume();});
  await until(()=>session.getSnapshot().activity===0,'old read completed');
  assert.equal(f.downloads.length,0);
  await click('[data-action="export-save"]');
  await until(()=>f.downloads.length===1,'current language score downloaded');
  assert.equal(f.downloads[0].name,'scoreth10.dat');
  assert.deepEqual([...new Uint8Array(await resolveObjectURL(f.downloads[0].url).arrayBuffer())],[2]);
});

test('actual BrowserLauncher: a missing normal score cannot fall back to the multiplayer database', async () => {
  const f = await mountBrowser({initial:'/en.html?game=th07',host:subsetHost(['th07'])});
  await React.act(async () => {await putLocalFiles('/savesth07-multiplayer',{'score.dat':[42]});});
  await click('#gameSettingsOpen');
  await click('[data-action="export-save"]');
  await until(()=>node('#decisionDialog').open,'missing save offers import');
  await click('#decisionCancel');
  assert.equal(f.downloads.length,0);
  assert.equal(commands().length,0);
  assert.ok(!(await env.window.indexedDB.databases()).some(db=>db.name==='/savesth07'));
});

test('actual BrowserLauncher: an export completing after Start cannot download, prompt or release the new game', async () => {
  const f = await mountBrowser({seedPackages:['th06']});
  await React.act(async () => {await putLocalFiles('/savesth06',{'score.dat':[1,2,3]});});
  await openGameSettingsGroup('fileOptions');
  const resume = await delayScoreRead('/savesth06');
  await start({install:false});
  await until(()=>commands().includes('launch'),'new game launched');
  const navigations = f.navigations.length;
  await React.act(async () => {resume();});
  await until(()=>api.getTestSession().getSnapshot().activity === 0,'old read completed');
  assert.equal(f.downloads.length,0);
  assert.equal(playerOpen(),true);
  assert.equal(f.navigations.length,navigations);
  assert.equal(node('#decisionDialog').open,false);
});

// Main app6320–6399: only successful import completion hides Player. Earlier
// write/reopen/verification failures and picker cancellation keep its visibility.
// These use the real mounted BrowserSession; only native file replies are faked.
const storageImportCases = [
  {kind: 'save', game: 'th06', name: 'import.dat', path: 'score.dat', accept: '.dat'},
  {kind: 'hint', game: 'th10', name: 'import.txt', path: 'hint/hint_user.txt', accept: '.txt'},
  {kind: 'replay', game: 'th06', name: 'th6_01.rpy', path: 'replay/th6_01.rpy', accept: '.zip,.rpy,.rpyx'},
];
async function runningStorageImport({kind, game}) {
  const f = await mountBrowser({initial: `/?game=${game}&keep=a%20b&lang=en`, host: installedHost([game], {multiplayer: false}), seedPackages: [game], seedStorage(storage) {
    storage.values.set(api.gamePreferenceStorageKey(game), JSON.stringify({music: 'none', options: {touchEnabled: false, thpracEnabled: false}}));
  }});
  await openGameSettingsGroup('fileOptions');
  await start(); await until(() => commands().includes('launch'), 'real owner is running before import');
  await React.act(async () => {
    const runtime = api.getTestSession().getRuntime().getSnapshot();
    const {generation} = await api.readCurrentPackageGeneration(game);
    assert.equal(runtime.generationId, generation.id);
    assert.equal(generation.descriptor.files['game-data'].target, PRODUCT_GAMES[game].package.dataTarget);
  });
  return f;
}
async function openStoragePicker({kind, accept, game}) {
  if(kind==='replay')await React.act(async()=>{void api.getTestSession().chooseReplayFile(game).catch(api.getTestSession().reportError);});
  else await click(`[data-action="import-${kind}"]`);
  if (kind === 'save') {assert.equal(node('#decisionDialog').open, true); await click('#decisionConfirm');}
  assert.equal(node('#fileInput').accept, accept);
}
async function chooseStorageFile(entry) {
  const input = node('#fileInput');
  Object.defineProperty(input, 'files', {configurable: true, value: [new NativeFile([new Uint8Array([3, 7, 9])], entry.name)]});
  await React.act(async () => {input.dispatchEvent(new env.window.Event('change', {bubbles: true}));}); await tick();
}
for (const entry of storageImportCases) {
  test(`actual BrowserLauncher: running ${entry.kind} import hides Player only after successful original transaction`, async () => {
    const f = await runningStorageImport(entry), frame = node('#gameFrame'), locationKey = f.router.state.location.key, previous = currentUrl();
    const startIndex = f.order.length;
    f.writeMode = 'hold'; await openStoragePicker(entry); await chooseStorageFile(entry);
    await until(() => f.pendingWrite.length === 1, 'actual importer awaits native write acknowledgement');
    assert.equal(playerOpen(), true, 'an unfinished import must not hide Player');
    assert.equal(node('#player').classList.contains('open'), true);
    const write = f.pendingWrite.shift(); assert.equal(write.path, entry.path); assert.deepEqual(write.bytes, [3, 7, 9]);
    await React.act(async () => {f.storedFiles.set(write.path, [...write.bytes]); f.native.respond(write);});
    await until(() => node('#status').textContent === 'Imported 1 file(s); restart with Start Game to apply them', 'original import success feedback');
    assert.equal(playerOpen(), false, 'main6396–6397 hides Player after successful Runtime retirement');
    assert.equal(node('#player').classList.contains('open'), false);
    assert.equal(node('#toastText').textContent, node('#status').textContent);
    assert.equal(node('#gameFrame'), frame, 'the same React-owned iframe survives file Runtime retirement');
    assert.equal(currentUrl(), previous); assert.equal(f.router.state.location.key, locationKey, 'import success adds no navigation');
    const lifecycle = f.order.slice(startIndex).filter(value => ['sync', 'list', 'write', 'read', 'native-retired', 'native-navigation', 'launch', 'configure', 'fullscreen-exit'].includes(value));
    if (entry.kind === 'replay') {
      assert.deepEqual(lifecycle, ['list', 'write', 'native-retired']);
      assert.equal(env.document.querySelector('.replay-file-browser'), null, 'a settings import does not open the Replay workspace');
    } else {
      assert.deepEqual(lifecycle, ['sync', 'native-retired', 'native-navigation', 'list', 'write', 'native-retired', 'native-navigation', 'read', 'native-retired']);
      assert.equal(f.native.location.href, 'about:blank');
      assert.equal(env.document.querySelector('.replay-file-browser'), null);
    }
  });
  test(`actual BrowserLauncher: running ${entry.kind} import picker cancellation preserves Player and its native owner`, async () => {
    const f = await runningStorageImport(entry), frame = node('#gameFrame'), source = f.native.location.href, previous = currentUrl(), before = [...f.order];
    await openStoragePicker(entry);
    await React.act(async () => {node('#fileInput').dispatchEvent(new env.window.Event('cancel'));}); await tick();
    assert.equal(playerOpen(), true); assert.equal(node('#player').classList.contains('open'), true);
    assert.equal(node('#gameFrame'), frame); assert.equal(f.native.location.href, source); assert.equal(currentUrl(), previous);
    assert.deepEqual(f.order, before, 'cancellation cannot sync, write or retire the running owner');
  });
  test(`actual BrowserLauncher: running ${entry.kind} import write failure does not use the success visibility boundary`, async () => {
    const f = await runningStorageImport(entry), frame = node('#gameFrame'), previous = currentUrl();
    f.writeMode = 'fail'; await openStoragePicker(entry); await chooseStorageFile(entry);
    await until(() => node('#status').textContent.includes('Synthetic native write failure'), 'native write error reaches original feedback');
    assert.equal(playerOpen(), true); assert.equal(node('#player').classList.contains('open'), true);
    assert.equal(node('#gameFrame'), frame); assert.equal(currentUrl(), previous);
    assert.equal(f.native.location.href === 'about:blank', false, 'failed import retains its current native owner');
    assert.equal(node('#status').textContent.includes('Imported'), false);
  });
  if (entry.kind !== 'replay') test(`actual BrowserLauncher: running ${entry.kind} import verification failure keeps Player open after the real reopen`, async () => {
    const f = await runningStorageImport(entry), before = f.navigations.length;
    f.corruptRead = true; await openStoragePicker(entry); await chooseStorageFile(entry);
    await until(() => node('#status').textContent === 'Error: The saved file could not be read back intact from browser storage', 'exact readback failure');
    assert.equal(playerOpen(), true); assert.equal(node('#player').classList.contains('open'), true);
    assert.equal(f.storedFiles.has(entry.path), false, 'remove the unverified new file');
    assert.equal(f.navigations.length - before, 6, 'reopen to verify the write and the rollback, retaining the final owner');
    assert.equal(f.native.location.href === 'about:blank', false);
  });
}
test('actual BrowserLauncher: running save import restores the previous file after a failed commit and retries', async () => {
  const entry = storageImportCases[0], f = await runningStorageImport(entry);
  f.storedFiles.set(entry.path, [0, 255, 4]);
  f.writeMode = 'hold';
  await openStoragePicker(entry); await chooseStorageFile(entry);
  await until(() => f.pendingWrite.length === 1, 'score replacement pending');
  const write = f.pendingWrite.shift();
  await React.act(async () => {
    f.writeMode = 'auto';
    f.storedFiles.set(write.path, [...write.bytes]);
    f.native.respond(write, {ok: false, error: 'Quota exceeded after replacement'});
  });
  await until(() => node('#status').textContent.includes('Quota exceeded after replacement'), 'failed commit reported');
  assert.equal(playerOpen(), true);
  assert.deepEqual(f.storedFiles.get(entry.path), [0, 255, 4]);
  await openStoragePicker(entry); await chooseStorageFile(entry);
  await until(() => !playerOpen(), 'retry completes the verified file transaction');
  assert.deepEqual(f.storedFiles.get(entry.path), [3, 7, 9]);
});

for (const outcome of ['launch', 'failure', 'fullscreen']) test(`actual BrowserLauncher: Replay import keeps its running owner until completion, then permits Start (${outcome})`, async () => {
  const entry=storageImportCases[2],f=await runningStorageImport(entry),frame=node('#gameFrame');
  f.writeMode='hold';await openStoragePicker(entry);await chooseStorageFile(entry);
  await until(()=>f.pendingWrite.length===1,'committed Replay write is pending');
  await click('#launch');assert.equal(node('#decisionDialog').open,false);assert.equal(commands().filter(c=>c==='launch').length,1,'a running owner only receives focus');
  await React.act(async()=>{f.writeMode='auto';const write=f.pendingWrite.shift();f.storedFiles.set(write.path,[...write.bytes]);f.native.respond(write);});
  await until(()=>!playerOpen()&&node('#status').textContent.startsWith('Imported 1 file(s)'),'import completes and retires its owner');
  let releaseFullscreen;if(outcome==='fullscreen')f.fullscreenReady=new Promise(resolve=>releaseFullscreen=resolve);
  if(outcome==='failure')f.failConfigure=true;
  await click('#launch');assert.equal(node('#decisionDialog').open,true);await click('#decisionConfirm');
  if(outcome==='fullscreen'){assert.equal(playerOpen(),true);await React.act(async()=>releaseFullscreen());}
  if(outcome==='failure')await until(()=>node('#startupError').textContent.includes('Synthetic native configure failure'),'new Start reports its own configure failure');
  else await until(()=>commands().filter(c=>c==='launch').length===2,'new Start launches after file retirement');
  assert.equal(playerOpen(),true);assert.equal(node('#gameFrame'),frame);assert.deepEqual(f.storedFiles.get(entry.path),[3,7,9]);
});

test('actual BrowserLauncher: two queued Replay imports drain before a subsequent explicit Start', async () => {
  const entry=storageImportCases[2],f=await runningStorageImport(entry),frame=node('#gameFrame');
  f.writeMode='hold';await openStoragePicker(entry);await chooseStorageFile(entry);
  await until(()=>f.pendingWrite.length===1,'first native write is pending');
  await openStoragePicker(entry);await chooseStorageFile({...entry,name:'th6_02.rpy'});
  assert.equal(commands().filter(c=>c==='write').length,1,'second import stays in the mutation queue');
  await React.act(async()=>{f.writeMode='auto';const write=f.pendingWrite.shift();f.storedFiles.set(write.path,[...write.bytes]);f.native.respond(write);});
  await until(()=>commands().filter(c=>c==='write').length===2&&!playerOpen()&&node('#launch').disabled===false,'both imports finish and release their file owner');
  await start();await until(()=>commands().filter(c=>c==='launch').length===2,'subsequent Start acquires a running owner');
  assert.deepEqual(f.storedFiles.get('replay/th6_01.rpy'),[3,7,9]);assert.deepEqual(f.storedFiles.get('replay/th6_02.rpy'),[3,7,9]);
  assert.equal(playerOpen(),true);assert.equal(node('#gameFrame'),frame);
});
for (const {launchedGame, phase} of [{launchedGame: 'th06', phase: 'running'}, {launchedGame: 'th07', phase: 'running'}, {launchedGame: 'th06', phase: 'loading'}]) test(`actual BrowserLauncher: acquisition-delayed queued Replay import cannot retire a newer accepted ${launchedGame} ${phase} Runtime`, async () => {
  const f = await mountBrowser({initial: `/?game=${launchedGame}&keep=a%20b`, host: installedHost(['th06', 'th07']),
    seedPackages: launchedGame === 'th06' ? ['th06'] : ['th06', launchedGame], seedStorage(storage) {
    storage.values.set(api.gamePreferenceStorageKey(launchedGame), JSON.stringify({music: 'none', options: {touchEnabled: false, thpracEnabled: false}}));
  }}), session = api.getTestSession(), frame = node('#gameFrame');
  let releaseRead, held = false;
  const readGate = new Promise(resolve => {releaseRead = resolve;});
  api.setPackageReadGate(async game => {if (game === 'th06' && !held) {held = true; await readGate;}});
  const outcomes = [];
  const observe = promise => promise.then(() => {outcomes.push({status: 'fulfilled'});}, error => {outcomes.push({status: 'rejected', name: error.name, message: error.message});});
  let first, second;
  try {
    await React.act(async () => {
      // Same real entry as Replay drop import, before either operation owns an epoch.
      first = observe(session.importFile('replay', new NativeFile([new Uint8Array([1])], 'th6_01.rpy'), 'th06'));
      second = observe(session.importFile('replay', new NativeFile([new Uint8Array([2])], 'th6_02.rpy'), 'th06'));
    });
    await until(() => held, 'first queued import waits at the real acquisition storage read');
    assert.equal(session.getRuntime().getSnapshot().epoch, null); assert.equal(commands().includes('write'), false);
    if (phase === 'loading') f.autoReady = false;
    await start({install:false}); await until(() => session.getRuntime().getSnapshot().phase === phase, 'newer accepted Start acquires its Runtime while old file preparation is outside native ownership');
    if (phase === 'loading') {
      // A loading epoch can be visible before the frame starts navigation.
      await until(() => f.native.envelope?.epoch === session.getRuntime().getSnapshot().epoch, 'the held document starts navigation');
    }
    const running = session.getRuntime().getSnapshot(), beforeRelease = [...f.order], previous = currentUrl(), transfer = session.transfer.getSnapshot();
    assert.equal(running.launched, phase === 'running'); assert.equal(playerOpen(), true);
    f.autoReady = true; // Only subsequent navigations auto-ready; the held document still waits.
    await React.act(async () => {releaseRead(); await Promise.all([first, second]);}); await tick();
    assert.equal(outcomes[0].status, 'rejected', 'first stale preparation is rejected before it can acquire native ownership');
    assert.equal(outcomes[0].name, 'AbortError');
    assert.equal(outcomes[0].message, 'EAGLER_RUNTIME_SESSION_SUPERSEDED');
    assert.equal(outcomes[1].status, 'rejected', 'queued import explicitly rejects rather than reporting a false import success');
    assert.equal(outcomes[1].name, 'AbortError');
    assert.equal(outcomes[1].message, 'EAGLER_RUNTIME_SESSION_SUPERSEDED');
    assert.equal(node('#gameFrame'), frame); assert.equal(currentUrl(), previous);
    assert.deepEqual(f.order, beforeRelease, 'neither stale preparation nor the queued import may list/write/sync/retire the newer Runtime');
    assert.deepEqual(session.transfer.getSnapshot(), transfer, 'late onRuntimePlan/error cleanup cannot replace or hide the newer transfer view');
    const current = session.getRuntime().getSnapshot();
    assert.equal(current.epoch, running.epoch, `stale second import cannot retire newer epoch; ${JSON.stringify({outcomes, order: f.order, current, playerOpen: playerOpen()})}`);
    assert.equal(current.game, launchedGame); assert.equal(current.launched, phase === 'running'); assert.equal(playerOpen(), true);
    assert.equal(commands().includes('write'), false);
    if (phase === 'loading') {
      await React.act(async () => {f.native.emit('ready');});
      await until(() => session.getRuntime().getSnapshot().launched, 'the preserved newer startup can finish its own launch');
      assert.equal(session.getRuntime().getSnapshot().epoch, running.epoch); assert.equal(playerOpen(), true);
    }
  } finally {releaseRead(); api.setPackageReadGate(null); await Promise.all([first, second].filter(Boolean));}
});
// Real development acquisition, paused only at the authored fetch/storage edges.
function developmentAcquisitionHost(ids) {
  const host = subsetHost(ids); host.profile = 'web-development';
  for (const game of ids) {
    const product = api.PRODUCT_GAMES[game];
    host.games[game].gameData.path = product.package.dataTarget.slice(1);
    if (!('multiplayerRuntime' in product)) delete host.games[game].multiplayerRuntime;
    if (product.dataProvider === 'retail-memory') host.games[game].gameData.source = `fixture-${game}.data`;
  }
  return host;
}
function heldPackageFetch() {
  const requests = new Map(), pending = new Map(), held = new Set();
  let releasing = false;
  return {requests, fetchBoundary(url, init) {
    const game = Object.keys(PRODUCT_GAMES).find(id => url.pathname.endsWith('/fixture-' + id + '.data')); if (!game) return null;
    let release; const promise = new Promise(resolve => {release = resolve;});
    const request = {signal: init.signal, released: false, release() {
      if (request.released) return;
      request.released = true; held.delete(request);
      release(new Response(new Uint8Array([1, 2, 3])));
    }};
    requests.set(game, request); held.add(request);
    for (const resolve of pending.get(game) ?? []) resolve(request);
    // Teardown can begin before asynchronous Package Store work reaches fetch.
    // Drain both already-held requests and any request registered afterwards.
    if (releasing) request.release();
    return promise;
  }, async waitForRequest(game, operation, {timeoutMs = 10_000} = {}) {
    if (requests.has(game)) return requests.get(game);
    let registered, timer;
    const registration = new Promise(resolve => {registered = resolve;});
    const listeners = pending.get(game) ?? new Set(); pending.set(game, listeners); listeners.add(registered);
    try {
      return await Promise.race([registration,
        new Promise((_, reject) => {timer = setTimeout(() => reject(new Error(`Package fetch ${game} was not registered`)), timeoutMs);}),
        ...(operation ? [operation.then(() => {throw new Error(`Operation completed before package fetch ${game} was registered`);})] : []),
      ]);
    } finally {clearTimeout(timer); listeners.delete(registered); if (!listeners.size) pending.delete(game);}
  }, releaseAll() {releasing = true; for (const request of held) request.release();}};
}
test('held package fetch fixture drains current and future requests without releasing an active acquisition early', {timeout: 3000}, async () => {
  const edge = heldPackageFetch(), controller = new AbortController();
  const registered = edge.waitForRequest('th10');
  let completed = false;
  const response = edge.fetchBoundary(new URL('https://launcher.invalid/fixture-th10.data'), {signal: controller.signal}).then(value => {completed = true; return value;});
  const request = await registered;
  assert.equal(request, edge.requests.get('th10')); assert.equal(request.signal, controller.signal);
  assert.equal(request.released, false); assert.equal(completed, false, 'registration does not release the held fetch');
  edge.releaseAll();
  assert.deepEqual([...new Uint8Array(await (await response).arrayBuffer())], [1, 2, 3]);
  const late = edge.fetchBoundary(new URL('https://launcher.invalid/fixture-th11.data'), {signal: controller.signal});
  assert.equal((await edge.waitForRequest('th11')).released, true);
  assert.deepEqual([...new Uint8Array(await (await late).arrayBuffer())], [1, 2, 3]);
  edge.releaseAll();
});
test('held package fetch registration rejects an operation failure, early completion and a bounded missing request', {timeout: 3000}, async () => {
  const edge = heldPackageFetch(), failure = new Error('Synthetic acquisition failure before fetch');
  await assert.rejects(edge.waitForRequest('th10', Promise.reject(failure)), error => error === failure);
  await assert.rejects(edge.waitForRequest('th10', Promise.resolve()), /Operation completed before package fetch th10/);
  await assert.rejects(edge.waitForRequest('th10', undefined, {timeoutMs: 10}), /Package fetch th10 was not registered/);
  edge.releaseAll();
});
// Use distinct objects so the installed TH06 package cannot satisfy the
// intentionally held TH10 network request through the shared content store.
function localTh06Package() {
  return importPackageFile('th06', undefined, new Uint8Array([6, 0, 6]));
}
for (const oldResult of ['success', 'failure', 'native-error']) test(`actual BrowserLauncher: old file preparation ${oldResult} preserves a newer epoch-null TH10 acquisition and its Cancel receiver`, async () => {
  const edge = heldPackageFetch(), host = developmentAcquisitionHost(['th06', 'th10']);
  const f = await mountBrowser({seedPackages: [localTh06Package()], initial: '/?game=th10&keep=a%20b', host, fetchBoundary: edge.fetchBoundary, seedStorage(storage) {
    storage.values.set(api.gamePreferenceStorageKey('th10'), JSON.stringify({music: 'none', options: {touchEnabled: false, thpracEnabled: false}}));
  }}), session = api.getTestSession();
  let releaseRead, rejectRead, held = false, imported, outcome, unsubscribe;
  const readGate = new Promise((resolve, reject) => {releaseRead = resolve; rejectRead = reject;});
  api.setPackageReadGate(game => {if (game === 'th06' && !held) {held = true; return readGate;}});
  const transfers = [];
  try {
    await React.act(async () => {imported = session.importFile('replay', new NativeFile([new Uint8Array([1])], 'th6_01.rpy'), 'th06').then(() => {outcome = 'success';}, error => {outcome = error.message;});});
    await until(() => held, 'old Replay import waits outside native ownership');
    await start({install:false});
    await React.act(async () => {await edge.waitForRequest('th10');});
    await until(() => session.transfer.getSnapshot().label === 'th10 fixture-th10.data' && !session.transfer.getSnapshot().hidden, 'new Start owns real package acquisition');
    assert.equal(session.getRuntime().getSnapshot().epoch, null);
    const before = session.transfer.getSnapshot();
    assert.equal(before.label, 'th10 fixture-th10.data'); assert.equal(before.cancelVisible, true); assert.equal(node('#transferCancel').hidden, false);
    unsubscribe = session.transfer.subscribe(() => transfers.push(session.transfer.getSnapshot()));
    f.autoReady = false;
    await React.act(async () => {if (oldResult === 'failure') rejectRead(new Error('Held old acquisition failure')); else releaseRead();});
    if (oldResult !== 'failure') {
      await until(() => session.getRuntime().getSnapshot().phase === 'loading' && f.native.envelope?.epoch === session.getRuntime().getSnapshot().epoch, 'old task acquires only its file-only Runtime');
      assert.equal(session.getRuntime().getSnapshot().fileOnly, true);
      await React.act(async () => {f.native.emit('transfer', {kind: 'game', mode: 'base', loaded: 1, total: 3});});
      assert.equal(session.getRuntime().getSnapshot().progress.loaded, 1, 'genuine native file progress still reaches the canonical Runtime owner');
      await React.act(async () => {if (oldResult === 'native-error') f.native.emit('error', {error: 'Held file native failure'}); else f.native.emit('ready');});
    }
    await React.act(async () => {await imported;}); await tick();
    assert.equal(outcome, oldResult === 'success' ? 'success' : oldResult === 'native-error' ? 'Held file native failure' : 'Held old acquisition failure');
    assert.deepEqual(session.transfer.getSnapshot(), before, 'old progress/plan/native ready/failure cleanup must preserve newer transfer presentation');
    assert.deepEqual(transfers, [], 'no transient stale TH06 transfer label or cancellation publication');
    assert.equal(session.getRuntime().getSnapshot().epoch, null); assert.equal(playerOpen(), true);
    assert.equal(commands().filter(value => value === 'write').length, oldResult === 'success' ? 1 : 0, 'background file work keeps its authentic outcome');
    assert.equal(edge.requests.get('th10').released, false, 'newer acquisition stays held until the actual Cancel click');
    assert.equal(edge.requests.get('th10').signal.aborted, false);
    await click('#transferCancel');
    await until(() => edge.requests.get('th10').signal.aborted, 'the visible Cancel reaches the newer TH10 acquisition');
    assert.equal(node('#transferCancel').hidden, true);
  } finally {unsubscribe?.(); releaseRead(); api.setPackageReadGate(null); edge.releaseAll(); if (imported) await React.act(async () => {await imported;}); await tick();}
});
for (const startState of ['none', 'warning', 'accepted']) test(`actual BrowserLauncher: file acquisition Cancel with ${startState} newer Start targets its visible owner`, {timeout: 30_000}, async () => {
  const edge = heldPackageFetch(), host = developmentAcquisitionHost(['th10', 'th11']);
  await mountBrowser({initial: '/?game=th11&keep=a%20b', host, fetchBoundary: edge.fetchBoundary, seedStorage(storage) {
    for (const game of ['th10', 'th11']) storage.values.set(api.gamePreferenceStorageKey(game), JSON.stringify({music: 'none', options: {touchEnabled: false, thpracEnabled: false}}));
  }});
  const session = api.getTestSession(), newerStart = startState === 'accepted'; let preparing, imported, outcome;
  try {
    await React.act(async () => {preparing = session.importFile('replay', new NativeFile([new Uint8Array([1])], 'th10_01.rpy'), 'th10'); imported = preparing.then(() => {outcome = 'success';}, error => {outcome = error.name;});});
    await React.act(async () => {await edge.waitForRequest('th10', preparing);});
    await until(() => !node('#transferCancel').hidden, 'file task owns an actual cancellable package acquisition');
    if (newerStart) {
      await start({install:false}); await React.act(async () => {await edge.waitForRequest('th11');});
      await until(() => session.transfer.getSnapshot().label.startsWith('th11 '), 'new Start owns the visible network request');
    }
    if (startState === 'warning') {await requestRuntimeStart(); await until(() => node('#decisionDialog').open, 'the runtime Start warning is visible'); await click('#decisionCancel');}
    assert.equal(session.getRuntime().getSnapshot().epoch, null); assert.equal(node('#transferCancel').hidden, false);
    const cancelledGame = newerStart ? 'th11' : 'th10';
    assert.equal(edge.requests.get(cancelledGame).released, false, 'the visible acquisition remains held until the actual Cancel click');
    assert.equal(edge.requests.get(cancelledGame).signal.aborted, false);
    await click('#transferCancel');
    await until(() => edge.requests.get(cancelledGame).signal.aborted, 'visible cancellation reaches its real fetch signal');
    assert.equal(edge.requests.get('th10').signal.aborted, !newerStart, 'hidden older file acquisition must not receive a newer launch Cancel');
    if (newerStart) edge.requests.get('th10').release();
    await React.act(async () => {await imported;});
    assert.equal(outcome, newerStart ? 'success' : 'AbortError');
    assert.equal(commands().filter(value => value === 'write').length, newerStart ? 1 : 0);
  } finally {edge.releaseAll(); if (imported) await React.act(async () => {await imported;}); await tick();}
});
test('actual BrowserLauncher: queued import captured before held fullscreen cannot reclaim a cancelled newer Start recovery', async () => {
  const edge = heldPackageFetch(), host = developmentAcquisitionHost(['th06', 'th10']);
  // Keep TH06 uninstalled so both old imports use direct file Runtimes.
  // A seeded package can satisfy TH10's test bytes locally before its fetch.
  host.games.th06 = directTh06Host().games.th06;
  const f = await mountBrowser({initial: '/?game=th10', host, fetchBoundary: edge.fetchBoundary, seedStorage(storage) {
    storage.values.set(api.gamePreferenceStorageKey('th10'), JSON.stringify({music: 'none', options: {touchEnabled: false, thpracEnabled: false}}));
  }}), session = api.getTestSession();
  let firstRead, secondRead, fullscreen, calls = 0, first, second;
  const gate1 = new Promise(resolve => {firstRead = resolve;}), gate2 = new Promise(resolve => {secondRead = resolve;});
  f.fullscreenReady = new Promise(resolve => {fullscreen = resolve;});
  api.setPackageReadGate(game => game === 'th06' ? (++calls === 1 ? gate1 : gate2) : null);
  try {
    await React.act(async () => {
      first = session.importFile('replay', new NativeFile([new Uint8Array([1])], 'th6_01.rpy'), 'th06').catch(error => error);
      second = session.importFile('replay', new NativeFile([new Uint8Array([2])], 'th6_02.rpy'), 'th06').catch(error => error);
    });
    await until(() => calls === 1, 'first queued import waits before native ownership');
    await start({install:false});
    await React.act(async () => {firstRead(); assert.equal(await first, undefined);});
    await until(() => calls === 2, 'second older import begins preparation during newer fullscreen wait');
    assert.equal(session.getRuntime().getSnapshot().epoch, null);
    await React.act(async () => {fullscreen();});
    await until(() => edge.requests.has('th10') && !node('#transferCancel').hidden, 'newer Start owns real TH10 acquisition');
    await click('#transferCancel');
    await until(() => session.gameData.getSnapshot().attempt?.manual === true && !playerOpen(), 'cancelled newer Start owns manual-import recovery');
    const recovery = session.gameData.getSnapshot(), transfer = session.transfer.getSnapshot(), previous = currentUrl();
    assert.equal(recovery.importOpen, true); assert.equal(!env.document.querySelector('.game-install-dialog'), false);
    f.autoReady = false; await React.act(async () => {secondRead();});
    await until(() => session.getRuntime().getSnapshot().phase === 'loading', 'second import still acquires its own file Runtime');
    assert.deepEqual(session.gameData.getSnapshot(), recovery, 'old onRuntimePlan cannot replace newer recovery with a direct-download attempt');
    await React.act(async () => {f.native.emit('ready'); assert.equal(await second, undefined);}); await tick();
    assert.equal(commands().filter(command => command === 'write').length, 2, 'both original queued imports retain their successful native writes');
    assert.deepEqual(f.storedFiles.get('replay/th6_01.rpy'), [1]);
    assert.deepEqual(f.storedFiles.get('replay/th6_02.rpy'), [2]);
    assert.deepEqual(session.gameData.getSnapshot(), recovery, 'old native ready cannot clear the newer recovery window');
    assert.deepEqual(session.transfer.getSnapshot(), transfer, 'old work cannot reclaim cancellation or transfer presentation after launch flags clear');
    assert.equal(!env.document.querySelector('.game-install-dialog'), false); assert.equal(node('#transferCancel').hidden, !transfer.cancelVisible);
    assert.equal(currentUrl(), previous); assert.equal(playerOpen(), false); assert.equal(session.getRuntime().getSnapshot().epoch, null);
  } finally {firstRead(); secondRead(); fullscreen(); api.setPackageReadGate(null); edge.releaseAll();
    if (f.native && session.getRuntime().getSnapshot().phase === 'loading') f.native.emit('ready');
    await React.act(async () => {await Promise.all([first, second].filter(Boolean));}); await tick();}
});
for (const newerStart of [false, true]) test(`actual BrowserLauncher: authenticated file-only exit ${newerStart ? 'preserves newer TH10 acquisition' : 'closes its current visible Player'}`, async () => {
  const edge = heldPackageFetch();
  const f = await mountBrowser({seedPackages: [localTh06Package()], initial: newerStart ? '/?game=th10' : '/?game=th06&preview=touch', autoReady: false,
    host: developmentAcquisitionHost(['th06', 'th10']), fetchBoundary: edge.fetchBoundary, seedStorage(storage) {
      storage.values.set(api.gamePreferenceStorageKey('th10'), JSON.stringify({music: 'none', options: {touchEnabled: false, thpracEnabled: false}}));
    }}), session = api.getTestSession();
  let releaseRead, held = false, imported, outcome;
  const readGate = new Promise(resolve => {releaseRead = resolve;});
  api.setPackageReadGate(game => {if (game === 'th06' && !held) {held = true; return readGate;}});
  try {
    await React.act(async () => {imported = session.importFile('replay', new NativeFile([new Uint8Array([1])], 'th6_01.rpy'), 'th06').then(() => {outcome = 'success';}, error => {outcome = error;});});
    await until(() => held, 'file preparation paused before native ownership');
    let request;
    if (newerStart) {
      await start({install:false});
      await React.act(async () => {request = await edge.waitForRequest('th10');});
      // Fetch registration can precede the transfer's first network update.
      await until(() => session.transfer.getSnapshot().label === 'th10 fixture-th10.data' &&
        !session.transfer.getSnapshot().hidden, 'newer acquisition owns transfer');
    }
    assert.equal(playerOpen(), true);
    const transfer = session.transfer.getSnapshot();
    await React.act(async () => {releaseRead();});
    await until(() => session.getRuntime().getSnapshot().phase === 'loading' && f.native.envelope?.epoch === session.getRuntime().getSnapshot().epoch, 'file-only carrier begins');
    assert.equal(session.getRuntime().getSnapshot().fileOnly, true);
    const epoch = session.getRuntime().getSnapshot().epoch, delivered = [];
    const unsubscribe = session.getRuntime().subscribeEvents(message => delivered.push(message));
    await React.act(async () => {f.native.emit('exit', {status: 'success', code: 0}); await imported;}); await tick(); unsubscribe();
    assert.equal(outcome.name, 'AbortError'); assert.equal(outcome.message, 'EAGLER_RUNTIME_SESSION_SUPERSEDED');
    assert.equal(delivered.at(-1).event, 'exit'); assert.equal(delivered.at(-1).epoch, epoch, 'genuine native exit remains delivered');
    assert.equal(session.getRuntime().getSnapshot().epoch, null); assert.equal(session.getRuntime().getSnapshot().fileOnly, false);
    assert.equal(commands().includes('write'), false, 'terminal file task never writes or falsely reports success');
    assert.equal(playerOpen(), newerStart);
    if (newerStart) {
      assert.equal(edge.requests.get('th10'), request, 'old file exit cannot replace the pending request');
      assert.equal(request.signal.aborted, false, 'old file exit cannot cancel newer acquisition');
      assert.deepEqual(session.transfer.getSnapshot(), transfer, 'old file exit cannot replace, hide or cancel newer transfer');
      f.autoReady = true; await React.act(async () => {request.release();});
      await until(() => session.getRuntime().getSnapshot().launched, 'preserved TH10 acquisition finishes and launches');
      assert.equal(session.getRuntime().getSnapshot().game, 'th10'); assert.equal(playerOpen(), true);
    }
  } finally {releaseRead(); api.setPackageReadGate(null); edge.releaseAll(); if (imported) await React.act(async () => {await imported;}); await tick();}
});
test('actual BrowserLauncher: an unaccepted newer Start warning does not suppress the old import success close', async () => {
  const entry = storageImportCases[0], f = await runningStorageImport(entry);
  f.writeMode = 'hold'; await openStoragePicker(entry); await chooseStorageFile(entry);
  await until(() => f.pendingWrite.length === 1, 'post-import Replay refresh is pending');
  await click('#launch'); assert.equal(node('#decisionDialog').open, true);
  await React.act(async () => {f.writeMode = 'auto'; const write=f.pendingWrite.shift(); f.storedFiles.set(write.path,[...write.bytes]); f.native.respond(write);});
  await until(() => node('#status').textContent.startsWith('Imported 1 file(s)'), 'original import succeeded while warning is undecided');
  assert.equal(playerOpen(), false, 'only an accepted Player presentation supersedes old import completion');
  await click('#decisionCancel'); assert.equal(playerOpen(), false);
  assert.equal(commands().filter(command => command === 'launch').length, 1);
});
test('actual BrowserLauncher: running save import overwrite refusal leaves the picker and native owner untouched', async () => {
  const f = await runningStorageImport(storageImportCases[0]), before = [...f.order], accept = node('#fileInput').accept;
  await click('[data-action="import-save"]'); await click('#decisionCancel');
  assert.equal(playerOpen(), true); assert.equal(node('#player').classList.contains('open'), true);
  assert.equal(node('#fileInput').accept, accept); assert.deepEqual(f.order, before);
});

function fixtureDataLayout(game) {
  return PRODUCT_GAMES[game].dataLayout ?? `sha256-${'b'.repeat(64)}`;
}

function importPackageFile(game = 'th06', gameVersion, data = new Uint8Array([1, 2, 3]), dataLayout = fixtureDataLayout(game)) {
  const hash = createHash('sha256').update(data).digest('hex');
  const dataTarget=api.PRODUCT_GAMES[game].package.dataTarget,dataSource=dataTarget.slice(1);
  const files = Object.fromEntries([['game-data', dataSource, dataTarget], ['font', 'msgothic.ttc', '/msgothic.ttc'], ['unicode', 'unifont.otf', '/unifont.otf']]
    .map(([id, source, target]) => [id, {source, target, revision: `${id}-r1`, bytes: data.length, sha256: hash}]));
  const descriptor = {schema: 'eagler-touhou/package/1', game, gameVersion, revision: 'synthetic-import-r1',
    runtimeRequirement: {protocol: 'eagler-touhou/1', target: game, dataFile: 'game-data', dataLayout},
    files, base: {files: ['game-data', 'font', 'unicode']}, components: {}};
  const archive = zipSync({'package.json': strToU8(JSON.stringify(descriptor)), [dataSource]: data, 'msgothic.ttc': data, 'unifont.otf': data}, {level: 0});
  return new NativeFile([archive], `${game}.zip`, {type: 'application/zip'});
}

test('actual BrowserLauncher: downloads and add-ons lists local visual packs and shares game version preferences', async () => {
  await mountBrowser({initial: '/en.html', host: subsetHost(['th06', 'th07', 'th08']), seedPackages: ['th08']});
  const session = api.getTestSession();
  assert.equal(env.document.querySelector('.game-install-shortcut'), null, 'no progress shortcut while idle');
  await click('.book-sidebar-footer a[href*="section=installs"]');
  await until(() => env.document.querySelector('.game-install-page .beauty-packs-empty'), 'empty visual packs section');
  await React.act(async () => {
    for (const game of ['th06', 'th07']) await session.acquisition.importPackage({game, file: importPackageFile(game, 'beauty')});
  });
  const packs = () => node('.game-install-page .beauty-packs');
  const toggles = () => [...packs().querySelectorAll('[role="switch"]')].map(item => item.getAttribute('aria-checked'));
  await until(() => packs().querySelectorAll('[role="switch"]').length === 2, 'only locally installed visual packs');
  assert.deepEqual(toggles(), ['false', 'false']);
  assert.equal(packs().textContent.includes('th08'), false, 'an installed original does not count as a visual pack');
  await click('.beauty-packs-tools button:first-child');
  assert.deepEqual(toggles(), ['true', 'true']);
  assert.equal(session.settings.getGameVersion('th07'), 'beauty');
  await click('.beauty-packs-list li:first-child [role="switch"]');
  assert.deepEqual(toggles(), ['false', 'true']);
  assert.equal(session.settings.getGameVersion('th06'), 'original');
  await click('.beauty-packs-tools button:last-child');
  assert.deepEqual(toggles(), ['false', 'false']);
  assert.equal(session.settings.getGameVersion('th07'), 'original');
});

async function selectImport(...files) {
  await until(() => env.document.querySelector('.game-install-dialog input[type=file]'), 'shared installer is open');
  await click('.game-install-dialog [data-install-action=import]');
  const input = node('.game-install-dialog input[type=file]'); assert.match(input.accept, /\.zip/); assert.match(input.accept, /\.dat/);
  Object.defineProperty(input, 'files', {configurable: true, value: files});
  await React.act(async () => {input.dispatchEvent(new env.window.Event('change', {bubbles: true}));});
  await until(() => !env.document.querySelector('.game-install-dialog') || !env.document.querySelector('.game-install-dialog [data-install-action=import]')?.disabled, 'shared import settles');
}

test('actual BrowserLauncher: a published package is acquired before an explicit Start', async () => {
  const game = 'hsob';
  const {descriptor} = await api.parsePackageZip(importPackageFile(game));
  const host = subsetHost([game], {multiplayer: false});
  host.shared.testBuild = true;
  host.games[game].gameData.path = PRODUCT_GAMES[game].package.dataTarget.slice(1);
  host.games[game].offlineCompatibility = structuredClone(siteManifest('import').games.th06.offlineCompatibility);
  host.games[game].offlineCompatibility.runtimeCompatibility.dataLayout = host.games[game].gameData.layout;
  const catalog = {schema: 'eagler-touhou/release-catalog/1', games: {[game]: {revision: descriptor.revision, descriptor: 'hsob.package.json'}}};
  const f = await mountBrowser({initial: '/en.html?game=hsob&test', host, seedStorage(storage) {
    storage.values.set(api.gamePreferenceStorageKey(game), JSON.stringify({music: 'none'}));
  }, fetchBoundary(url) {
    if (url.pathname.endsWith('/release-catalog.json')) return Response.json(catalog);
    if (url.pathname.endsWith('/hsob.package.json')) return Response.json(descriptor);
    if (Object.values(descriptor.files).some(file => url.pathname === '/' + file.source)) return new Response(new Uint8Array([1, 2, 3]));
  }});
  await until(() => node('#launchText').textContent === 'Install game' && !node('#launch').disabled, 'published resources enable Install game');
  await click('#launch');
  await until(() => env.document.querySelector('.game-install-dialog [data-install-action=download]')?.disabled === false, 'published package can be downloaded');
  await click('.game-install-dialog [data-install-action=download]');
  await until(() => node('#launchText').textContent === 'Start game', 'installed resources enable Start');
  assert.equal(playerOpen(), false, 'acquiring resources does not open the player');
  await start();
  await until(() => commands().includes('launch'), 'published data launches without a manual import');
  assert.equal(!env.document.querySelector('.game-install-dialog'), true);
  assert.ok(f.fetches.some(({url}) => url.endsWith('/hsob.package.json')));
  assert.deepEqual(f.dataReads, [[1, 2, 3]]);
});

test('actual download shortcut: slow transfers reopen installation, threshold recovery clears it and new games stack', async () => {
  await mountBrowser();
  let run;
  const downloads = api.createGameDownloads({download(_job, options) {run = options; return new Promise(() => {});}, onFailure:assert.fail});
  const requested=[];
  const router = createMemoryRouter([{path:'/', element:React.createElement(api.GameInstallShortcut, {downloads, assetUrl:path => path, onImport:job=>requested.push(job)})}], {initialEntries:['/']});
  try {
    await React.act(async () => {mounted.root.render(React.createElement(RouterProvider, {router})); downloads.enqueue({game:'th07', version:'original'});});
    assert.equal(env.document.querySelector('.game-install-slow'), null, 'unknown speed does not claim a slow transfer');
    const speed = async bytes => React.act(async () => run.onNetwork({active:[{kind:'game',phase:'receiving',loaded:bytes,total:1000000,startedAt:0,updatedAt:1000}]}));
    await speed(499 * 1024);
    await click('.game-install-slow button');
    assert.equal(requested[0].game,'th07');
    await speed(500 * 1024);
    assert.equal(env.document.querySelector('.game-install-slow'), null, 'the exact threshold is not slow');
    await speed(501 * 1024);
    assert.equal(env.document.querySelector('.game-install-slow'), null);
    await speed(140 * 1024);
    assert.ok(node('.game-install-slow'));
    await React.act(async () => {for (const game of ['th06','th08','th09']) downloads.enqueue({game,version:'original'});});
    assert.equal(env.document.querySelectorAll('.game-install-queued-orb').length, 3, 'every new game gets its own animated cover');
    assert.equal(node('.game-install-count').textContent, '+3');
    await React.act(async () => {downloads.cancel('th06');});
    assert.equal(node('.game-install-count').textContent, '+2');
  } finally {downloads.dispose(); router.dispose();}
});

test('actual BrowserLauncher: the th08 manual import window opens the multi-file picker', async () => {
  const host = developmentAcquisitionHost(['th08']);
  host.shared.testBuild = false;
  await mountBrowser({initial:'/?game=th08', host});
  await React.act(async () => api.getTestSession().gameData.openManual());
  await click('.game-install-dialog [data-install-action=import]');
  const input = node('.game-install-dialog input[type=file]');
  assert.equal(input.multiple, true, 'the production entry enables native multi-selection');
  assert.match(input.accept, /\.dat/);
  assert.match(input.accept, /\.ttc/);
  assert.match(input.accept, /\.otf/);
  assert.equal(env.document.querySelector('#gameDataImportInput'), null, 'there is only one real file selection path');
  await React.act(async () => {input.dispatchEvent(new env.window.Event('cancel'));});
});

test('actual BrowserLauncher: iPhone game import opens without a stale file filter and survives cancellation', async t => {
  const nav = env.window.navigator;
  const previous = Object.getOwnPropertyDescriptor(nav, 'userAgent');
  t.onTestFinished(() => {
    if (previous) Object.defineProperty(nav, 'userAgent', previous);
    else delete nav.userAgent;
  });
  Object.defineProperty(nav, 'userAgent', {configurable: true, value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'});
  await mountBrowser({initial:'/?game=th08', host:developmentAcquisitionHost(['th08']), touchDevice:true});
  node('#fileInput').accept = '.rpy';
  await React.act(async () => api.getTestSession().gameData.openManual());
  const input = node('.game-install-dialog input[type=file]');
  for (let attempt = 0; attempt < 2; attempt++) {
    await click('.game-install-dialog [data-install-action=import]');
    assert.equal(input.hasAttribute('accept'), false);
    assert.equal(input.multiple, true);
    await React.act(async () => {input.dispatchEvent(new env.window.Event('cancel'));});
    assert.equal(!env.document.querySelector('.game-install-dialog'), false);
  }
  await click('.game-install-dialog .ui-kit-dialog-close');
  await React.act(async () => api.getTestSession().requestInstallation({game:'th08', version:'original'}));
  await until(() => env.document.querySelector('.game-install-dialog input[type=file]'), 'install dialog picker');
  const installer = node('.game-install-dialog input[type=file]');
  let opened;
  installer.addEventListener('click', () => {
    opened = {accept: installer.getAttribute('accept'), multiple: installer.multiple};
  });
  await click('.game-install-dialog [data-install-action=import]');
  assert.deepEqual(opened, {accept: null, multiple: true});
  await React.act(async () => installer.dispatchEvent(new env.window.Event('cancel')));
  assert.equal(installer.isConnected, true);
  await click('.game-install-dialog .ui-kit-dialog-close');
});

test('actual BrowserLauncher: th17 groups character names and labels animal spirits from the catalog', async () => {
  await mountBrowser({initial:'/en.html?game=th17', host:developmentAcquisitionHost(['th17'])});
  const matrix = node('.clear-matrix[data-clear-game="th17"]');
  const names = [...matrix.querySelectorAll('.clear-loadout-text')].map(value => value.textContent);
  assert.deepEqual(names, ['Reimu', 'Marisa', 'Youmu']);
  for (const character of [0,1,2]) {
    const branches = [...matrix.querySelectorAll(`tr[data-character="${character}"] small`)].map(value => value.textContent);
    assert.deepEqual(branches, ['Wolf', 'Otter', 'Eagle']);
  }
});

test('actual BrowserLauncher: failed installation explains the server error and keeps an entry for retry', async () => {
  const game = 'hsob';
  const {descriptor} = await api.parsePackageZip(importPackageFile(game));
  const host = subsetHost([game], {multiplayer: false});
  host.shared.testBuild = true;
  host.games[game].gameData.path = PRODUCT_GAMES[game].package.dataTarget.slice(1);
  host.games[game].offlineCompatibility = structuredClone(siteManifest('import').games.th06.offlineCompatibility);
  host.games[game].offlineCompatibility.runtimeCompatibility.dataLayout = host.games[game].gameData.layout;
  const catalog = {schema: 'eagler-touhou/release-catalog/1', games: {[game]: {revision: descriptor.revision, descriptor: 'hsob.package.json'}}};
  await mountBrowser({initial: '/en.html?game=hsob&test', host, fetchBoundary(url) {
    if (url.pathname.endsWith('/release-catalog.json')) return Response.json(catalog);
    if (url.pathname.endsWith('/hsob.package.json')) return Response.json(descriptor);
    if (Object.values(descriptor.files).some(file=>url.pathname==='/'+file.source)) return new Response('Unavailable',{status:503});
  }});
  await until(() => node('#launchText').textContent === 'Install game' && !node('#launch').disabled, 'installation is available');
  await click('#launch');
  await until(()=>env.document.querySelector('.game-install-dialog [data-install-action=download]')?.disabled===false,'installation plan is ready');
  await click('.game-install-dialog [data-install-action=download]');
  await until(() => api.getTestSession().downloads.getSnapshot().failed.length === 1, 'the failure is recorded');
  assert.match(node('.game-install-shortcut').textContent, /Failed/i);
  await click('.game-install-shortcut');
  assert.match(node('[data-download-failed="hsob"] p').textContent, /503/);
  assert.ok(node('[data-download-failed="hsob"] button').textContent.includes('Retry'));
  await click('[data-download-failed="hsob"] button:last-child');
  await selectImport(new NativeFile([], 'empty.zip'));
  assert.equal(api.getTestSession().downloads.getSnapshot().failed.length, 1);
  await selectImport(importPackageFile(game));
  assert.equal(api.getTestSession().downloads.getSnapshot().failed.length, 0);
  assert.equal(env.document.querySelector('.game-install-dialog .install-resource-error'), null);
  await click('.game-install-dialog .ui-kit-dialog-close');
  assert.equal(env.document.querySelector('[data-download-failed="hsob"]'), null);
  assert.equal(playerOpen(), false);
});

test('actual BrowserLauncher: importing for an earlier original job preserves the selected visual pack', async () => {
  await mountBrowser({initial: '/en.html?game=th06', resourceMode: 'import'});
  const session = api.getTestSession(), game = 'th06';
  let visual;
  await React.act(async () => {
    visual = await session.acquisition.importPackage({game, file: importPackageFile(game, 'beauty', Uint8Array.of(8, 9, 10))});
  });
  await until(() => session.settings.getSnapshot().context.beautyInstalled, 'visual pack is available');
  await React.act(async () => {
    session.settings.setGameVersion('beauty');
    session.requestInstallation({game, version: 'original'});
  });
  await selectImport(importPackageFile(game));
  await React.act(async () => {
    assert.equal(session.settings.getGameVersion(game), 'beauty');
    assert.equal((await api.readCurrentPackageGeneration(game, {gameVersion: 'beauty'})).generation.id, visual.id);
    assert.ok((await api.readCurrentPackageGeneration(game, {gameVersion: 'original'})).generation);
  });
});

for (const [game, requested, declared] of [['th06', 'original', 'beauty'], ['th07', 'beauty', 'original']]) {
  test(game + ' keeps a ZIP and its companion font in the declared edition', async () => {
    await mountBrowser({initial: '/en.html?game=' + game, host: installedHost([game]),
      seedPackages: [importPackageFile(game, requested), importPackageFile(game, declared)]});
    const session = api.getTestSession();
    const current = async gameVersion => (await api.readCurrentPackageGeneration(game, {gameVersion})).generation;
    let previous;
    await React.act(async () => {
      previous = await current(requested);
      session.requestInstallation({game, version: requested});
    });
    const preference = session.settings.getGameVersion(game);
    await selectImport(importPackageFile(game, declared, Uint8Array.of(5, 6, 7)), new NativeFile(['ttcf-test'], 'msgothic.ttc'));
    await React.act(async () => {
      assert.equal((await current(requested)).id, previous.id);
      const {files} = await current(declared);
      assert.equal(await (await api.readPackageObject(files.font.objectId)).blob.text(), 'ttcf-test');
      assert.equal(session.settings.getGameVersion(game), preference);
    });
  });
}

test('a companion file cannot overwrite a newer installation and can be retried separately', async () => {
  const game = 'th06', font = new NativeFile(['ttcf-test'], 'msgothic.ttc');
  const replacement = await api.parsePackageZip(importPackageFile(game, 'original', Uint8Array.of(8, 9, 10)));
  await mountBrowser({initial: '/en.html?game=th06', host: installedHost([game]), seedPackages: [game]});
  const session = api.getTestSession(), current = async () => (await api.readCurrentPackageGeneration(game)).generation;
  await React.act(async () => {await session.metadata.initialize(); session.requestInstallation({game, version: 'original'});});
  let newer;
  api.setMetadataReadGate((id, version) => {
    if (id !== game || version !== 'original') return;
    // Another tab commits during the ZIP's post-install refresh.
    api.setMetadataReadGate(null);
    return api.installParsedPackageZip(replacement).then(result => {newer = result.generation;});
  });
  await selectImport(importPackageFile(game, 'original', Uint8Array.of(5, 6, 7)), font);
  await React.act(async () => {assert.equal((await current()).id, newer.id);});
  assert.ok(node('.game-install-dialog [role=alert]').textContent);
  await selectImport(font);
  await React.act(async () => {
    const {files} = await current();
    assert.equal(files['game-data'].objectId, newer.files['game-data'].objectId);
    assert.equal(await (await api.readPackageObject(files.font.objectId)).blob.text(), 'ttcf-test');
  });
});

test('a late font download keeps the local import, completed job and current preferences', async () => {
  const game='th07', job={game,version:'original'};
  let release, requests=0;
  const response=new Promise(resolve=>{release=resolve;});
  await mountBrowser({initial:'/en.html?game='+game,host:installedHost([game]),seedPackages:[game],fetchBoundary(url) {
    if (url.pathname.endsWith('/msgothic.ttc')) {requests++;return response;}
  }});
  const session=api.getTestSession();
  const open=async()=>{
    await React.act(async()=>session.requestInstallation(job));
    await until(()=>env.document.querySelector('.game-install-dialog [data-install-action=download]')?.disabled===false,'font plan');
  };
  try {
    await React.act(async()=>{
      await session.metadata.initialize();
      await session.installation.remove(game,job.version,'/msgothic.ttc');
    });
    await open();
    await click('.game-install-dialog [data-install-action=download]');
    await until(()=>requests===1,'waiting for the missing font');
    await open();
    await selectImport(new NativeFile(['ttcf local'],'msgothic.ttc'));
    await React.act(async()=>session.settings.setMusic('ogg-stream',{prepare:true}));
    await React.act(async()=>release(new Response('ttcf remote')));
    await until(()=>!session.downloads.getSnapshot().active,'font queue settles');
    assert.deepEqual(session.downloads.getSnapshot().failed,[]);
    assert.equal(session.settings.getSnapshot().musicPreference,'ogg-stream');
    assert.equal(requests,1);
    await React.act(async()=>{
      const {generation}=await api.readCurrentPackageGeneration(game);
      assert.equal(await (await api.readPackageObject(generation.files.font.objectId)).blob.text(),'ttcf local');
      assert.ok((await session.installation.plan(game,job.version)).required.every(row=>row.ready));
    });
  } finally {release(new Response('ttcf remote'));}
});

test('actual BrowserLauncher: cancelling an offline ZIP preserves the previous game data until retry', async () => {
  await mountBrowser({initial: '/en.html?game=th06', host: installedHost(['th06', 'th07']), seedPackages: ['th06', 'th07']});
  const session = api.getTestSession();
  const current = async game => {
    const {generation} = await api.readCurrentPackageGeneration(game);
    const file = await api.readPackageObject(generation.files['game-data'].objectId);
    return {id: generation.id, bytes: [...new Uint8Array(await file.blob.arrayBuffer())]};
  };
  const install = (game, bytes, ...args) => session.installation.importFiles(game, 'original',
    [importPackageFile(game, 'original', Uint8Array.from(bytes))], ...args);
  await React.act(async () => {
    const first = await current('th06'), other = await current('th07');
    const controller = new AbortController();
    await assert.rejects(install('th06', [4, 5, 6], controller.signal, undefined, progress => {
      if (progress.completed === 1) controller.abort();
    }), {name: 'AbortError'});
    assert.deepEqual(await current('th06'), first);
    assert.deepEqual(await current('th07'), other);
    await install('th06', [4, 5, 6]);
    await install('th07', [7, 8, 9]);
    assert.deepEqual((await current('th06')).bytes, [4, 5, 6]);
    assert.deepEqual((await current('th07')).bytes, [7, 8, 9]);
  });
});

test('actual BrowserLauncher: import-only installation → invalid file → valid canonical ZIP waits for an explicit Start', async () => {
  const f = await mountBrowser({initial: '/en.html?game=th06', resourceMode: 'import'});
  await until(() => node('#launchText').textContent === 'Install game' && !node('#launch').disabled, 'import-only installation is ready');
  await click('#launch'); await until(() => !!env.document.querySelector('.game-install-dialog'), 'main import-required window opens');
  assert.equal(node('#decisionDialog').open, false); assert.equal(playerOpen(), false); assert.equal(f.navigations.length, 0);
  await selectImport(new NativeFile([], 'empty.zip'));
  assert.equal(!env.document.querySelector('.game-install-dialog'), false); assert.equal(String(node('.game-install-dialog input[type=file]').disabled), 'false');
  await React.act(async () => {assert.equal((await api.readCurrentPackageGeneration('th06')).generation, null, 'invalid input cannot install a partial current generation');});
  await selectImport(importPackageFile());
  await until(() => [...env.document.querySelectorAll('.install-resource-required li')].every(row=>row.dataset.ready==='true'), 'valid canonical ZIP prepares every required resource');
  await click('.game-install-dialog .ui-kit-dialog-close');
  assert.equal(commands().includes('launch'), false); assert.equal(playerOpen(), false);
  assert.equal(f.navigations.length, 0); assert.equal(!env.document.querySelector('.game-install-dialog'), true, api.getTestSession().gameData.getSnapshot().reason);
  await until(() => node('#launchText').textContent === 'Start game', 'install refreshes the primary button');
  await start(); await until(() => commands().includes('launch'), 'explicit Start launches the installed package');
  assert.equal(playerOpen(), true); assert.equal(node('#decisionDialog').open, false);
  let current; await React.act(async () => {current = await api.readCurrentPackageGeneration('th06');});
  assert.equal(current.generation.descriptor.revision, 'synthetic-import-r1');
  assert.deepEqual(f.dataReads, [[1, 2, 3]], 'actual managed DATA callback reads the installed canonical object');
  for (const path of ['/紅魔郷CM.DAT', '/msgothic.ttc', '/unifont.otf']) {
    assert.deepEqual(f.nativeWrites.findLast(write => write.path === path)?.bytes, [1, 2, 3], path);
  }
  assert.equal(commands().filter(command => command === 'launch').length, 1);
  await back(); await until(() => !playerOpen(), 'imported session closes through actual save boundary');
});

test('actual BrowserLauncher: StrictMode initialization owns one notice request, iframe, DATA callback and player input lifetime', async () => {
  const f = await mountBrowser({seedPackages: ['th06'], strictMode: true}); await tick();
  assert.equal(f.order.filter(value => value === 'boot-ready').length, 1);
  assert.equal(f.fetches.filter(item => new URL(item.url).pathname.endsWith('/NOTICE.txt')).length, 0);
  assert.equal(env.document.querySelectorAll('#gameFrame').length, 1);
  assert.equal(typeof env.window.__eaglerPrepareManagedRuntimeDataV1, 'function');
  await start(); await until(() => commands().includes('launch'), 'StrictMode real session launches');
  await React.act(async () => {
    env.window.dispatchEvent(new env.window.KeyboardEvent('keydown', {code: 'KeyZ', key: 'z', keyCode: 90}));
    env.window.dispatchEvent(new env.window.KeyboardEvent('keyup', {code: 'KeyZ', key: 'z', keyCode: 90}));
  });
  assert.equal(f.outbound.filter(message => message.command === 'keyboard').length, 2, 'strict remount does not duplicate input forwarding');
  await back(); await until(() => !playerOpen(), 'StrictMode owner closes normally');
});

// These are supplemental owner-integration checks derived from main1493–1521,
// 4840–4845 and9742–9751. The original browser scenarios remain unchanged.
function installedHost(ids, options) {
  const host = subsetHost(ids, options);
  for (const game of ids) host.games[game].gameData.path = PRODUCT_GAMES[game].package.dataTarget.slice(1);
  return host;
}
function subsetHost(ids, {multiplayer = true} = {}) {
  const value = siteManifest(), template = value.games.th06;
  value.games = Object.fromEntries(ids.map(id => [id, {...structuredClone(template), runtime: `runtime/${id}/${id}.html`,
    multiplayerRuntime: multiplayer ? `runtime/${id}mp/${id}.html` : undefined,
    gameData: {...template.gameData, path: `${id}.data`, layout: fixtureDataLayout(id)}}]));
  return value;
}
async function acceptHeldHost(f) {
  await React.act(async () => {f.releaseHost();});
  await until(() => f.order.includes('boot-ready'), 'first real Host finished');
}
function visibleOptions() {return env.document.querySelector('[data-game-detail], .tools[data-state="open"]:not([inert])');}

test('desktop book opens one inline game detail and keeps the library controls mounted', async () => {
  const f = await mountBrowser({initial: '/', host: subsetHost(['th06', 'th07']),
    seedStorage: storage => storage.values.set('eagler.book.library-disclosures', JSON.stringify({windows:false}))});
  const search = node('#librarySearch');
  node('.book-view-covers .book-card[data-book-card="th06"] .book-art');
  node('.book-view-covers .book-card[data-book-card="th06"] .book-identity');
  assert.equal(node('[data-book-category-disclosure="windows"]').getAttribute('aria-expanded'), 'false');
  await click('.book-grid [data-book-product="th06"]');
  await until(() => !!env.document.querySelector('[data-game-detail="th06"] #launch'), 'TH06 has a start action');
  const detail = '[data-game-detail="th06"]';
  node(`${detail} .book-game-detail-hero #launch`);
  node(`${detail} .book-game-detail-hero #gamePackageImport`);
  const statistics = node(`${detail} .book-game-detail-statistics`);
  const gameSettings = node(`${detail} .book-game-detail-settings`);
  assert.equal(statistics.getAttribute('aria-labelledby'), 'bookGameStatistics');
  const matrix = node(`${detail} .clear-matrix[data-clear-game="th06"]`);
  assert.equal(matrix.querySelectorAll('tr[data-group-start="true"]').length, 2);
  assert.equal(matrix.querySelectorAll('tr[data-shot]').length, 4);
  assert.equal(matrix.querySelectorAll('tbody [data-status="unread"]').length, 20);
  assert.equal(gameSettings.getAttribute('aria-labelledby'), 'bookGameSettings');
  assert.ok(gameSettings.querySelector('.options-settings'));
  assert.equal(env.document.querySelector(`${detail} #libraryBack`), null);
  assert.equal(gameSettings.hidden, true);
  await click('#gameSettingsOpen');
  assert.equal(gameSettings.hidden, false);
  assert.ok(node(`${detail} #launch`).closest('[hidden][inert]'));
  await click('#libraryBack');
  await until(() => gameSettings.hidden, 'settings return to the same desktop game detail');
  assert.equal(env.document.querySelector('#libraryBackdrop'), null);
  assert.equal(node('#librarySearch'), search);
  assert.equal(node('.game-library').hasAttribute('inert'), false);
  assert.equal(node('[data-book-category-disclosure="windows"]').getAttribute('aria-expanded'), 'true');
  assert.equal(node('[data-book-sidebar-product="th06"]').getAttribute('aria-current'), 'page');
  await click('[data-book-sidebar-product="th07"]');
  await until(() => !!env.document.querySelector('[data-game-detail="th07"] #launch'), 'TH07 has a start action');
  assert.equal(new URLSearchParams(f.router.state.location.search).get('game'), 'th07');
  assert.equal(env.document.querySelectorAll('#launch').length, 1);
  await click('[data-book-category="all"]');
  await until(() => !visibleOptions(), 'book returns to the cover grid');
  assert.equal(node('#librarySearch'), search);
  node('.book-view-covers .book-card[data-book-card="th06"]');
  assert.equal(node('[data-book-category-disclosure="windows"]').getAttribute('aria-expanded'), 'true');
  await click('.book-view-switch [data-book-view="list"]');
  await until(() => env.document.querySelector('.book-view-list .book-card[data-book-card="th06"]'), 'desktop can switch to list view');
  await click('.book-grid [data-book-product="th06"]');
  await until(() => env.document.querySelector('[data-game-detail="th06"] #launch'), 'detail also opens from list view');
  await back();
  await until(() => env.document.querySelector('.book-view-list .book-card[data-book-card="th06"]'), 'returning preserves list view');
  await click('.book-view-switch [data-book-view="covers"]');
  await until(() => env.document.querySelector('.book-view-covers .book-card[data-book-card="th06"]'), 'desktop can switch back to covers');
});

test('mobile book opens full-page progress and settings with file management and launch actions', async t => {
  const matchMedia = env.window.matchMedia;
  t.onTestFinished(() => {env.window.matchMedia = matchMedia;});
  env.window.matchMedia = query => {
    const media = matchMedia.call(env.window, query);
    if (query === '(max-width: 780px)') Object.defineProperty(media, 'matches', {value: true});
    return media;
  };
  await mountBrowser({initial: '/', actualHistory: true, touchDevice: true, mobileDevice: true, host: subsetHost(['th06', 'th07']), seedPackages: ['th06']});
  const card = '.book-grid [data-book-product="th06"]';
  await click(card);
  const detail = node('.tools[data-full-page][data-state="open"]');
  assert.equal(detail.getAttribute('aria-modal'), 'true');
  assert.equal(node('.game-library').hasAttribute('inert'), true);
  assert.equal(env.document.querySelector('[data-game-detail]'), null);
  const actions = '[data-full-page] .launch-actions';
  const emptyCells = detail.querySelectorAll('.clear-matrix[data-clear-game="th06"] tbody [data-status="unread"]');
  assert.equal(emptyCells.length, 20);
  const start = node(`${actions} #launch`);
  const importButton = node(`${actions} #gamePackageImport`);
  const settings = '.mobile-game-settings .options-settings';
  assert.equal(detail.querySelector(settings), null);
  await click('#gameSettingsOpen');
  node(settings);
  assert.ok(start.closest('[hidden][inert]'));
  assert.ok(importButton.closest('[hidden][inert]'));
  await click('#libraryBack');
  await until(() => !detail.querySelector(settings), 'settings returns to the same detail');
  assert.equal(start.closest('[inert]'), null);
  assert.equal(importButton.closest('[inert]'), null);
  await click('#gamePackageImport');
  await until(() => env.document.querySelector('.local-resource-manager'), 'mobile detail opens file management');
  await click('.local-resource-manager .ui-kit-dialog-close');
  await until(() => !env.document.querySelector('.local-resource-manager'), 'file management closes back to the detail');
  await click('#libraryBack');
  await until(() => !visibleOptions(), 'mobile detail closes back to the book');
  assert.equal(node('.game-library').hasAttribute('inert'), false);
  node(`.book-view-covers ${card}`);
  await click(card);
  const label = key => api.translate(api.getTestSession().getSnapshot().locale, key);
  await until(() => node('#launchText').textContent === label('action.start') && !node('#launch').disabled, 'installed game is ready');
  await click(`${actions} #launch`);
  await until(() => node('#decisionDialog').open, 'mobile detail asks about touch input before launching');
  assert.equal(node('#decisionTitle').textContent, label('touch.disabledInputTitle'));
  assert.equal(commands().includes('launch'), false);
});

for (const action of ['import', 'delete']) {
  test(`actual BrowserLauncher: file manager releases the temporary writer after verified ${action}`, async () => {
    const game = 'th06', path = 'th06.cfg';
    const f = await mountBrowser({initial:'/?game=th06&lang=en', host:installedHost([game]), seedPackages:[game]});
    const session = api.getTestSession();
    if (action === 'delete') {
      f.storedFiles.set(path, [1]);
      await React.act(() => putLocalFiles('/savesth06', {[path]:[1]}));
    }
    await click('#gamePackageImport');
    await click('.local-resource-manager .settings-navigation-row:last-child');
    const trigger = action === 'delete' ? '.local-file-list button:last-child' : '.local-resource-manager footer button';
    await until(() => env.document.querySelector(trigger)?.disabled === false, 'file actions ready');
    await click(trigger);
    await click('#localFileChangeConfirm');
    if (action === 'import') await chooseStorageFile({name:path});
    await until(() => commands().includes(action === 'import' ? 'write' : 'remove') &&
      !env.document.querySelector('.local-resource-manager [role="status"]'), 'file verification finished');
    assert.equal(env.document.querySelector('.local-resource-manager [role="alert"]')?.textContent, undefined);
    assert.deepEqual(f.storedFiles.get(path), action === 'import' ? [3,7,9] : undefined);
    assert.equal(session.getRuntime().getSnapshot().epoch, null);
    assert.equal(f.native.location.href, 'about:blank');
    assert.equal(playerOpen(), false);
  });
}

test('resource management Back unwinds subpages and confirmations before closing its parent', async () => {
  const f=await mountBrowser({initial:'/?game=th07',host:subsetHost(['th07'])});
  const session=api.getTestSession(), actions=[];
  session.localFiles=async (_game,action)=>{actions.push(action);return [{path:'score.dat',size:12}];};
  session.installation.plan=async()=>({required:[{id:'data',title:'Game data',ready:true,downloadable:false}],music:{id:'music',title:'Music',ready:false,downloadable:false},languages:[],dataReady:true});
  session.installation.remove=async()=>{assert.fail('Back must not remove resources');};
  const detailKey=f.router.state.location.key;
  await click('#gamePackageImport');
  const managerKey=f.router.state.location.key;
  await click('.local-resource-manager .settings-navigation-row:nth-child(2)');
  await until(()=>env.document.querySelector('.local-file-list li'),'files load');
  const filesKey=f.router.state.location.key;
  await click('.local-file-list button:last-child');
  assert.equal(node('#localFileChangeDialog').open,true);
  await back();
  assert.equal(node('#localFileChangeDialog').open,false);
  assert.equal(f.router.state.location.key,filesKey);
  assert.equal(actions.includes('delete'),false,'Back never deletes a file');
  await click('.local-resource-manager footer button');
  assert.equal(node('#localFileChangeDialog').open,true);
  await click('#localFileChangeCancel');
  assert.equal(f.router.state.location.key,filesKey,'Cancel consumes its history entry');
  await back();
  assert.equal(f.router.state.location.key,managerKey);
  node('.local-resource-manager .settings-navigation-row');
  await click('.local-resource-manager .settings-navigation-row:first-child');
  await until(()=>env.document.querySelector('.game-install-dialog'),'game resources open');
  const resourcesKey=f.router.state.location.key;
  await click('.install-remove-all button');
  assert.equal(node('#removeLocalResourceDialog').open,true);
  await back();
  assert.equal(node('#removeLocalResourceDialog').open,false);
  assert.equal(f.router.state.location.key,resourcesKey);
  await back();
  assert.equal(f.router.state.location.key,managerKey);
  await back();
  assert.equal(f.router.state.location.key,detailKey);
  assert.equal(env.document.querySelector('.local-resource-manager'),null);
  await click('#gamePackageImport');
  await click('.local-resource-manager .settings-navigation-row:first-child');
  await click('.game-install-dialog .ui-kit-dialog-close');
  assert.equal(f.router.state.location.key,detailKey,'Close skips the whole manager, including its child entry');
});

test('an import-only installation leads with import and closes without leaving the game', async () => {
  const host = siteManifest('import');
  host.games.th07 = {...developmentAcquisitionHost(['th07']).games.th07, offlineCompatibility: host.games.th06.offlineCompatibility};
  const f = await mountBrowser({initial: '/ja.html', host, holdHost: true});
  const sharedFonts = importPackageFile('th06', 'original', strToU8('ttcf'));
  await React.act(async () => api.installParsedPackageZip(await api.parsePackageZip(sharedFonts)));
  await acceptHeldHost(f);
  await click('.book-grid [data-book-product="th07"]');
  await until(() => env.document.querySelector('[data-game-detail="th07"] #launch:enabled'), 'the selected game accepts installation');
  const detailKey = f.router.state.location.key;
  assert.equal(new URLSearchParams(f.router.state.location.search).get('game'), 'th07');
  const t = key => api.translate('ja', key);
  for (const close of ['back', 'button']) {
    assert.equal(node('#launchText').textContent, t('downloadTasks.acquire'));
    await click('#launch');
    await until(() => env.document.querySelector('.install-resource-required'), 'required resources checked');
    assert.equal(node('[data-install-action="import"]').textContent.trim(), t('action.import'));
    assert.equal(env.document.querySelector('[data-install-action="download"]'), null);
    assert.equal(node('.install-import-hint').textContent, t('installResources.missingRequired'));
    if (close === 'back') {
      await back();
    } else {
      let requested = false;
      node('.game-install-dialog input[type=file]').addEventListener('click', () => {requested = true;});
      await selectImport(importPackageFile('th07'));
      assert.ok(requested, 'Import opens the file picker');
      await click('.game-install-dialog .ui-kit-dialog-close');
    }
    await until(() => !env.document.querySelector('.game-install-dialog'), 'request is dismissed');
    assert.equal(f.router.state.location.key, detailKey);
    assert.equal(playerOpen(), false);
  }
  await until(() => node('#launchText').textContent === t('action.start'), 'the imported game is ready');
  assert.ok((await api.readCurrentPackageGeneration('th07')).generation);
});

test('book details read only current single-player cloud statistics and keep them across resize', async t => {
  const previousMedia = env.window.matchMedia;
  const media = new env.window.EventTarget();
  let compact = false;
  Object.defineProperty(media, 'matches', {get: () => compact});
  env.window.matchMedia = query => query === '(max-width: 780px)' ? media : previousMedia.call(env.window, query);
  t.onTestFinished(() => {env.window.matchMedia = previousMedia;});
  api.setBookStatisticsEnabled(true);
  api.setAccountSessionResult({user: {username: 'alice', name: 'Alice'}});
  let requests = 0, fail = false, selectedRevision = 2;
  const save = (product, game, revision, bestScore, playtimeSeconds = 3660) => ({
    product, revision, uploadedAt: '2026-11-05T00:00:00.000Z', files: [],
    statistics: {game, parserVersion: 1, format: 'classic', complete: true, playtimeSeconds, applicationTimeSeconds: null,
      playCount: 0, clearCount: 1, loadouts: [], warnings: [],
      progress: [{character: 0, shot: 1, difficulty: 'normal', cleared: true, oneCreditClear: true, clearCount: 1,
        playCount: 1, bestScore, playtimeSeconds: null}]},
  });
  api.setAccountRequest(async path => {
    assert.equal(path, 'v1/me/cloud-saves');
    requests++;
    if (fail) throw new Error('temporary cloud save outage');
    return {
      products: [{id: 'th06', game: 'th06', multiplayer: false, files: [], requiredFiles: [], revision: selectedRevision},
        {id: 'th07', game: 'th07', multiplayer: false, files: [], requiredFiles: [], revision: 1}],
      saves: [save('th06', 'th06', 1, 111), save('th06mp', 'th06', 2, 222), save('th06', 'th06', 2, 4567),
        save('th07', 'th06', 1, 333), save('th07', 'th07', 1, 89, null)],
      limits: {fileBytes: 1024, totalBytes: 2048, files: 6},
    };
  });
  await mountBrowser({initial: '/?lang=en', host: subsetHost(['th06', 'th07'])});
  assert.equal(requests, 0, 'the game grid does not fetch private statistics');
  await click('.book-grid [data-book-product="th06"]');
  const th06 = '[data-statistics-game="th06"][data-cloud-record="true"]', th07 = '[data-statistics-game="th07"][data-cloud-record="true"]';
  await until(() => !!env.document.querySelector(th06), 'active TH06 revision appears');
  assert.equal(node('[data-game-detail="th06"] .game-detail-metrics dl > :last-child dd').textContent, '1 hr');
  const clearedShot = `${th06} tr[data-character="0"][data-shot="1"] [data-difficulty="normal"] [data-status="one-credit"]`;
  assert.match(node(clearedShot).getAttribute('title'), /4,567/);
  node(`${th06} tr[data-character="0"][data-shot="0"] [data-difficulty="normal"] [data-status="unread"]`);
  node(`${th06} tr[data-character="1"][data-shot="1"] [data-difficulty="normal"] [data-status="unread"]`);
  await click(clearedShot);
  assert.match(node('.clear-score-popup').textContent, /4,567/);
  await click(clearedShot);
  await click('[data-book-sidebar-product="th07"]');
  await until(() => !!env.document.querySelector(th07), 'TH07 shows its own cloud record');
  assert.match(node(`${th07} .clear-mark[data-status="one-credit"]`).getAttribute('title'), /89/);
  assert.equal(node('[data-game-detail="th07"] .game-detail-metrics dl > :last-child dd').textContent, '—');
  assert.equal(env.document.querySelectorAll(`${th07} td[data-difficulty="phantasm"] [data-status="unread"]`).length, 6);
  assert.equal(env.document.querySelector(th06), null);
  const url = currentUrl();
  await React.act(async () => {compact = true; media.dispatchEvent(new env.window.Event('change'));});
  node(`[data-full-page] ${th07}`);
  assert.equal(currentUrl(), url);
  assert.equal(requests, 1, 'game and viewport switches reuse the same cloud-save list');
  fail = true;
  await React.act(async () => {env.window.dispatchEvent(new env.window.Event('cloud-save-change'));});
  assert.match(node('[data-full-page] .book-game-stats-message').textContent, /temporarily unavailable/);
  fail = false;
  await click('[data-full-page] .book-game-stats-message button');
  node(`[data-full-page] ${th07}`);
  await React.act(async () => {compact = false; media.dispatchEvent(new env.window.Event('change'));});
  await click('[data-book-sidebar-product="th06"]');
  selectedRevision = 3;
  await React.act(async () => {env.window.dispatchEvent(new env.window.Event('cloud-save-change'));});
  assert.equal(node('.book-game-detail .book-game-stats-message').textContent, api.translate('en', 'cloudSave.noSave'));
  node('[data-statistics-game="th06"][data-cloud-record="false"] [data-difficulty="normal"] [data-status="unread"]');
  api.setAccountSessionResult(null);
  await React.act(async () => env.window.dispatchEvent(new env.window.StorageEvent('storage', {key: 'account-session-changed'})));
  const login = node('.book-game-detail .book-game-stats-message a');
  assert.equal(new URL(login.href, 'https://example.test').searchParams.get('next'), currentUrl());
  assert.equal(env.document.querySelector('[data-cloud-record="true"]'), null);
  node('[data-statistics-game="th06"] .clear-matrix[data-clear-game="th06"]');
  assert.equal(requests, 4, 'the guest view never reads private statistics');
});

for (const [game, character, shot, name, difficulty] of [
  ['th16', 2, 'none', 'Aya', 'normal'], ['th17', 2, 1, 'Otter', 'lunatic'],
]) test(`book details show ${game} local clears after a save import without an account`, async () => {
  const host = developmentAcquisitionHost([game]);
  host.shared.testBuild = true;
  await mountBrowser({initial: '/en.html?game=' + game + '&test', host});
  const matrix = `.clear-matrix[data-clear-game="${game}"]`;
  const row = `${matrix} [data-character="${character}"][data-shot="${shot}"]`;
  const cell = rank => `${row} [data-difficulty="${rank}"] [data-status]`;
  await until(() => env.document.querySelector(cell(difficulty))?.dataset.status === 'unread', 'empty save is unread');
  const root = '/saves' + game;
  await React.act(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = env.window.indexedDB.open(root, 21);
      request.onupgradeneeded = () => request.result.createObjectStore('FILE_DATA');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const bytes = windowsScoreFile(game);
    await new Promise((resolve, reject) => {
      const tx = db.transaction('FILE_DATA', 'readwrite');
      tx.objectStore('FILE_DATA').put({mode: 0o100666, timestamp: 1, contents: bytes},
        root + (game === 'th16' ? '/jp' : '') + '/score' + game + '.dat');
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
    db.close();
    env.window.dispatchEvent(new env.window.CustomEvent('local-score-change', {detail: game}));
  });
  await until(() => env.document.querySelector(cell(difficulty))?.dataset.status === 'cleared', 'local score is loaded');
  assert.match(node(row).textContent, new RegExp(name, 'i'));
  assert.match(node(cell(difficulty)).getAttribute('title'), /421,002/);
  assert.equal(node(cell('extra')).dataset.status, 'one-credit');
  assert.equal(node(cell('easy')).dataset.status, 'uncleared');
  assert.equal(node(cell('hard')).dataset.status, 'not-attempted');
});

test('book details reuse the profile matrix and keep TH15 mode records separate', async () => {
  api.setBookStatisticsEnabled(true);
  api.setAccountSessionResult({user: {username: 'alice', name: 'Alice'}});
  api.setAccountRequest(async path => {
    assert.equal(path, 'v1/me/cloud-saves');
    const score = (mode, character, bestScore, oneCreditClear) => ({
      mode, character, shot: null, difficulty: 'normal', cleared: true, oneCreditClear, clearCount: 1,
      playCount: 1, bestScore, playtimeSeconds: null,
    });
    return {
      products: [{id: 'th15', game: 'th15', multiplayer: false, files: [], requiredFiles: [], revision: 1}],
      saves: [{product: 'th15', revision: 1, uploadedAt: '2026-11-05T00:00:00.000Z', files: [],
        statistics: {game: 'th15', parserVersion: 1, format: 'classic', complete: true, playtimeSeconds: null,
          applicationTimeSeconds: null, playCount: 2, clearCount: 2, loadouts: [], warnings: [],
          progress: [score('legacy', 0, 100, true), score('pointdevice', 1, 200, false)]}}],
      limits: {fileBytes: 1024, totalBytes: 2048, files: 6},
    };
  });
  await mountBrowser({initial: '/?game=th15&lang=en', host: developmentAcquisitionHost(['th15'])});
  const chart = '.clear-matrix[data-clear-game="th15"]';
  const normal = character => `${chart} [data-character="${character}"] [data-difficulty="normal"] [data-status]`;
  await until(() => env.document.querySelector(normal(0))?.dataset.status === 'one-credit', 'Legacy Reimu clear appears');
  assert.equal(node(normal(1)).dataset.status, 'unread');
  const pointdevice = '[data-statistics-game="th15"] .clear-matrix-modes button:last-child';
  await click(pointdevice);
  assert.equal(node(pointdevice).getAttribute('aria-checked'), 'true');
  assert.equal(node(normal(0)).dataset.status, 'unread');
  assert.equal(node(normal(1)).dataset.status, 'cleared');
  assert.match(node(normal(1)).getAttribute('title'), /200/);
  assert.equal(env.document.querySelectorAll(`${chart} tr[data-character]`).length, 4);
});

for (const preview of ['touch', 'touch-hud']) test(`actual BrowserLauncher: boot ${preview} is a one-time preference override before Host, with no native or history side effects`, async () => {
  const initial = `/?game=th07&preview=${preview}&keep=a%20b#retained`;
  const f = await mountBrowser({initial, holdHost: true, host: subsetHost(['th07']), seedStorage(storage) {
    storage.values.delete('eagler-touch-help-seen-v8');
    storage.values.set(api.gamePreferenceStorageKey('th07'), JSON.stringify({music: 'none', options: {touchEnabled: false, focusHitboxEnabled: true}}));
  }});
  const frame = node('#gameFrame'), player = node('#player'), help = node('#touchHelp'), image = player.style.getPropertyValue('--touch-preview-image');
  const settings = api.getTestSession().settings;
  assert.equal(settings.getSnapshot().options.touchEnabled, true);
  assert.equal(settings.getSnapshot().options.focusHitboxEnabled, true, 'routed TH07 preferences precede preview');
  assert.equal(playerOpen(), true); assert.equal(player.classList.contains('touch-preview'), true);
  assert.equal(player.classList.contains('touch-enabled'), true); assert.match(image, /th07-card\.webp/);
  assert.equal(help.open, preview === 'touch');
  assert.equal(currentUrl(), initial); assert.equal(f.routeEvents.length, f.initialRouteCount);
  assert.deepEqual(f.navigations, []); assert.deepEqual(commands(), []); assert.equal(f.fullscreen, null);
  assert.equal(f.storage.getItem('eagler-touch-help-seen-v8'), null);
  assert.equal(f.storage.writes.some(([key, value]) => key === api.sharedTouchPreferenceStorageKey && JSON.parse(value).touchEnabled), false, 'preview never persists the enabled override');
  await acceptHeldHost(f);
  assert.equal(settings.getSnapshot().options.touchEnabled, false, 'first Host restores the saved disabled preference');
  assert.equal(node('#gameFrame'), frame); assert.equal(node('#player'), player); assert.equal(node('#touchHelp'), help);
  assert.equal(playerOpen(), true); assert.equal(player.classList.contains('touch-preview'), true);
  assert.equal(player.classList.contains('touch-enabled'), false);
  assert.equal(player.style.getPropertyValue('--touch-preview-image'), image); assert.equal(help.open, preview === 'touch');
  assert.equal(currentUrl(), initial); assert.equal(f.routeEvents.length, f.initialRouteCount);
  assert.deepEqual(f.navigations, []); assert.deepEqual(commands(), []); assert.equal(f.order.includes('fullscreen-enter'), false);
  assert.equal(f.storage.getItem('eagler-touch-help-seen-v8'), null);
  await React.act(async () => {for (const type of ['keydown', 'keyup']) env.window.dispatchEvent(new env.window.KeyboardEvent(type, {code: 'KeyZ', key: 'z', keyCode: 90, bubbles: true}));});
  assert.deepEqual(commands(), [], 'static preview never creates a gameplay input owner');
});

for (const editing of [false, true]) test(`actual BrowserLauncher: a late manifest preserves the selected game and ${editing ? 'unsaved touch layout' : 'options'}`, async () => {
  const initial = '/?game=th06&keep=a%20b#retained';
  const f = await mountBrowser({initial, holdHost: true, host: subsetHost(['th09', 'th07']), seedStorage(storage) {
    storage.values.set(api.gamePreferenceStorageKey('th06'), JSON.stringify({music: 'none', options: {focusHitboxEnabled: true}}));
  }});
  await click('#gameSettingsOpen');
  await openGameSettingsGroup('displayOptions');
  let image, bombStyle;
  if (editing) {
    await openGameSettingsGroup('mobileOptions');
    await click('#touchLayoutEdit');
    await until(() => env.document.querySelector('#touchLayoutSave')?.disabled === false, 'editor draft initialized before Host');
    image = node('#player').style.getPropertyValue('--touch-preview-image');
    const bomb = node('#touchBomb');
    await React.act(async () => {
      bomb.dispatchEvent(new env.window.PointerEvent('pointerdown', {bubbles: true, pointerId: 7, pointerType: 'mouse', button: 0, clientX: 175, clientY: 225}));
      env.document.dispatchEvent(new env.window.PointerEvent('pointermove', {bubbles: true, pointerId: 7, pointerType: 'mouse', clientX: 207, clientY: 241}));
      env.document.dispatchEvent(new env.window.PointerEvent('pointerup', {bubbles: true, pointerId: 7, pointerType: 'mouse', clientX: 207, clientY: 241}));
    });
    bombStyle = bomb.getAttribute('style');
    assert.equal(f.fullscreen, node('#player')); assert.ok(image && image !== 'none');
  }
  const routes = f.routeEvents.length;
  await acceptHeldHost(f);
  assert.equal(node('#gameId').dataset.game, 'th06');
  assert.equal(node('#focusHitboxToggle').getAttribute('aria-checked'), 'true');
  assert.ok(visibleOptions()); assert.equal(currentUrl(), initial); assert.equal(f.routeEvents.length, routes);
  assert.deepEqual(f.navigations, []); assert.deepEqual(commands(), []);
  if (editing) {
    assert.equal(f.fullscreen, node('#player'));
    assert.equal(node('#player').style.getPropertyValue('--touch-preview-image'), image);
    assert.equal(node('#touchBomb').getAttribute('style'), bombStyle, 'draft placement survives metadata arrival');
    assert.equal(f.order.filter(value => value === 'fullscreen-enter').length, 1); assert.equal(f.order.includes('fullscreen-exit'), false);
    await click('#touchLayoutExit'); assert.equal(node('#decisionDialog').open, true, 'draft remains unsaved');
    await click('#decisionCancel');
    await click('#touchLayoutSave');
    await click('#touchLayoutExit');
    await until(() => !playerOpen(), 'saved layout can close');
    await click('#touchLayoutEdit');
    await until(() => env.document.querySelector('#touchLayoutSave')?.disabled === false, 'saved layout reopens');
    assert.equal(node('#touchBomb').getAttribute('style'), bombStyle);
  } else assert.equal(playerOpen(), false);
});

for (const query of ['', 'game=th99&']) test(`actual BrowserLauncher: an unavailable default leaves the library open for ${query ? 'an unknown game' : 'no game'}`, async () => {
  const initial = '/?' + query + 'keep=a%20b#retained', f = await mountBrowser({initial, holdHost: true, host: subsetHost(['th09', 'th07'])});
  assert.equal(visibleOptions(), null);
  await acceptHeldHost(f);
  assert.equal(visibleOptions(), null); assert.equal(playerOpen(), false); assert.equal(currentUrl(), initial); assert.equal(f.routeEvents.length, f.initialRouteCount);
  assert.deepEqual(f.navigations, []);
  await click('.book-grid [data-book-product="th07"]');
  assert.ok(visibleOptions(), 'a library card opens its real settings on the first click');
  assert.match(node('#status').textContent, /東方妖々夢/);
  assert.equal(node('#gameId').dataset.game, 'th07');
});

for (const format of ['token', 'legacy']) test(`test-only TH12 room refresh preserves the invited product before Host metadata (${format})`, async () => {
  const host = developmentAcquisitionHost(['th07', 'th12']); host.shared.testBuild = true;
  const initial = format === 'token' ? '/?j=' + api.encodeRoomInvite({g:'th12mp',r:'1234',f:true,a:'join'}) : '/?game=th12mp&mpRoom=1234';
  const f = await mountBrowser({initial,host,holdHost:true}), session = api.getTestSession();
  await until(() => !!session.room.service.getSnapshot().room, 'invited room restored before Host');
  assert.equal(session.room.service.getSnapshot().product, 'th12mp');
  assert.equal(session.settings.getSnapshot().context.productId, 'th12mp');
  assert.equal(api.resolveRoomInvite(new URL(currentUrl(),env.window.location.href)).g, 'th12mp');
  await acceptHeldHost(f);
  assert.equal(session.room.service.getSnapshot().product, 'th12mp');
  assert.equal(session.settings.getSnapshot().context.productId, 'th12mp');
  assert.equal(api.resolveRoomInvite(new URL(currentUrl(),env.window.location.href)).g, 'th12mp');
});

for (const room of [false, true]) test(`actual BrowserLauncher: same-base missing MP Runtime ${room ? 'retains the restored room' : 'hides options but retains catalog content'}`, async () => {
  const initial = `/?game=th06mp${room ? '&mpRoom=1234' : ''}&keep=a%20b#retained`;
  const f = await mountBrowser({initial, holdHost: true, host: subsetHost(['th06'], {multiplayer: false})});
  const frame = node('#gameFrame');
  if (room) await until(() => !!env.document.querySelector('#mpRoomCode'), 'room restored before Host');
  else assert.ok(visibleOptions());
  const code = env.document.querySelector('#mpRoomCode'), address = currentUrl(), routes = f.routeEvents.length;
  if (room) {
    assert.equal(code.textContent, '1234');
    assert.deepEqual(f.warnings, [], 'main app7604–7618 must seed direct-room history after Router activation');
    assert.equal(f.router.state.location.state?.eaglerTouhouMpRoom, '1234', 'main direct-room history marker is committed before Host');
  }
  await acceptHeldHost(f);
  assert.equal(visibleOptions(), null); assert.equal(node('#gameId').textContent, 'th06 | MP', 'removed card does not substitute a different retained panel');
  assert.equal(currentUrl(), address); assert.equal(f.routeEvents.length, routes); assert.equal(node('#gameFrame'), frame);
  assert.deepEqual(f.navigations, []); assert.equal(playerOpen(), room, 'restored room keeps its Player workspace visible without starting a Runtime');
  if (room) {
    assert.equal(node('#mpRoomCode'), code); assert.equal(code.textContent, '1234');
    assert.equal(node('#mpRoomView').hidden, false); assert.equal(env.document.body.classList.contains('mp-room-active'), true);
  }
});

test('actual BrowserLauncher: canonical installed hint preserves session-only language/options after first Host', async () => {
  const host = siteManifest(), language = {id: 'en', title: 'English', pack: {url: 'lang/en.zip', bytes: 3, sha256: 'c'.repeat(64), runtimeVersion: 'fixture', files: 1}};
  host.games.th06.languages.push(language); host.games.th06.languageOptions.push(language);
  const f = await mountBrowser({host, seedStorage(storage) {storage.values.set(api.languagePreferenceStorageKey('th06'), 'ja');}});
  await openGameSettingsGroup('displayOptions');
  f.storage.blocked = true;
  await React.act(async () => {const language = node('#languageSelect'); language.value = 'en'; language.dispatchEvent(new env.window.Event('change', {bubbles: true}));});
  await click('#focusHitboxToggle');
  assert.equal(node('#languageSelect').value, 'en'); assert.equal(node('#focusHitboxToggle').getAttribute('aria-checked'), 'true');
  await click('#gamePackageImport');
  await click('.local-resource-manager .settings-navigation-row');
  await until(() => !!env.document.querySelector('.game-install-dialog'), 'resource manager opens the shared installation view');
  await selectImport(importPackageFile());
  await until(() => [...env.document.querySelectorAll('.install-resource-required li')].every(row=>row.dataset.ready==='true'), 'manual import prepares the resources');
  await click('.game-install-dialog .ui-kit-dialog-close');
  await React.act(async () => {assert.equal((await api.readCurrentPackageGeneration('th06')).generation.descriptor.revision, 'synthetic-import-r1');});
  await tick();
  assert.equal(node('#languageSelect').value, 'en'); assert.equal(node('#focusHitboxToggle').getAttribute('aria-checked'), 'true');
  assert.equal(f.storage.getItem(api.languagePreferenceStorageKey('th06')), 'ja');
  assert.equal(playerOpen(), false); assert.deepEqual(f.navigations, []);
});

for (const close of ['Exit', 'Back']) test(`actual BrowserLauncher: original touch-settings144–151 hidden retained editor opens from home and ${close} returns home`, async () => {
  const f = await mountBrowser({host: subsetHost(['th06', 'th07'])}), frame = node('#gameFrame');
  await openGameSettingsGroup('mobileOptions'); await click('#touchLayoutEdit');
  await until(() => env.document.querySelector('#touchLayoutSave')?.disabled === false, 'first retained-product editor initialized');
  await click('#touchLayoutExit');
  if (node('#decisionDialog').open) await click('#decisionConfirm');
  await until(() => !env.document.querySelector('#touchLayoutEditor'), 'first editor closes, as original lines136–143');

  // The retained settings owner remains available to programmatic editor entry
  // after returning home, without selecting another product.
  await click('[data-book-category="all"]');
  await until(() => !visibleOptions(), 'Back returns to home');
  const home = currentUrl(), homeKey = f.router.state.location.key, retainedButton = node('#touchLayoutEdit');
  assert.equal(visibleOptions(), null); assert.equal(currentUrl(), home);
  assert.equal(node('#gameId').dataset.game, 'th06', 'the original sequence still owns the previously selected TH06 settings');
  if (!node('#mobileOptions').classList.contains('open')) await click('#mobileOptionsToggle');
  assert.equal(node('#mobileOptions').classList.contains('open'), true);
  await React.act(async () => {node('#touchLayoutEdit').click();});
  await until(() => env.document.querySelector('#touchLayoutSave')?.disabled === false, 'original programmatic hidden-button click opens its retained editor');
  assert.equal(node('#touchLayoutEditor').hidden, false, 'original test-touch-settings-browser.py151 assertion');
  assert.equal(node('#touchLayoutEdit'), retainedButton); assert.equal(node('#gameId').dataset.game, 'th06');
  const preview = node('#player').style.getPropertyValue('--touch-preview-image');
  const cover = await readFile(resolve(project, 'app/components/launcher/book-covers/th06.webp'));
  assert.ok(preview === 'url("data:image/webp;base64,' + cover.toString('base64') + '")', 'the retained editor uses the TH06 book cover');
  assert.equal(visibleOptions(), null, 'home-parent editor does not invent an open options surface behind itself');
  assert.equal(currentUrl(), home); assert.notEqual(f.router.state.location.key, homeKey);
  assert.equal(node('#gameFrame'), frame); assert.deepEqual(f.navigations, []);

  if (close === 'Exit') await click('#touchLayoutExit'); else await back();
  if (node('#decisionDialog').open) await click('#decisionConfirm');
  await until(() => !env.document.querySelector('#touchLayoutEditor') && !playerOpen(), `${close} closes only the editor`);
  assert.equal(visibleOptions(), null); assert.equal(currentUrl(), home); assert.equal(f.router.state.location.key, homeKey);
  assert.equal(node('#gameFrame'), frame); assert.equal(node('#gameId').dataset.game, 'th06');
});

for (const game of ['th06', 'th07']) test(`actual BrowserLauncher: ${game} MP stale/current native Exit preserves the canonical room, then room Back leaves once`, async () => {
  const product = `${game}mp`, host = subsetHost([game]);
  host.shared.netplayRelay = 'wss://relay.invalid/socket';
  host.games[game].multiplayerRuntime = `runtime/${game}/multiplayer/${game}.html?hosted=1&v=test-multiplayer`;
  const f = await mountBrowser({initial: `/?game=${product}&keep=a%20b`, host, socketBoundary: true, seedPackages: [game]});
  const frame = node('#gameFrame');
  // Original test-mp-runtime-exit-room.py152–159 expects an old visible home
  // card/online-fold route that final main no longer exposes. This fixture
  // enters direct MP options and invokes the retained native DOM action only;
  // it does not certify that superseded original browser setup as passing.
  assert.equal(node('#mpCreateRoom').disabled, false);
  await click('#mpCreateRoom');
  await until(() => f.sockets.length === 1 && !!env.document.querySelector('#mpRoomCode'), 'actual room owner creates its lobby transport');
  const socket = f.sockets[0], endpoint = new URL(socket.url), code = node('#mpRoomCode').textContent;
  assert.equal(endpoint.searchParams.get('room'), `${product}-${code}`);
  const localClientId = endpoint.searchParams.get('lobby'); assert.ok(localClientId);
  await React.act(async () => {
    socket.open();
    socket.message({type: 'state', roomDirectory: {version: 1, controlModes: true}, room: {
      code, playerCount: 2, difficulty: 1, phase: 'lobby', inputDelay: 0, predictionLimit: 8, startSerial: 0,
      seats: [{clientId: localClientId, name: 'A', loadout: 0, ready: false, offline: false}, null], spectators: [],
    }});
  });
  assert.equal(node('#mpLocalPlayer').hidden, false); assert.equal(socket.sent.filter(message => message.type === 'take-seat').length, 1);
  const roomElement = node('#mpRoomView');
  await click('[data-mp-seat="0"] .mp-seat-edit');
  await until(() => node('#mpRoomPanel').open, 'actual personal panel opens');
  assert.equal(node('#mpCheckGame').disabled, false, 'original MP Exit171');
  await click('#mpCheckGame');
  await until(() => commands().includes('launch'), 'canonical preparation and actual Runtime preflight reach launch ACK');
  const configure = f.outbound.find(message => message.command === 'configure');
  assert.equal(configure.options.multiplayerPreflight === true, false, 'original181–183: TH06/TH07 omit TH08-only preflight role');
  assert.equal(!!configure.options.netplayMode, false, 'original184–186: game check cannot join gameplay transport');
  assert.match(f.native.location.href, new RegExp(`/runtime/${game}/multiplayer/${game}\\.html`));
  assert.match(f.native.location.href, /runtimeVariant=multiplayer/);
  assert.deepEqual(f.dataReads, [[1, 2, 3]], 'game check reuses the room instance and its installed DATA');
  const epoch = f.native.envelope.epoch, documentBefore = f.native.document;
  await React.act(async () => {f.native.emit('exit', {epoch: epoch - 1, status: 'error'});}); await tick();
  assert.equal(playerOpen(), true, 'original188–190: stale native exit is ignored');
  assert.equal(f.native.document, documentBefore); assert.equal(node('#gameFrame'), frame);
  const roomKey = `eagler-touhou-${product}-room-v1`, removals = f.sessionStorage.removals.filter(key => key === roomKey).length;
  await React.act(async () => {f.native.emit('exit', {status: 'error'});});
  await until(() => !api.getTestSession().getSnapshot().playerOpen && !api.getTestSession().getRuntime().getSnapshot().launched, 'current authenticated native error Exit retires gameplay');
  assert.equal(node('#player').classList.contains('room-workspace'), true, 'the same Player returns to its room workspace');
  assert.equal(commands().includes('sync'), false, 'main5502–5506 native Exit has no surviving save receiver');
  assert.equal(node('#decisionDialog').open, false);
  assert.equal(node('#mpRoomView').hidden, false); assert.equal(node('#mpRoomCode').textContent, code);
  assert.equal(node('#mpLocalPlayer').hidden, false); assert.equal(node('#gameId').textContent, `${game} | MP`);
  // Original201 requires has-selection, but pinned main4569/4593 expressly
  // removes it for index349's library-layout. Keep that original assertion
  // unchanged and unresolved for paired browser execution; do not add a class
  // to production merely to satisfy its obsolete presentation premise.
  assert.equal(node('#main').classList.contains('has-selection'), false, 'pinned main library-layout presentation');
  assert.equal(env.document.body.classList.contains('mp-room-active'), true);
  // Original202–203 assert obsolete raw game/mpRoom query keys. Keep those
  // original bytes unchanged; here read the actual main token via its parser.
  const invite = api.resolveRoomInvite(new URL(currentUrl(), env.window.location.href));
  assert.equal(invite?.g, product); assert.equal(invite?.r, code);
  assert.equal(JSON.parse(f.sessionStorage.getItem(roomKey)).room.code, code, 'original204–210 retains room session');
  assert.equal(f.sessionStorage.removals.filter(key => key === roomKey).length, removals);
  assert.equal(socket.closes.length, 0); assert.equal(f.sockets.length, 1); assert.equal(node('#gameFrame'), frame);

  // Preserve the original212–213 personal-panel layer before exercising the
  // next system Back as a supplemental room-leave variant of original214–216.
  if (node('#mpRoomPanel').open) await click('#mpRoomPanelClose');
  await until(() => !node('#mpRoomPanel').open, 'only the personal panel closes');
  assert.equal(socket.closes.length, 0); assert.equal(node('#mpRoomCode').textContent, code);
  await back();
  await until(() => api.resolveRoomInvite(new URL(currentUrl(), env.window.location.href)) === null, 'next Back clears the room route');
  assert.equal(api.resolveRoomInvite(new URL(currentUrl(), env.window.location.href)), null);
  assert.equal(f.sessionStorage.getItem(roomKey), null);
  assert.equal(f.sessionStorage.removals.filter(key => key === roomKey).length, removals + 1);
  assert.deepEqual(socket.closes, [{code: 1000, reason: 'leave room'}]); assert.equal(f.sockets.length, 1);
  assert.equal(node('#gameFrame'), frame); assert.equal(commands().includes('sync'), false);
  assert.ok(!env.document.querySelector('#mpRoomView') || node('#mpRoomView').hidden,
    `original215: room is hidden after leave; DOM=${JSON.stringify({count: env.document.querySelectorAll('#mpRoomView').length, sameNode: env.document.querySelector('#mpRoomView') === roomElement, connected: roomElement.isConnected, hidden: roomElement.hidden, parent: roomElement.parentElement?.id, parentClass: roomElement.parentElement?.className, roomActive: env.document.body.classList.contains('mp-room-active'), saved: f.sessionStorage.getItem(roomKey), closes: socket.closes})}`);
  await click('#mpCreateRoom');
  await until(() => f.sockets.length === 2 && !!env.document.querySelector('#mpRoomCode'), 'new room can enter after actual leave');
  const nextSocket = f.sockets[1], nextCode = node('#mpRoomCode').textContent;
  await React.act(async () => {
    nextSocket.open(); nextSocket.message({type: 'state', roomDirectory: {version: 1, controlModes: true}, room: {
      code: nextCode, playerCount: 2, difficulty: 1, phase: 'lobby', inputDelay: 0, predictionLimit: 8, startSerial: 0,
      seats: [{clientId: new URL(nextSocket.url).searchParams.get('lobby'), name: 'A', loadout: 0, ready: false}, null], spectators: [],
    }});
  });
  assert.equal(env.document.querySelectorAll('#mpRoomView').length, 1); assert.notEqual(node('#mpRoomView'), roomElement);
  assert.equal(roomElement.isConnected, false); assert.equal(node('#mpRoomView').hidden, false); assert.equal(node('#mpLocalPlayer').hidden, false);
  assert.equal(JSON.parse(f.sessionStorage.getItem(roomKey)).room.code, nextCode);
  assert.equal(socket.closes.length, 1); assert.equal(nextSocket.closes.length, 0); assert.equal(node('#gameFrame'), frame);
});

for (const game of ['th06', 'th07', 'th08', 'th09', 'th10']) test(`actual BrowserLauncher: original ${game} multiplayer Replay Runtime path and configure contract`, async () => {
  const product = `${game}mp`, host = subsetHost([game]), runtimePath = `runtime/${game}/multiplayer/${game}.html`;
  host.games[game].multiplayerRuntime = `${runtimePath}?hosted=1&v=test-multiplayer`;
  // Same explicit setup boundary as above: the old home-card activation is
  // baseline-conflicted, so it is not counted as original browser acceptance.
  const f = await mountBrowser({touchDevice: true, initial: `/?game=${product}&keep=a%20b`, host, seedPackages: [game], autoReady: game !== 'th09',
    seedStorage(storage) {if (game === 'th09') storage.values.set('eagler-touhou-runtime-diagnostics-v1', '1');}});
  const frame = node('#gameFrame');
  const assertPlaybackOnly = () => {
    for (const selector of ['#touchDirectSurface', '#touchHud', '#touchEscape', '#touchRestart', '#touchThpracMenu', '.touch-utility-row', '#runtimeDiagnostics'])
      assert.equal(env.document.querySelector(selector), null, `Replay workspace must not mount gameplay overlay ${selector}`);
    assert.equal(node('#player').classList.contains('touch-enabled'), false);
  };
  if (game === 'th09') {
    await React.act(async () => {api.getTestSession().settings.setOption('touchEnabled', true);});
    await React.act(async () => {
    const database = await new Promise((resolve, reject) => {const request = env.window.indexedDB.open('/savesth09mp', 21); request.onupgradeneeded = () => request.result.createObjectStore('FILE_DATA'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);});
    await new Promise((resolve, reject) => {const transaction = database.transaction('FILE_DATA', 'readwrite'); transaction.objectStore('FILE_DATA').put({mode: 0o100666, timestamp: new Date(2000), contents: new Uint8Array([3,4,5])}, '/savesth09mp/replay/th9_01.rpy'); transaction.oncomplete = resolve; transaction.onabort = () => reject(transaction.error);});
    database.close();
    });
    await click('#mpReplayViewer'); await until(() => env.document.querySelector('[data-replay-watch="replay/th9_01.rpy"]'), 'TH09 opens its independent file listing');
    assertPlaybackOnly();
    await until(() => f.navigations.length === 1, 'TH09 automatically starts its player without selecting a file');
    assert.equal(api.getTestSession().getRuntime().getSnapshot().ready, false, 'the file list is usable before game readiness');
    const document = f.native.document;
    await click('[aria-label='+JSON.stringify(api.translate(api.getTestSession().getSnapshot().locale,'replay.ui.manage',{name:'th9_01.rpy'}))+']');await click('.replay-file-menu [role="menuitem"]');
    await until(() => f.downloads.length === 1, 'TH09 file download completes before inspecting its name');
    assert.equal(f.downloads[0].name, 'th9_01.rpy', 'direct download succeeds while the native ready message is withheld');
    let imported;
    await React.act(async () => {imported = api.getTestSession().importFile('replay', new NativeFile([new Uint8Array([8,9])], 'th9_02.rpy'), product);});
    await tick();assert.equal(commands().includes('write'), false);assert.equal(f.native.document, document, 'a queued import does not replace the loading player');
    await click('[data-replay-watch="replay/th9_01.rpy"]');
    assert.equal(commands().includes('playback'), false, 'selection waits for the same in-flight preparation');
    await React.act(async () => {
      const parsed = new URL(f.native.location.href);
      const data = await env.window.__eaglerPrepareManagedRuntimeDataV1({game, generation: parsed.searchParams.get('gameGeneration'), epoch: f.native.envelope.epoch});
      f.dataReads.push([...new Uint8Array(data.buffer)]);f.native.emit('ready');
    });
    await React.act(async () => {await imported;});
    assert.equal(f.native.document, document);assert.equal(f.navigations.length, 1);assert.deepEqual(f.storedFiles.get('replay/th9_02.rpy'), [8,9]);
  } else await click('#mpReplayViewer');
  await until(() => commands().includes('launch') && (game !== 'th09' || commands().includes('playback')), 'actual Replay action configures and launches the multiplayer Runtime');
  const source = f.native.location.href, configure = f.outbound.find(message => message.command === 'configure');
  // Original test-multiplayer-replay-launcher-browser.py170–174, observing
  // the actual navigated document rather than Runtime model bookkeeping.
  assert.ok(source.includes(`/${runtimePath}`), source);
  assert.ok(source.includes('runtimeVariant=multiplayer'), source);
  assert.ok(configure); assert.equal(configure.options.replayViewer, true);
  assert.equal(api.getTestSession().getPlayerMode(), 'replay');
  assert.equal(node('#decisionDialog').open, false, 'touchscreen Replay is a viewing mode and needs no gameplay-input reminder');
  assert.equal(Object.keys(configure.options).some(key => key.startsWith('netplay')), false);
  assert.equal(playerOpen(), true); assert.equal(node('#gameFrame'), frame); assert.deepEqual(f.dataReads, [[1, 2, 3]]);
  assert.equal(f.sockets.length, 0, 'Replay viewer never creates room/gameplay transport');
  if (game === 'th09') {
    assert.equal(api.getTestSession().getActiveSettings().options.touchEnabled, true, 'touch preference is retained without mounting its gameplay owner');
    assertPlaybackOnly();
    const inputs = f.outbound.filter(message => message.command === 'keyboard').length;
    await React.act(async () => {env.window.dispatchEvent(new env.window.KeyboardEvent('keydown', {code: 'KeyZ', key: 'z', keyCode: 90, bubbles: true, cancelable: true}));});
    assert.equal(f.outbound.filter(message => message.command === 'keyboard').length, inputs, 'Replay workspace does not forward game keyboard input');
    assert.equal(f.outbound.find(message => message.command === 'playback')?.path, 'replay/th9_01.rpy');
    await React.act(async () => {api.getTestSession().setLocale('en');});
    const labels=['Reimu','Marisa','Sakuya','Youmu','Reisen','Cirno','Lyrica','Mystia','Tewi','Yuuka','Aya','Medicine','Komachi','Shikieiki','Merlin','Lunasa'];
    const playback={kind:'replay',path:'replay/th9_01.rpy',frame:120,total:600,paused:true,seeking:false,target:null,rate:1,ended:false,difficulty:1,stage:9,roundStarts:[0,160,400]};
    for(let left=0;left<16;left++){
      const right=15-left;
      await React.act(async()=>{f.native.emit('runtime-info',{playback:{...playback,left,right}});});
      assert.equal(node('.replay-current p span:last-child').textContent,`${labels[left]} vs ${labels[right]}`,'both native character IDs resolve through the shared catalog');
    }
    assert.equal(env.document.querySelectorAll('.replay-round-marker').length,3);
    await click('.replay-round-marker[aria-label='+JSON.stringify(api.translate(api.getTestSession().getSnapshot().locale,'replay.ui.roundAria',{round:2,time:'0:02'}))+']');
    assert.equal(f.outbound.findLast(message=>message.command==='playback').action,'seek');
    assert.equal(f.outbound.findLast(message=>message.command==='playback').value,160);
    await React.act(async()=>{f.native.emit('runtime-info',{playback:{...playback,left:0,right:1,roundStarts:undefined}});});
    assert.equal(env.document.querySelectorAll('.replay-round-marker').length,0,'original files without optional markers retain a working seekbar');
    await React.act(() => node('[aria-label='+JSON.stringify(api.translate(api.getTestSession().getSnapshot().locale,'replay.ui.progress'))+']').dispatchEvent(new env.window.KeyboardEvent('keydown', {key:'ArrowRight', code:'ArrowRight', bubbles:true})));
    assert.equal(f.outbound.findLast(message=>message.command==='playback').action,'seek');
    assert.equal(f.outbound.findLast(message=>message.command==='playback').value,121,'unmarked recordings remain seekable through the keyboard');
    await click('.replay-transport [aria-label='+JSON.stringify(api.translate(api.getTestSession().getSnapshot().locale,'replay.ui.fullscreen'))+']');
    assert.equal(f.fullscreen, node('#gameViewport'), 'Replay fullscreen owns only the stable game viewport');
    assert.equal(f.fullscreen.contains(frame), true);
    assert.equal(f.fullscreen.contains(node('.replay-file-browser')), false);
    assert.equal(f.fullscreen.contains(node('.replay-transport')), false);
    await click('.replay-fullscreen-exit');assert.equal(f.fullscreen, null);
    await click('.replay-back');
  } else {
    assertPlaybackOnly();
    assert.ok(node('.replay-file-browser'));assert.ok(node('.replay-transport'));
    await click('.replay-back');
  }
  await until(() => !playerOpen(), 'Replay exit closes through the actual Runtime owner');
  assert.equal(node('#gameFrame'), frame);
});

for (const action of ['back', 'local', 'account', 'withdraw']) test(`actual BrowserLauncher: waiting for cloud saves respects ${action}`, async () => {
  let release, requestSignal;
  const pending = new Promise(resolve => {release = resolve;});
  const {requests} = enableCloudSessions({onList(signal) {requestSignal = signal; return pending;}});
  const host = subsetHost(['th06', 'th07']);
  const f = await mountBrowser({initial: '/?game=th07', host, seedPackages: ['th07'], seedStorage(storage) {
    storage.values.set(api.gamePreferenceStorageKey('th07'), JSON.stringify({music: 'none', musicPreferenceExplicit: true}));
  }});
  const session = api.getTestSession();
  const label = key => api.translate(session.getSnapshot().locale, key);
  async function startInstalled() {
    await until(() => !node('#launch').disabled && node('#launchText').textContent === label('action.start'), 'installed th07 is ready');
    await click('#launch');
    await until(() => node('#decisionDialog').open, 'music choice opens');
    await click('#decisionConfirm');
  }
  try {
    await until(() => api.testAccountSession.getSnapshot().user?.username === 'alice', 'first account signs in');
    await startInstalled();
    await until(() => node('#decisionDialog').open && node('#decisionCancel').textContent === label('cloudSave.playBrowserOnly'),
      'the prepared game offers local play while waiting for cloud saves', 5000);
    assert.equal(commands().includes('launch'), false);
    if (action === 'back') {
      await back();
      await until(() => !playerOpen(), 'Back abandons this launch');
    } else if (action === 'withdraw') {
      delete host.games.th07;
      await React.act(async () => session.metadata.initialize());
      await until(() => !playerOpen(), 'the unavailable game returns to its own detail');
    } else if (action === 'local') {
      await click('#decisionCancel');
    } else {
      api.setAccountSessionResult({user: {username: 'bob', name: 'Bob'}});
      await React.act(async () => env.window.dispatchEvent(new env.window.StorageEvent('storage', {key: 'account-session-changed', newValue: 'elsewhere'})));
      await until(() => api.testAccountSession.getSnapshot().user?.username === 'bob', 'the other account is active');
    }
    await until(() => requestSignal?.aborted, 'the first account request is cancelled');
  } finally {await React.act(async () => release());}
  if (action === 'withdraw') {
    assert.equal(node('#gameId').dataset.game, 'th07');
    assert.equal(node('#launch').disabled, true);
    assert.equal(commands().includes('launch'), false);
    assert.deepEqual(requests, ['v1/me/cloud-saves']);
    return;
  }
  if (action === 'back') {
    assert.equal(commands().includes('launch'), false);
    await startInstalled();
    await until(() => node('#decisionDialog').open || requests.includes('v1/me/cloud-saves/th07/sessions'), 'the new save check settles');
    assert.equal(node('#decisionDialog').open, false, 'an abandoned launch cannot create a save conflict on retry');
  } else {
    await until(() => session.getRuntime().getSnapshot().launched, 'local play continues');
    assert.deepEqual(requests, ['v1/me/cloud-saves'], 'neither account registers a local-only run');
  }
  assert.deepEqual(f.outbound.filter(message => message.command === 'launch').map(message => message.game), ['th07']);
}, 12000);

async function startBeforeHost(host) {
  const {requests} = enableCloudSessions();
  const f = await mountBrowser({initial: '/?game=th07&keep=a%20b#retained', holdHost: true, host,
    seedPackages: ['th06', 'th07'], seedStorage(storage) {
      storage.values.set(api.gamePreferenceStorageKey('th07'), JSON.stringify({music: 'none', musicPreferenceExplicit: true, options: {touchEnabled: false}}));
    }});
  const session = api.getTestSession();
  await until(() => api.testAccountSession.getSnapshot().user?.username === 'alice' && !node('#launch').disabled && node('#launchText').textContent === api.translate(session.getSnapshot().locale, 'action.start'), 'installed th07 is ready');
  await click('#launch');
  await until(() => node('#decisionDialog').open, 'the player is deciding whether to start th07 without music');
  assert.equal(playerOpen(), false);
  return {f, requests};
}

test('actual BrowserLauncher: the manifest confirms the selected game during fullscreen', async () => {
  const {f, requests} = await startBeforeHost(subsetHost(['th06', 'th07']));
  let releaseFullscreen;
  f.fullscreenReady = new Promise(resolve => {releaseFullscreen = resolve;});
  try {
    await click('#decisionConfirm');
    await until(() => f.order.includes('fullscreen-enter'), 'the player waits for fullscreen');
    await acceptHeldHost(f);
    assert.deepEqual(requests, []);
    await React.act(async () => releaseFullscreen());
    await until(() => requests.includes('v1/me/cloud-saves/th07/sessions'), 'the selected game registers its run');
    assert.deepEqual(f.outbound.filter(message => message.command === 'configure').map(message => message.game), ['th07']);
    assert.deepEqual(requests, ['v1/me/cloud-saves', 'v1/me/cloud-saves/th07/sessions']);
  } finally {releaseFullscreen();}
});

for (const boundary of ['warning', 'fullscreen']) test(`actual BrowserLauncher: the manifest drops the selected game during the ${boundary} step without launching another game`, async () => {
  const {f, requests} = await startBeforeHost(subsetHost(['th06']));
  let releaseFullscreen;
  if (boundary === 'fullscreen') {
    f.fullscreenReady = new Promise(resolve => {releaseFullscreen = resolve;});
    await click('#decisionConfirm');
    await until(() => f.order.includes('fullscreen-enter'), 'fullscreen requested for th07');
  }
  await acceptHeldHost(f);
  if (releaseFullscreen) await React.act(async () => releaseFullscreen());
  await until(() => !playerOpen() && !node('#decisionDialog').open, 'an unavailable game returns to its own detail');
  assert.equal(currentUrl(), '/?game=th07&keep=a%20b#retained');
  assert.equal(node('#gameId').dataset.game, 'th07');
  assert.equal(node('#launch').disabled, true);
  assert.match(node('#launchText').textContent, /th07/);
  assert.deepEqual(f.navigations, []); assert.deepEqual(commands(), []);
  assert.deepEqual(requests, [], 'no game starts a cloud save check');

  await click('.book-game-detail-back');
  await click('.book-grid [data-book-product="th06"]');
  await click('#launch');
  await until(() => node('#decisionDialog').open, 'an explicit choice can start th06');
  await click('#decisionConfirm');
  await until(() => requests.includes('v1/me/cloud-saves/th06/sessions'), 'the explicitly chosen game registers its run');
  assert.deepEqual(f.outbound.filter(message => message.command === 'configure').map(message => message.game), ['th06']);
  assert.deepEqual(requests, ['v1/me/cloud-saves', 'v1/me/cloud-saves/th06/sessions']);
});

test('actual BrowserLauncher: withdrawing a game does not replace an active run', async () => {
  const host = subsetHost(['th06', 'th07']);
  const {f, requests} = await startBeforeHost(host);
  const session = api.getTestSession();
  await acceptHeldHost(f);
  assert.equal(node('#decisionDialog').open, true);
  await click('#decisionConfirm');
  await until(() => requests.includes('v1/me/cloud-saves/th07/sessions'), 'the explicitly chosen game registers its run');
  assert.deepEqual(f.outbound.filter(message => message.command === 'configure').map(message => [message.game, message.music]), [['th07', 'none']]);
  delete host.games.th07;
  await React.act(async () => session.metadata.initialize());
  assert.equal(session.getRuntime().getSnapshot().launched, true);
  assert.equal(node('#gameId').dataset.game, 'th07');
  assert.deepEqual(requests, ['v1/me/cloud-saves', 'v1/me/cloud-saves/th07/sessions']);
  await back();
  await until(() => !playerOpen(), 'the original game closes normally');
  assert.equal(node('#gameId').dataset.game, 'th07');
  assert.equal(node('#launch').disabled, true);
  assert.equal(currentUrl(), '/?game=th07&keep=a%20b#retained');
});

test('actual BrowserLauncher: a late manifest keeps the new selection and its music warning', async () => {
  env.window.AudioContext = class {};
  try {
    const f = await mountBrowser({initial: '/en.html?game=th07', holdHost: true, host: subsetHost(['th06']), seedPackages: ['th06'], seedStorage(storage) {
      storage.values.set(api.gamePreferenceStorageKey('th07'), JSON.stringify({music: 'midi', musicPreferenceExplicit: true, options: {touchEnabled: false}}));
      storage.values.set(api.gamePreferenceStorageKey('th06'), JSON.stringify({music: 'none', musicPreferenceExplicit: true, options: {touchEnabled: false}}));
    }});
    await click('#gameSettingsOpen');
    await openGameSettingsGroup('advancedOptions');
    assert.equal(node('#musicSelect').value, 'midi');
    await click('#libraryBack');
    await click('[data-book-sidebar-product="th06"]');
    await acceptHeldHost(f);
    assert.equal(node('#gameId').dataset.game, 'th06');
    await click('#gameSettingsOpen');
    assert.equal(node('#musicSelect').value, 'none');
    await click('#libraryBack');
    await click('#launch');
    await until(() => node('#decisionDialog').open, 'the game starts with the current music warning');
    assert.match(node('#decisionMessage').textContent, /without music/i);
    assert.equal(playerOpen(), false); assert.deepEqual(f.navigations, []);
    await click('#decisionCancel');
  } finally {
    delete env.window.AudioContext;
  }
});

test('one Forward restores the last directory filter after returning to the library', async () => {
  const host = subsetHost(['th07', 'th09']);
  host.shared.netplayRelay = 'wss://relay.invalid/socket';
  const f = await mountBrowser({initial: '/', host, socketBoundary: true, directoryTransport: true, actualHistory: true});
  await click('.book-lobby-link');
  await until(() => f.sockets.length > 0, 'directory opened');
  const directory = f.sockets[0];
  await React.act(async () => {
    directory.open();
    directory.message({type: 'directory', version: 1, product: '', rooms: [], total: 0});
  });
  const toggle = product => `[data-lobby-rail-product="${product}"] [role="checkbox"]`;
  await click(toggle('th07mp'));
  await click(toggle('th09mp'));
  const shared = currentUrl();
  assert.equal(new URLSearchParams(env.window.location.search).get('games'), 'th07mp,th09mp');
  await browserBack();
  await until(() => currentUrl() === '/', 'Back returns directly to the library');
  await React.act(async () => {env.window.history.forward();});
  await until(() => currentUrl() === shared, 'Forward restores both games together');
  for (const product of ['th07mp', 'th09mp']) assert.equal(node(toggle(product)).getAttribute('aria-checked'), 'true');
  assert.equal(node('#lobbyOptionsDialog').open, false);
});

test('actual BrowserLauncher: the game strip supports single and multiple filters', async () => {
  const {session,directorySocket} = await liveActualDirectory();
  await until(() => !node('[data-lobby-toggle="th07mp"]').disabled, 'TH07 checkbox becomes interactive');
  await click('#lobbyGameRail .book-lobby-all');
  await click('[data-lobby-toggle="th06mp"]');
  await until(() => new URL(currentUrl(), env.window.location.href).searchParams.get('games') === 'th06mp', 'first checkbox creates an explicit filter');
  await click('[data-lobby-toggle="th07mp"]');
  await until(() => new URL(currentUrl(), env.window.location.href).searchParams.get('games') === 'th06mp,th07mp', 'second checkbox adds to the multi-filter');
  assert.equal((node('[data-lobby-toggle="th06mp"]').getAttribute('data-state') === 'checked'), true);
  assert.equal((node('[data-lobby-toggle="th07mp"]').getAttribute('data-state') === 'checked'), true);
  await click('[data-lobby-icon="th07mp"]');
  await until(() => new URL(currentUrl(), env.window.location.href).searchParams.get('games') === 'th07mp', 'main action selects only that work');
  assert.equal(node('[data-lobby-toggle="th06mp"]').getAttribute('aria-checked'), 'false');
  assert.equal(node('[data-lobby-toggle="th07mp"]').getAttribute('aria-checked'), 'true');
  await click('[data-lobby-icon="th06mp"]');
  await until(() => new URL(currentUrl(), env.window.location.href).searchParams.get('games') === 'th06mp','Mobile cover also selects one work');
  await click('[data-lobby-toggle="th07mp"]');
  await until(() => new URL(currentUrl(), env.window.location.href).searchParams.get('games') === 'th06mp,th07mp', 'mobile checkbox adds to the same selected products');
  assert.equal(node('[data-lobby-icon="th07mp"]').getAttribute('aria-pressed'), 'true');
  assert.equal(session.directory.getSnapshot().selectedProduct,'','Multiple checked products subscribe to all rooms');
  await React.act(async()=>directorySocket.message({type:'directory',version:1,product:'',total:1,rooms:[{product:'th07mp',code:'4321',capacity:2,phase:'lobby',joinable:true,seats:[{initial:'R'},null],difficulty:2}]}));
  assert.equal(node('.lobby-room-row').dataset.key,'th07mp-4321','The all-product response is filtered using the same checked products');
  assert.equal(node('#lobbyOptionsDialog').open, false, 'view-only does not open options');
  assert.ok(directorySocket, 'real directory transport remained mounted during filter changes');
});

for (const timing of ['together', 'after-directory']) test(`actual BrowserLauncher: directory filters and the masthead guide across Host timing (${timing})`, async () => {
  const keep = 'keep=a%20b&flag&empty=&keep=%2f%2F&raw=~';
  const directory = `/lobby.html?${keep}&lang=ja`;
  const f = await mountBrowser({initial: `/lobby.html?%67ame=th07mp&${keep}&game=th06mp&lang=ja#rooms`, actualHistory: true,
    holdHost: timing === 'after-directory' ? 'launcher' : true, host: subsetHost(['th06', 'th07'])});
  const all = '.lobby-game-sidebar [data-book-category="all"]';
  const th07 = '[data-lobby-rail-product="th07mp"]';
  const th06 = '[data-lobby-rail-product="th06mp"]';
  const th07Selected = () => env.document.querySelector(`${th07} [aria-pressed="true"]`);
  if (timing === 'after-directory') await until(th07Selected, 'directory shows th07 before the launcher receives its manifest');
  await React.act(async () => {f.releaseHost();});
  await until(() => api.getTestSession().metadata.getSnapshot().phase === 'ready' && th07Selected(), 'directory keeps th07 after both responses');
  assert.equal(node(`${th07} [role="checkbox"]`).getAttribute('aria-checked'), 'true');
  assert.equal(node('#lobbyOptionsDialog').open, false, 'the directory filter is not an instruction to open game settings');
  assert.deepEqual(new URLSearchParams(env.window.location.search).getAll('game'), ['th07mp']);
  assert.equal(playerOpen(), false); assert.deepEqual(f.navigations, []);
  await click(all);
  assert.equal(currentUrl(), `${directory}#rooms`);
  await click(`${th07} [aria-pressed]`);
  assert.equal(currentUrl(), `${directory}&games=th07mp#rooms`);
  assert.equal(node(`${th07} [role="checkbox"]`).getAttribute('aria-checked'), 'true');
  assert.equal(node('#lobbyOptionsDialog').open, false, 'game options are not opened from the directory card');
  await click(`${th06} [role="checkbox"]`);
  assert.deepEqual(new URLSearchParams(env.window.location.search).getAll('games'), ['th07mp,th06mp']);
  await click(`${th06} [aria-pressed]`);
  assert.equal(node('#lobbyOptionsDialog').open, false, 'viewing another game does not open settings');
  assert.equal(node(`${th07} [role="checkbox"]`).getAttribute('aria-checked'), 'false');
  await click('#mastheadHelpToggle');
  const guide = node('#mastheadHelpPanel a[href*="/docs/multiplayer"]');
  assert.equal(guide.textContent, api.translate('ja', 'multiplayerGuide.title'));
  assert.equal(guide.href, new URL('/docs/multiplayer?lang=ja', env.window.location.href).href);
  assert.equal(currentUrl(), `${directory}&games=th06mp#rooms`);
  assert.equal(node(`${th06} [role="checkbox"]`).getAttribute('aria-checked'), 'true');
  await React.act(async () => {env.window.history.back();});
  await until(() => currentUrl() === `/ja.html?${keep}#rooms`, 'Back returns to the library without stepping through filters');
});

test('directory falls back to a hosted game when a linked game has no multiplayer Runtime', async () => {
  const host = developmentAcquisitionHost(['th07', 'th11']); delete host.games.th11.multiplayerRuntime; host.shared.testBuild = true;
  await mountBrowser({initial: '/lobby.html?game=th11mp', host, actualHistory: true});
  await until(() => env.document.querySelector('[data-lobby-icon="th07mp"][aria-pressed="true"]'), 'directory selects an available multiplayer game');
  const session = api.getTestSession();
  assert.equal(session.metadata.getSnapshot().products.includes('th11mp'), false);
  assert.deepEqual(session.directory.getSnapshot().products, ['th07mp']);
  assert.equal(new URLSearchParams(env.window.location.search).get('game'), 'th07mp');
  assert.equal(node('[data-lobby-toggle="th07mp"]').getAttribute('aria-checked'), 'true');
  assert.equal(node('#lobbyOptionsDialog').open, false);
});

// Main lobby.mts has no automatic first-use presentation. A route-owned shared
// component must not let the previous Launcher request appear over that page.
test('actual BrowserLauncher: delayed automatic first-use cannot open or mark seen after entering lobby', async () => {
  const f = await mountBrowser({initial: '/?keep=a%20b', holdFirstUse: true, host: subsetHost(['th06', 'th07']), seedStorage(storage) {
    storage.values.delete('eagler-touhou-first-use-notice-seen-v1');
  }});
  await until(() => f.fetches.some(item => new URL(item.url).pathname.endsWith('/content/FIRST_USE_NOTICE.html')), 'Launcher begins automatic first-use read');
  await click('.book-lobby-link');
  await until(() => currentUrl().startsWith('/lobby.html'), 'MP card enters the original directory surface');
  await React.act(async () => {f.releaseFirstUse();}); await tick(); await tick();
  assert.equal(node('#firstUseNoticeDialog').open, false, 'retired Launcher request cannot open a modal on the directory');
  assert.equal(f.storage.getItem('eagler-touhou-first-use-notice-seen-v1'), null, 'unshown content is not marked seen');
  await click('#mastheadHelpToggle'); await click('#firstUseNoticeOpen');
  await until(() => node('#firstUseNoticeDialog').open, 'manual directory help still opens the already-loaded content');
  assert.equal(f.storage.getItem('eagler-touhou-first-use-notice-seen-v1'), '1');
  assert.equal(f.fetches.filter(item => new URL(item.url).pathname.endsWith('/content/FIRST_USE_NOTICE.html')).length, 1);
});

// Main app9784–9793 applies first-use gating on the Launcher independently of
// a lobby entry. An interrupted first-use load remains unseen.
test('actual BrowserLauncher: unseen first-use resumes automatically on library return after lobby', async () => {
  const f = await mountBrowser({initial: '/?keep=a%20b', holdFirstUse: true, host: subsetHost(['th06', 'th07']), seedStorage(storage) {
    storage.values.delete('eagler-touhou-first-use-notice-seen-v1');
  }});
  await until(() => f.fetches.some(item => new URL(item.url).pathname.endsWith('/content/FIRST_USE_NOTICE.html')), 'Launcher begins first-use read');
  await click('.book-lobby-link');
  await until(() => currentUrl().startsWith('/lobby.html'), 'directory replaces the pending Launcher startup context');
  await React.act(async () => {f.releaseFirstUse();}); await tick(); await tick();
  assert.equal(node('#firstUseNoticeDialog').open, false);
  assert.equal(f.storage.getItem('eagler-touhou-first-use-notice-seen-v1'), null);
  await back();
  await until(() => node('#firstUseNoticeDialog').open, 'returning Launcher automatically presents the still-unseen cached notice');
  assert.equal(currentUrl(), '/?keep=a%20b');
  assert.equal(f.storage.getItem('eagler-touhou-first-use-notice-seen-v1'), '1');
  assert.equal(f.fetches.filter(item => new URL(item.url).pathname.endsWith('/content/FIRST_USE_NOTICE.html')).length, 1);
  await click('#firstUseNoticeClose'); await until(() => !node('#firstUseNoticeDialog').open, 'closing consumes only the notice entry');
  await click('#mastheadHelpToggle'); await click('#firstUseNoticeOpen'); await until(() => node('#firstUseNoticeDialog').open, 'manual reopening still works after automatic presentation');
  assert.equal(f.fetches.filter(item => new URL(item.url).pathname.endsWith('/content/FIRST_USE_NOTICE.html')).length, 1);
});


test('actual BrowserLauncher hydrates shared static cards into one live session without duplicate IDs or initial owners', async () => {
  const f = await mountBrowser({initial: '/?keep=a%20b', hydrate: true}); await tick();
  assert.ok(f.initialNodes.length > 0); assert.ok(f.initialNodes.every(node => !node.isConnected));
  const ids = [...env.document.querySelectorAll('[id]')].map(node => node.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(env.document.querySelectorAll('#gameFrame').length, 1);
  assert.equal(f.order.filter(value => value === 'boot-ready').length, 1);
  assert.equal(f.fetches.filter(item => new URL(item.url).pathname.endsWith('/NOTICE.txt')).length, 0);
  assert.equal(typeof env.window.__eaglerPrepareManagedRuntimeDataV1, 'function');
  const frame = node('#gameFrame');
  await click('.book-lobby-link'); await tick();
  assert.equal(node('#gameFrame'), frame, 'shared route navigation retains the sole live iframe');
  assert.equal(env.document.querySelectorAll('#mastheadMenuToggle').length, 1);
});

for (const outcome of ['dismiss', 'install']) test(`actual BrowserLauncher: joining a room with no game opens installation and handles ${outcome}`, async () => {
  const host = siteManifest(); host.shared.netplayRelay = 'wss://relay.invalid/socket';
  const f = await mountSyncedRoom({initial:'/?game=th06mp&mpRoom=1234', host});
  const session = api.getTestSession();
  await until(() => env.document.querySelector('.game-install-dialog'), 'room opens the standard installer');
  assert.equal(session.getSnapshot().installationJob.game, 'th06');
  assert.equal(env.document.querySelector('#gameDataImportWindow'), null, 'room uses the shared installer exclusively');
  assert.equal(session.room.service.getSnapshot().preparation.stage, 'package');
  if (outcome === 'install') {
    const input = node('.game-install-dialog input[type=file]');
    Object.defineProperty(input, 'files', {configurable:true, value:[importPackageFile()]});
    await React.act(async () => {input.dispatchEvent(new env.window.Event('change', {bubbles:true}));});
    await until(() => !env.document.querySelector('.game-install-dialog'), 'committed import returns to the room');
  } else await click('.game-install-dialog .ui-kit-dialog-close');
  const status = outcome === 'install' ? 'ready' : 'cancelled';
  await until(() => session.room.service.getSnapshot().preparation?.status === status, 'room handles closed installation');
  assert.equal(commands().includes('launch'), false);
  if (outcome === 'dismiss') {
    await click('#mpRoomResourceRetry');
    await until(() => env.document.querySelector('.game-install-dialog'), 'Retry reopens installation');
    await React.act(async () => {session.room.service.leave();});
    await until(() => !session.getSnapshot().installationJob, 'leaving closes the owned installer');
    assert.deepEqual(f.navigations, []);
  }
});

test('actual BrowserLauncher: closing repair leaves the installed package failed until explicit Retry', async () => {
  const game = 'th06', host = subsetHost([game]);
  host.shared.netplayRelay = 'wss://relay.invalid/socket';
  const wrong = importPackageFile(game, 'original', Uint8Array.of(4, 5, 6), 'sha256-' + 'd'.repeat(64));
  const f = await mountSyncedRoom({initial: '/en.html?game=th06mp&mpRoom=1234', host, seedPackages: [wrong]});
  const session = api.getTestSession(), service = session.room.service;
  const dialog = () => env.document.querySelector('.game-install-dialog');
  await until(dialog, 'incompatible installation requires repair', 12000);
  const original = session.getSnapshot().installationJob, attempts = f.fetches.length;
  let reads = 0;
  api.setPackageReadGate(id => {if (id === game) ++reads;});
  await click('.game-install-dialog .ui-kit-dialog-close');
  api.setPackageReadGate(null);
  assert.equal(reads, 0, 'dismissal cannot treat a previous installation as newly imported');
  assert.equal(session.getSnapshot().installationJob, null);
  assert.equal(service.getSnapshot().preparation.status, 'failed');
  assert.equal(f.fetches.length, attempts);
  await click('#mpRoomResourceRetry');
  await until(dialog, 'explicit retry asks to repair', 12000);
  const retry = session.getSnapshot().installationJob;
  assert.notEqual(retry, original);
  await React.act(async () => session.dismissInstallation(original));
  assert.equal(session.getSnapshot().installationJob, retry);
  await selectImport(importPackageFile(game, 'beauty'));
  assert.equal(session.getSnapshot().installationJob, retry, 'another edition cannot finish the requested repair');
  await selectImport(importPackageFile(game));
  await until(() => !dialog() && service.getSnapshot().preparation?.status === 'ready', 'repair prepares the room', 12000);
  assert.equal(commands().includes('launch'), false);
});

test('actual BrowserLauncher: the first room acknowledgement preserves installation and Back dismisses only the installer', async () => {
  const host=siteManifest('import'); host.shared.netplayRelay='wss://relay.invalid/socket';
  const invite=api.encodeRoomInvite({g:'th06mp',r:'1234',f:true,a:'create',p:2,d:1,v:'private'});
  const f=await mountBrowser({initial:`/?j=${invite}`,host,socketBoundary:true,actualHistory:true,mobileDevice:true});
  const session=api.getTestSession();
  await until(()=>env.document.querySelector('.game-install-dialog') && f.router.state.location.state?.launcherLocalLayers,'installation owns a Back entry');
  const dialog=node('.game-install-dialog'), job=session.getSnapshot().installationJob, before=currentUrl();
  const socket=f.sockets[0], clientId=new URL(socket.url).searchParams.get('lobby');
  await React.act(async()=>{socket.open();socket.message({type:'state',room:{code:'1234',phase:'lobby',playerCount:2,difficulty:1,
    seats:[{clientId,name:'Host',ready:false,loadout:0},null],spectators:[]}});});
  await until(()=>currentUrl()!==before,'first room state settles the create invite');
  assert.equal(node('.game-install-dialog'),dialog);
  assert.equal(session.getSnapshot().installationJob,job);
  assert.equal(session.room.service.getSnapshot().preparation.status,'preparing');
  await back();
  await until(()=>session.room.service.getSnapshot().preparation?.status==='cancelled','Back cancels only preparation');
  assert.equal(env.document.querySelector('.game-install-dialog'),null);
  assert.equal(session.room.service.getSnapshot().room.code,'1234');
});

test('actual BrowserLauncher: importing after directory Create closes installation without leaving the room', async () => {
  const host=siteManifest('import');host.shared.netplayRelay='wss://relay.invalid/socket';
  const f=await mountBrowser({initial:'/lobby.html',host,socketBoundary:true,directoryTransport:true,actualHistory:true});
  const session=api.getTestSession();
  let parentMarker;
  const stopHistory=f.router.subscribe(state=>{if(state.location.state?.launcherPageHistory?.page==='room' && !state.location.state?.launcherLocalLayers)
    parentMarker=state.location.state?.eaglerTouhouMpRoom;});
  await until(()=>f.sockets.some(socket=>new URL(socket.url).searchParams.has('directory')),'directory connects');
  const directorySocket=f.sockets.findLast(socket=>new URL(socket.url).searchParams.has('directory'));
  await React.act(async()=>{directorySocket.open();directorySocket.message({type:'directory',version:1,product:'',rooms:[],total:0});});
  await click('#createButton');
  await React.act(async()=>session.directory.updateForm({product:'th06mp',visibility:'private'}));
  await click('#submitRoom');
  await until(()=>f.sockets.some(socket=>new URL(socket.url).searchParams.has('lobby')),'Create connects to the room');
  const socket=f.sockets.findLast(socket=>new URL(socket.url).searchParams.has('lobby'));
  const code=session.room.service.getSnapshot().room.code,clientId=new URL(socket.url).searchParams.get('lobby');
  await until(()=>!!env.document.querySelector('.game-install-dialog') && f.router.state.location.state?.launcherLocalLayers,'installer owns its history before the first room acknowledgement');
  await React.act(async()=>{socket.open();socket.message({type:'state',room:{code,phase:'lobby',playerCount:2,difficulty:1,
    seats:[{clientId,name:'Host',ready:false,loadout:0},null],spectators:[]}});});
  await until(()=>!!env.document.querySelector('.game-install-dialog'),'room asks for installation');
  stopHistory();
  // The real first acknowledgement can replace the parent while the install
  // PUSH is queued with its earlier state. Reproduce that marker-only mismatch.
  const location=f.router.state.location,state={...location.state};
  if(parentMarker)delete state.eaglerTouhouMpRoom;else state.eaglerTouhouMpRoom=code;
  await React.act(async()=>{await f.router.navigate({pathname:location.pathname,search:location.search,hash:location.hash},{replace:true,state});});
  const installationJob=session.getSnapshot().installationJob,progress=[];
  const stopProgress=session.room.service.subscribe(()=>{
    const value=session.room.service.getSnapshot().preparation;
    if(value?.stage==='package'&&value.percent!=null)progress.push(value.percent);
  });
  const input=node('.game-install-dialog input[type=file]');
  Object.defineProperty(input,'files',{configurable:true,value:[importPackageFile()]});
  await React.act(async()=>{input.dispatchEvent(new env.window.Event('change',{bubbles:true}));});
  await until(()=>!env.document.querySelector('.game-install-dialog'),'successful import closes installation');
  stopProgress();assert.ok(progress.some(value=>value>0),'import counts reach the owning room while the installer is open');
  await until(()=>session.room.service.getSnapshot().preparation?.status==='ready' || !session.room.service.getSnapshot().room,'preparation settles');
  assert.equal(session.room.service.getSnapshot().room?.code,code,'successful import preserves membership');
  assert.equal(node('#mpRoomCode').textContent,code);
  const preparation=session.room.service.getSnapshot().preparation;
  session.reportInstallationProgress(installationJob,{stage:'package',message:'stale import',completed:1,total:2});
  assert.equal(session.room.service.getSnapshot().preparation,preparation,'a completed import cannot overwrite the prepared room');
});

for(const outcome of ['retry','retry after required data','skip optional','cancel','leave'])test(`actual BrowserLauncher: room installation keeps visible download progress and handles ${outcome}`,async()=>{
  const host=siteManifest();host.shared.netplayRelay='wss://relay.invalid/socket';
  await mountBrowser({initial:'/en.html?game=th06',host,socketBoundary:true});
  const session=api.getTestSession(),attempts=[];
  session.installation.plan=async()=>({required:[{id:'data',title:'Game data',ready:false,downloadable:true}],music:{id:'music',title:'Music',ready:false,downloadable:false},languages:[],dataReady:false});
  session.installation.download=async(job,run)=>{
    await new Promise((resolve,reject)=>{
      attempts.push({run,resolve,reject});
      run.signal.addEventListener('abort',()=>reject(run.signal.reason),{once:true});
    });
    await session.acquisition.importPackage({game:job.game,file:importPackageFile()});
    run.onRequiredReady();
  };
  await React.act(async()=>{session.room.service.enterRoom('th06mp','1234',true);});
  await until(()=>!!env.document.querySelector('[data-install-action="download"]:not([disabled])'),'room installer is actionable');
  await click('[data-install-action="download"]');
  await until(()=>attempts.length===1 && !node('#transfer').hidden,'room transfer is visible before the first byte');
  assert.ok(!session.getSnapshot().roomReloadPending,'initial installation preferences require no room reload');
  assert.equal(session.room.service.getSnapshot().preparation.status,'preparing');
  const {run}=attempts[0];
  await React.act(async()=>{
    const bytes=1024*1024;
    run.onTotals({totalBytes:bytes,completedBytes:0,completed:0,total:1});
    const task={id:'room-data',kind:'data',phase:'receiving',title:'Game data',label:'test.data',loaded:bytes/2,total:bytes,startedAt:0,updatedAt:1000};
    run.onNetwork({active:[task],count:1,loaded:task.loaded,total:task.total});
  });
  await until(()=>node('#transfer .transfer-bar').getAttribute('aria-valuenow')==='50','transfer shows the data total and received bytes');
  assert.equal(node('#transferCancel').hidden,false);
  assert.equal(node('#transferAmount').textContent,'0.5 MiB / 1.0 MiB');
  if(outcome==='cancel')await click('#transferCancel');
  else if(outcome==='leave')await React.act(async()=>{session.room.service.leave();});
  else{
    if(outcome==='retry after required data'||outcome==='skip optional')await React.act(async()=>{
      await session.acquisition.importPackage({game:'th06',file:importPackageFile()});
      run.onRequiredReady();
    });
    if(outcome==='skip optional'){
      await React.act(async()=>{run.onNetwork({active:[{id:'lang',kind:'language',phase:'receiving',title:'Language',label:'lang_zh-hans.zip',
        loaded:512*1024,total:2*1024*1024,startedAt:0,updatedAt:4000}],count:1,loaded:512*1024,total:2*1024*1024});});
      await until(()=>!!env.document.querySelector('#transfer .transfer-meta button'),'optional download can be skipped after the base commits');
      assert.equal(node('#transferAmount').textContent,'0.5 MiB / 2.0 MiB');
      await click('#transfer .transfer-meta button');
      await until(()=>run.signal.aborted && session.room.service.getSnapshot().preparation?.status==='ready','skip releases download and prepares this room');
      assert.equal(session.room.service.getSnapshot().room.code,'1234');
      assert.equal(attempts.length,1);
      return;
    }
    await React.act(async()=>{attempts[0].reject(new Error('fixture connection failed'));});
    await until(()=>session.room.service.getSnapshot().preparation?.status==='failed','failed download becomes retryable');
    assert.match(session.room.service.getSnapshot().preparation.error,/fixture connection failed/);
    await click('#mpRoomResourceRetry');
    if(outcome==='retry'){
      await until(()=>!!env.document.querySelector('[data-install-action="download"]:not([disabled])'),'retry opens the installer');
      await click('[data-install-action="download"]');
      await until(()=>attempts.length===2,'retry owns a fresh download');
      // The first transfer has a length, but a later file may not.
      const partial = attempts[1].run;
      await React.act(async () => {
        const task = {id:'room-data',kind:'data',phase:'receiving',title:'Game data',label:'test.data',
          loaded:524288,total:1048576,startedAt:0,updatedAt:1000};
        partial.onTotals({completed:0,total:2,completedBytes:0,totalBytes:null});
        partial.onNetwork({active:[task],count:1,loaded:task.loaded,total:task.total});
      });
      await until(() => !node('#transfer').hidden && node('#transferAmount').textContent.includes('0.5 MiB'),
        'room retry shows the bytes received');
      assert.equal(node('#transfer .transfer-bar').getAttribute('aria-valuenow'), null);
      assert.equal(node('#transferAmount').textContent, '0.5 MiB');
      assert.equal(node('#transferEta').textContent, '');
      assert.equal(session.room.service.getSnapshot().preparation.percent, null);
      await React.act(async()=>{attempts[1].resolve();});
    }
    await until(()=>session.room.service.getSnapshot().preparation?.status==='ready','successful retry prepares the same room');
    assert.equal(session.room.service.getSnapshot().room.code,'1234');
    assert.equal(commands().includes('launch'),false);
    return;
  }
  await until(()=>run.signal.aborted && !session.downloads.getSnapshot().active,'room-owned download drains after cancellation');
  if(outcome==='cancel'){
    assert.equal(session.room.service.getSnapshot().preparation.status,'cancelled');
    assert.equal(session.room.service.getSnapshot().room.code,'1234');
  } else assert.equal(session.room.service.getSnapshot().room,null);
});

let pinnedRoomImportSource;
function pinnedRoomImportEligible(status, kind) {
  if (!pinnedRoomImportSource) {
    const source = readUiHistoryText('edee9633e5e3ee79cd2e1aa334f84f6caf755090', 'src/launcher/app.mts');
    const start = source.indexOf('function roomPreparationForImport('), end = source.indexOf('\n}', start);
    assert.ok(start > 0 && end > start);
    pinnedRoomImportSource = transformSync(source.slice(start, end + 2), {loader: 'ts', format: 'cjs'}).code;
  }
  const room = {}, preparation = {room, game: 'th06', status}, sandbox = {roomPreparation: preparation, mpUiState: {room}, state: {game: 'th06'}};
  runInNewContext(pinnedRoomImportSource, sandbox);
  return sandbox.roomPreparationForImport(kind ? {kind} : undefined) === preparation;
}

for (const status of ['ready', 'preparing', 'cancelled', 'failed']) for (const outcome of ['success', 'failure']) {
  test(`actual BrowserLauncher: manual package ${outcome} preserves pinned ${status} room eligibility`, async () => {
    let releaseRead, reads = 0;
    if (status === 'preparing' || status === 'cancelled') {
      const pending = new Promise(resolve => {releaseRead = resolve;});
      api.setPackageReadGate(() => ++reads === 1 ? pending : null);
    } else if (status === 'failed') api.setPackageReadGate(() => {if (++reads === 1) throw Error('Package store unavailable');});
    const host = siteManifest(); host.shared.netplayRelay = 'wss://relay.invalid/socket';
    const f = await mountSyncedRoom({initial: '/en.html?game=th06mp&mpRoom=1234', host, seedPackages: status === 'ready' ? ['th06'] : []});
    const session = api.getTestSession();
    await until(() => session.room.service.getSnapshot().preparation?.status === (status === 'cancelled' ? 'preparing' : status), 'canonical room preparation reaches the test state',15_000);
    if (status === 'cancelled') await click('#mpRoomResourceCancel');
    await React.act(async () => {session.gameData.openManual();});
    const events = [], unsubscribe = session.room.service.subscribe(() => events.push(session.room.service.getSnapshot().preparation?.status));
    const eligible = pinnedRoomImportEligible(status, 'install-only');
    let importing;
    await React.act(async () => {
      importing = session.gameData.importFile(outcome === 'success' ? importPackageFile() : new NativeFile(['invalid fixture ZIP'], 'bad.zip'));
      assert.equal(session.gameData.getSnapshot().busyText, eligible ? 'Importing game package…' : 'Validating and installing game package…');
      assert.equal(session.room.service.getSnapshot().preparation.status, eligible ? 'importing' : status);
      if (eligible) {
        assert.equal(pinnedRoomImportEligible('importing', 'install-only'), true, 'pinned selector admits the same importing preparation on completion');
        const attempt = session.gameData.getSnapshot().attempt;
        session.room.service.retryPreparation();
        assert.deepEqual(session.gameData.getSnapshot().attempt, attempt, 'ineligible Retry during import cannot clear the busy operation');
      }
    });
    await React.act(async () => {await importing;});
    if (outcome === 'success') {
      if (status === 'ready' || eligible) {
        await until(() => session.room.service.getSnapshot().preparation?.status === 'ready', 'successful package recovery preloads the room resources');
        assert.equal(session.getRuntime().getSnapshot().phase, 'prepared');
      }
      else {
        assert.equal(session.room.service.getSnapshot().preparation.status, eligible ? 'cancelled' : status);
        assert.equal(node('#status').textContent, 'Game package imported; the game is ready to start');
      }
      assert.equal(session.gameData.getSnapshot().attempt, null); assert.equal(!env.document.querySelector('.game-install-dialog'), true);
    } else {
      assert.equal(session.gameData.getSnapshot().busy, false); assert.equal(!env.document.querySelector('.game-install-dialog'), false);
      assert.match(api.getTestSession().gameData.getSnapshot().reason, /ZIP/);
      assert.equal(session.room.service.getSnapshot().preparation.status, eligible ? 'cancelled' : status);
    }
    if (!eligible && !(status === 'ready' && outcome === 'success')) {
      assert.ok(events.every(value => value === status), 'ordinary manual import does not publish room importing/cancelled/preparing transitions');
      assert.equal(session.room.service.getSnapshot().preparation.status, status);
    }
    unsubscribe(); assert.equal(commands().includes('launch'), false, 'install-only import and preload never start gameplay');
    if (status !== 'ready' && !(eligible && outcome === 'success')) assert.deepEqual(f.navigations, [], 'failed or unrelated imports never start a native preparation');
    if (eligible && outcome === 'success') assert.equal(f.navigations.length, 1, 'successful room recovery prepares one native instance and still requires an explicit Start');
    await React.act(async () => {session.room.service.leave(); releaseRead?.();});
  });
}

for (const kind of ['launch', undefined]) test(`actual BrowserLauncher: failed-room import rejects ${kind ?? 'absent'} continuation as a room resume handle`, async () => {
  const host = siteManifest(); host.shared.netplayRelay = 'wss://relay.invalid/socket';
  let reads=0; api.setPackageReadGate(() => {if (++reads===1) throw Error('Package store unavailable');});
  await mountSyncedRoom({initial: '/en.html?game=th06mp&mpRoom=1234', host});
  const session = api.getTestSession(); await until(() => session.room.service.getSnapshot().preparation?.status === 'failed', 'canonical room preparation reports a store failure');
  assert.equal(pinnedRoomImportEligible('failed', kind), false);
  await React.act(async () => {if (kind) session.gameData.beginManual({kind}); else {session.gameData.beginDirectDownload(); session.gameData.unlock('slow');}});
  let importing;
  await React.act(async () => {
    importing = session.gameData.importFile(new NativeFile(['invalid fixture ZIP'], 'bad.zip'));
    assert.equal(session.gameData.getSnapshot().busyText, 'Validating and installing game package…');
    assert.equal(session.room.service.getSnapshot().preparation.status, 'failed');
  });
  await React.act(async () => {await importing;});
  assert.equal(session.room.service.getSnapshot().preparation.status, 'failed');
  assert.equal(!env.document.querySelector('.game-install-dialog'), false);
  await React.act(async () => {session.room.service.leave();});
});

function capturePreparationTimers() {
  const originalSet = globalThis.setTimeout, originalClear = globalThis.clearTimeout, timers = [];
  globalThis.setTimeout = (callback, delay, ...args) => {
    if (![10_000, 20_000, 120_000, 122_000].includes(delay)) return originalSet(callback, delay, ...args);
    const id = originalSet(() => {}, 2_147_483_647); id.unref?.();
    timers.push({id, delay, callback: () => callback(...args), active: true}); return id;
  };
  globalThis.clearTimeout = id => {const timer = timers.find(value => value.id === id); if (timer) timer.active = false; originalClear(id);};
  return {live: delay => timers.filter(value => value.delay === delay && value.active),
    fire(timer) {assert.ok(timer?.active, 'only an active original timer can fire'); timer.active = false; originalClear(timer.id); timer.callback();},
    restore() {globalThis.setTimeout = originalSet; globalThis.clearTimeout = originalClear; for (const timer of timers) originalClear(timer.id);},
  };
}
let pinnedDirectTimeoutSource;
async function pinnedDirectTimeoutUnlocks(message, current = true) {
  if (!pinnedDirectTimeoutSource) {
    const source = readUiHistoryText('edee9633e5e3ee79cd2e1aa334f84f6caf755090', 'src/launcher/app.mts');
    const start = source.indexOf('const runtimeReady = waitForRuntimeReady(runtimeSession, t("runtime.gameLoadTimeout")).catch(error => {');
    const end = source.indexOf('\n  });', start); assert.ok(start > 0 && end > start);
    pinnedDirectTimeoutSource = source.slice(start, end + '\n  });'.length);
  }
  const events = [], error = new Error(message), sandbox = {runtimeSession: {}, t: key => key,
    waitForRuntimeReady: () => Promise.reject(error), runtimeSessionCurrent: () => current,
    errorMessage: value => value.message, unlockGameDataImport: value => events.push(value)};
  runInNewContext(`${pinnedDirectTimeoutSource}\nglobalThis.pending = runtimeReady;`, sandbox);
  await assert.rejects(sandbox.pending, value => value === error);
  return events;
}

async function importTh06Recovery(session, host, unlock = false) {
  const payload = Uint8Array.of(7, 8, 9);
  const file = importPackageFile('th06', 'original', payload, host.games.th06.gameData.layout);
  let installed;
  await React.act(async () => {
    assert.equal((await api.readCurrentPackageGeneration('th06')).generation, null);
    if (unlock) session.gameData.unlock('slow');
    await session.gameData.importFile(file);
    const {generation} = await api.readCurrentPackageGeneration('th06');
    const id = generation.descriptor.runtimeRequirement.dataFile;
    assert.equal(generation.descriptor.files[id].target, PRODUCT_GAMES.th06.package.dataTarget);
    const stored = await api.readPackageObject(generation.files[id].objectId);
    assert.deepEqual(new Uint8Array(await stored.blob.arrayBuffer()), payload);
    installed = generation.id;
  });
  return installed;
}

for (const locale of ['zh-CN', 'en']) test(`actual BrowserLauncher: typed direct preload timeout recovers in ${locale} before showing the startup error`, async () => {
  const timers = capturePreparationTimers();
  try {
    const host = directTh06Host();
    const f = await mountBrowser({autoReady:false, host}), session = api.getTestSession();
    await React.act(async () => {session.setLocale(locale);});
    await start({install:false}); await until(() => timers.live(120_000).length === 1 && session.getRuntime().getSnapshot().phase === 'loading', 'real direct Runtime waits the unchanged 120s ready deadline');
    assert.equal(session.getRuntime().getSnapshot().generationId, null);
    await React.act(async () => {f.native.emit('transfer', {kind: 'game', mode: 'runtime', loaded: 100, total: 100});});
    const attempt = session.gameData.getSnapshot().attempt;
    assert.equal(attempt.firstByte, true); assert.equal(attempt.downloadComplete, true); assert.equal(attempt.unlocked, false);
    assert.equal(timers.live(10_000).length, 0); assert.equal(timers.live(20_000).length, 0);
    const events = [], stopImport = session.gameData.subscribe(() => {if (session.gameData.getSnapshot().importOpen) events.push('import');});
    const stopError = session.startupError.subscribe(() => {if (session.startupError.getSnapshot().open) events.push('startup');});
    await React.act(async () => {timers.fire(timers.live(120_000)[0]);}); await tick(); stopImport(); stopError();
    const message = locale === 'zh-CN' ? '游戏加载超时' : 'Game load timed out';
    const expected = await pinnedDirectTimeoutUnlocks(message);
    assert.equal(session.getRuntime().getSnapshot().phase, 'error'); assert.equal(session.getRuntime().getSnapshot().epoch, null);
    assert.equal(session.gameData.getSnapshot().attempt.id, attempt.id);
    assert.equal(expected.length, locale === 'zh-CN' ? 1 : 0, 'pinned oracle records the original wording-dependent recovery');
    assert.equal(session.gameData.getSnapshot().attempt.unlocked, true);
    assert.equal(!env.document.querySelector('.game-install-dialog'), false);
    assert.equal(session.startupError.getSnapshot().open, true); assert.match(node('#startupErrorText').textContent, new RegExp(message));
    assert.equal(node('#playerStatus').textContent, message);
    assert.ok(events.indexOf('import') >= 0 && events.indexOf('import') < events.indexOf('startup'));
    assert.equal(api.getTestSession().gameData.getSnapshot().reason, locale === 'zh-CN'
      ? '游戏运行组件加载已超时。\n你可以继续等待；如果当前下载太慢，也可以点击「打开链接」取得游戏包后导入。手动导入的本地版本不会被服务器自动替换，只有你主动选择更新时才会更新。'
      : 'The game Runtime load timed out.\nYou can keep waiting. If the current download is too slow, use Open link to get and import the package. A manually imported local version is not replaced automatically; it changes only when you explicitly update it.');
    await click('#startupErrorClose'); f.autoReady = true;
    const recovered = await importTh06Recovery(session, host);
    assert.equal(session.getRuntime().getSnapshot().launched, false); assert.equal(session.getRuntime().getSnapshot().epoch, null);
    assert.equal(session.gameData.getSnapshot().attempt, null); assert.equal(playerOpen(), true);
    await back(); await start();
    await until(() => session.getRuntime().getSnapshot().launched, 'explicit Start launches the recovered package');
    assert.equal(session.getRuntime().getSnapshot().generationId, recovered);
  } finally {timers.restore();}
});

test('actual BrowserLauncher: direct timeout refreshes dismissed recovery reason without reopening it', async () => {
  const timers = capturePreparationTimers();
  try {
    const f = await mountBrowser({autoReady:false, host:directTh06Host()}), session = api.getTestSession();
    await React.act(async () => {session.setLocale('zh-CN');}); await start({install:false});
    await until(() => timers.live(120_000).length === 1, 'real direct Runtime ready wait');
    await React.act(async () => {f.native.emit('transfer', {kind: 'game', loaded: 1, total: 100}); timers.fire(timers.live(20_000)[0]);});
    assert.equal(!env.document.querySelector('.game-install-dialog'), false); const originalReason = api.getTestSession().gameData.getSnapshot().reason;
    await click('.game-install-dialog .ui-kit-dialog-close'); assert.equal(!env.document.querySelector('.game-install-dialog'), true);
    await React.act(async () => {timers.fire(timers.live(120_000)[0]);}); await tick();
    assert.equal(session.gameData.getSnapshot().attempt.unlocked, true); assert.equal(session.gameData.getSnapshot().attempt.dialogDismissed, true);
    assert.equal(!env.document.querySelector('.game-install-dialog'), true); assert.notEqual(api.getTestSession().gameData.getSnapshot().reason, originalReason);
    assert.match(api.getTestSession().gameData.getSnapshot().reason, /^游戏运行组件加载已超时。/);
    assert.equal(session.startupError.getSnapshot().open, true);
  } finally {timers.restore();}
});

for (const result of ['installed', 'empty', 'failed', 'changed selection', 'superseded', 'beauty', 'repeated activation']) test(`actual BrowserLauncher: first local package check is independent of other games (${result})`, async () => {
  const beauty = result === 'beauty', installed = beauty || result === 'installed';
  const selectedVersion = beauty ? 'beauty' : 'original', jobs = new Set();
  let releaseSelected, releaseOther, reads = 0, unsubscribe;
  const selected = new Promise(resolve => {releaseSelected = resolve;});
  const other = new Promise(resolve => {releaseOther = resolve;});
  api.setMetadataReadGate((game, version) => {
    // Deferred maintenance can publish a second installed hint independently.
    if (version === undefined && game === 'th06') return selected;
    if (version === 'original' && (game === 'th07' || beauty && game === 'th06')) return other;
    if (game === 'th06' && version === selectedVersion) {
      reads++;
      return selected.then(() => {if (result === 'failed') throw Error('Package store unavailable');});
    }
  });
  try {
    const f = await mountBrowser({initial:'/en.html?game=th06', host:installedHost(['th06', 'th07']),
      strictMode: result === 'repeated activation',
      seedPackages: installed ? [importPackageFile('th06', selectedVersion)] : [],
      seedStorage(storage) {if (beauty) storage.setItem('touhou.th06.gameVersion', 'beauty');}});
    const session = api.getTestSession(), metadata = () => session.metadata.getSnapshot();
    assert.equal(session.settings.getSnapshot().gameVersion, selectedVersion);
    unsubscribe = session.subscribe(() => {
      const job = session.getSnapshot().installationJob;
      if (job) jobs.add(job);
    });
    assert.equal(metadata().phase, 'ready');
    assert.equal(metadata().installedChecked.has('th06'), false);
    assert.equal(metadata().installed.has('th06'), false);
    const initialReads = reads;
    if (result === 'repeated activation') {
      const activate = () => React.act(async () => {
        const button = node('#launch');
        button.focus(); button.click(); button.click();
        // Synthetic DOM needs the default button activation for each key.
        for (const key of ['Enter', ' ']) {
          const send = type => button.dispatchEvent(new env.window.KeyboardEvent(type, {key, bubbles:true, cancelable:true}));
          const down = send('keydown');
          if (down && key === 'Enter') button.click();
          if (send('keyup') && down && key === ' ') button.click();
        }
      });
      await activate(); await activate();
    } else await click('#launch');
    assert.ok(!env.document.querySelector('.game-install-dialog'), 'remote metadata alone cannot confirm a missing package');
    assert.equal(node('#launch').disabled, true);
    assert.equal(reads, initialReads + 1, 'only one targeted check per activation');
    const pendingReads = reads;
    await React.act(async () => {session.setLocale('zh-CN');});
    assert.equal(node('#launchText').textContent, api.translate('zh-CN', 'downloadTasks.acquire'));
    assert.equal(reads, pendingReads, 'rerendering must not restart the pending check');
    if (result === 'superseded') {
      await React.act(async () => {await session.metadata.initialize();});
      await React.act(async () => {releaseSelected();});
      await until(() => !node('#launch').disabled, 'a newer metadata scan leaves the action retryable');
      assert.ok(!env.document.querySelector('.game-install-dialog'));
      await click('#launch');
    }
    if (result === 'changed selection') {
      await React.act(async () => {await f.router.navigate('/?game=th07');});
      await until(() => session.settings.getSnapshot().gameId === 'th07', 'another game is selected');
      await React.act(async () => {releaseSelected();});
      await until(() => metadata().installedChecked.has('th06'), 'the old check completed');
      assert.ok(!env.document.querySelector('.game-install-dialog'));
      assert.equal(node('#launch').disabled, false);
      return;
    }
    await React.act(async () => {releaseSelected();});
    await until(() => !node('#launch').disabled, 'only the selected package check gates the first action');
    assert.equal(metadata().installedChecked.has('th07'), false);
    assert.equal(node('#launchText').textContent, api.translate('zh-CN', installed ? 'action.start' : 'downloadTasks.acquire'));
    assert.equal(playerOpen(), false);
    assert.equal(node('#decisionDialog').open, false);
    if (installed) {
      assert.equal(jobs.size, 0, 'no transient install even before the optional beauty hint');
      assert.equal(metadata().installed.get('th06').descriptor.gameVersion, selectedVersion);
      assert.ok(!env.document.querySelector('.game-install-dialog'));
      if (beauty) {
        await React.act(async () => {session.settings.setGameVersion('original');});
        assert.equal(session.settings.getSnapshot().gameVersion, 'original');
        assert.equal(metadata().installed.get('th06').descriptor.gameVersion, 'beauty', 'the original read is still pending');
        assert.equal(node('#launchText').textContent, api.translate('zh-CN', 'downloadTasks.acquire'), 'the visual pack cannot stand in for the original');
      }
    } else {
      await until(() => !!env.document.querySelector('.game-install-dialog'), 'installation stays available after an empty or failed read');
      assert.equal(jobs.size, 1, 'only one installation request');
    }
  } finally {unsubscribe?.(); await React.act(async () => {releaseSelected(); releaseOther();});}
});

for (const scenario of ['managed timeout', 'native error', 'native timeout prose', 'closed timeout']) test(`actual BrowserLauncher: ${scenario} cannot unlock unrelated direct import recovery`, async () => {
  const timers = capturePreparationTimers();
  try {
    const managed = scenario === 'managed timeout';
    const f = await mountBrowser({autoReady:false, ...(managed
      ? {host:installedHost(['th06']), seedPackages:['th06']} : {host:directTh06Host()})});
    const session = api.getTestSession();
    await React.act(async () => {session.setLocale('zh-CN');}); await start({install:managed});
    await until(() => timers.live(120_000).length === 1, 'actual native-ready deadline');
    assert.equal(session.getRuntime().getSnapshot().generationId !== null, managed);
    if (scenario.startsWith('native ')) await React.act(async () => {f.native.emit('error', {error: scenario === 'native timeout prose' ? '音频初始化超时' : 'fixture engine failed'});});
    else if (scenario === 'closed timeout') {
      let closing;
      await React.act(async () => {timers.fire(timers.live(120_000)[0]); closing = session.requestRuntimeClose(); await closing;});
    } else await React.act(async () => {timers.fire(timers.live(120_000)[0]);});
    await tick();
    assert.equal(!env.document.querySelector('.game-install-dialog'), true);
    assert.notEqual(session.gameData.getSnapshot().attempt?.unlocked, true);
    assert.equal(session.startupError.getSnapshot().open, scenario !== 'closed timeout');
    if (scenario === 'closed timeout') {
      assert.deepEqual(await pinnedDirectTimeoutUnlocks('游戏加载超时', false), []);
      assert.equal(session.gameData.getSnapshot().attempt, null); assert.equal(playerOpen(), false);
    }
  } finally {timers.restore();}
});

let pinnedDirectoryEntrySource;
function pinnedDirectoryEntry({product, code, created}) {
  if (!pinnedDirectoryEntrySource) {
    const source = readUiHistoryText('edee9633e5e3ee79cd2e1aa334f84f6caf755090', 'src/launcher/lobby.mts');
    const start = source.indexOf('function enterRoom('), end = source.indexOf('\n// The launcher link', start);
    assert.ok(start > 0 && end > start);
    pinnedDirectoryEntrySource = transformSync(source.slice(start, end), {loader: 'ts', format: 'cjs'}).code;
  }
  const events = [], sandbox = {connection: 'live', leaving: false, mine: null, URL,
    multiplayerConfigForProduct: api.multiplayerConfigForProduct, encodeRoomInvite: api.encodeRoomInvite, ROOM_INVITE_KEY: 'j',
    launcherUrl: new URL('en.html', env.window.location.href).href,
    identity: {lobbyClientId: value => events.push(['identity', value])},
    sessions: {save: (...args) => events.push(['save', ...args]), clear: value => events.push(['clear', value])},
    render: () => events.push(['render']), disconnect: () => events.push(['disconnect']), location: {assign: url => events.push(['navigate', url])},
  };
  runInNewContext(pinnedDirectoryEntrySource, sandbox);
  sandbox.enterRoom(product, code, created, 2, 2, 'private', true);
  return JSON.parse(JSON.stringify(events));
}
async function liveActualDirectory({strictMode = false} = {}) {
  const host = subsetHost(['th06', 'th07']); host.shared.netplayRelay = 'wss://relay.invalid/socket';
  const f = await mountBrowser({initial: '/lobby.html?game=th06mp', host, socketBoundary: true,
    directoryTransport: true, actualHistory: true, strictMode, seedPackages: ['th06', 'th07']});
  const session = api.getTestSession();
  await React.act(async () => {session.setLocale('en');});
  await until(() => f.sockets.some(socket => new URL(socket.url).searchParams.has('directory')), 'actual directory transport exists');
  const directorySocket = f.sockets.findLast(socket => new URL(socket.url).searchParams.has('directory'));
  await React.act(async () => {directorySocket.open(); directorySocket.message({type: 'directory', version: 1, product: '', rooms: [], total: 0});});
  return {f, session, directorySocket};
}
for (const strictMode of [false, true]) for (const action of ['create', 'join by code', 'join row']) {
  test(`actual BrowserLauncher directory ${action} closes before pinned entry and returns (StrictMode=${strictMode})`, async () => {
    const {f, session, directorySocket} = await liveActualDirectory({strictMode}), frame = node('#gameFrame');
    const navigationObservations = [], unsubscribe = f.router.subscribe(state => {
      if (new URLSearchParams(state.location.search).has('j') && !navigationObservations.some(item => item.location.key === state.location.key)) navigationObservations.push({location: state.location, dialogOpen: env.document.querySelector('#roomDialog')?.open === true});
    });
    if (action === 'join row') {
      await click('#lobbyGameRail .book-lobby-all');
      await click('[data-lobby-icon="th07mp"]');
      await React.act(async () => {directorySocket.message({type: 'directory', version: 1, product: '', total: 1,
        rooms: [{product: 'th07mp', code: '4321', capacity: 2, phase: 'lobby', joinable: true, seats: [{initial: 'R'}, null], difficulty: 2}]});});
      await click('.lobby-join');
    } else {
      await click(action === 'create' ? '#createButton' : '#codeButton'); assert.equal(node('#roomDialog').open, true);
      await React.act(async () => session.directory.updateForm({product: 'th07mp', code: '4321', difficulty: 2, visibility: 'private', disableCheatMovement: true}));
      await click('#submitRoom');
    }
    await until(() => f.sockets.some(socket => new URL(socket.url).searchParams.has('lobby')), 'actual room transport follows accepted entry');
    unsubscribe();
    const roomSocket = f.sockets.find(socket => new URL(socket.url).searchParams.has('lobby'));
    const endpoint = new URL(roomSocket.url), state = session.room.service.getSnapshot(), code = state.room.code;
    const oracle = pinnedDirectoryEntry({product: 'th07mp', code, created: action === 'create'});
    const expectedUrl = new URL(oracle.find(event => event[0] === 'navigate')[1]);
    assert.equal(new Set(navigationObservations.map(item => item.location.pathname + item.location.search)).size, 1, 'entry and original room-history seeding share one canonical invite target');
    assert.equal(navigationObservations[0].location.pathname + navigationObservations[0].location.search, expectedUrl.pathname + expectedUrl.search);
    assert.equal(navigationObservations[0].dialogOpen, false, 'main closes the dialog before navigation');
    assert.equal(endpoint.searchParams.get('room'), `th07mp-${code}`);
    assert.equal(endpoint.searchParams.get('intent'), action === 'create' ? 'create' : 'join');
    assert.equal(session.settings.getSnapshot().context.productId, 'th07mp', 'form/row selection replaces the different directory filter for room settings');
    assert.equal(state.fromDirectory, true); assert.equal(env.document.querySelector('#roomDialog'), null, 'main room document owns no directory form');
    assert.deepEqual(directorySocket.closes, [{code: 1000, reason: 'leave directory'}]);
    if (action === 'create') {
      const expectedRoom = oracle.find(event => event[0] === 'save')[2].room;
      assert.deepEqual(Object.fromEntries(Object.keys(expectedRoom).map(key => [key, state.room[key]])), expectedRoom);
      assert.equal(endpoint.searchParams.get('visibility'), 'private'); assert.equal(endpoint.searchParams.get('disableCheatMovement'), '1');
    } else assert.equal(code, '4321');
    const client = endpoint.searchParams.get('lobby');
    await React.act(async () => {roomSocket.open(); roomSocket.message({type: 'state', roomDirectory: {version: 1, controlModes: true},
      room: {code, playerCount: 2, difficulty: 2, phase: 'lobby', inputDelay: 0, predictionLimit: 8, startSerial: 0,
        seats: [{clientId: action === 'create' ? client : 'other-host', name: 'R', loadout: 0, ready: false}, null], spectators: []}});});
    if (action !== 'create') assert.equal(roomSocket.sent.findLast(message => message.type === 'take-seat')?.seat, 1);
    await click('#mpLeaveRoom'); await until(() => currentUrl().startsWith('/lobby.html'), 'full leave returns to directory');
    const returnedProduct = action === 'join row' ? 'th07mp' : 'th06mp';
    assertLobbyAddress(returnedProduct);
    assert.equal(session.room.service.getSnapshot().room, null);
    assert.equal(session.directory.getSnapshot().selectedProduct, returnedProduct); assert.equal(node('#gameFrame'), frame);
    assert.equal(f.sockets.filter(socket => new URL(socket.url).searchParams.has('lobby')).length, 1);
    assert.equal(node('#roomDialog').open, false);
  });
}
for (const strictMode of [false, true]) for (const dismissal of ['cancel', 'Back', 'newer destination', 'newer lobby', 'newer same product', 'unmount']) {
  test(`actual BrowserLauncher directory ${dismissal} never consumes a stale form intent (StrictMode=${strictMode})`, async t => {
    const {f, session} = await liveActualDirectory({strictMode});
    await click('#codeButton'); await React.act(async () => session.directory.updateForm({code: '4321'}));
    if (dismissal === 'cancel') await click('#closeDialog');
    else if (dismissal === 'Back') await back();
    else if (dismissal.startsWith('newer')) {
      await React.act(async () => {node('#submitRoom').click(); void f.router.navigate(dismissal === 'newer lobby' ? '/lobby.html?game=th07mp&newer=1' : dismissal === 'newer same product' ? '/lobby.html?game=th06mp&newer=1' : '/en.html?game=th06&newer=1');});
      await tick(); assert.equal(new URL(currentUrl(), env.window.location.href).searchParams.get('newer'), '1');
    } else {
      // Keep the submitted navigation pending for every stale-intent/unmount
      // assertion below. Only afterward drain its known jsdom history traversal
      // so it cannot reach the next test's Router on this shared window.
      let onPop;
      const traversal = new Promise(resolve => {onPop = resolve; env.window.addEventListener('popstate', onPop, {once: true});});
      t.onTestFinished(async () => {
        let deadline;
        try {await Promise.race([traversal, new Promise((_, reject) => {deadline = setTimeout(() => reject(new Error('Submitted history traversal did not finish after unmount')), 10000);})]);}
        finally {clearTimeout(deadline); env.window.removeEventListener('popstate', onPop);}
      });
      await React.act(async () => {node('#submitRoom').click(); f.root.unmount();});
      f.root = null; f.router.dispose();
      assert.throws(() => session.setLocale('en'), /Launcher Router is not attached/, 'actual unmount releases the last committed Router port');
      assert.equal(env.document.querySelector('#gameFrame'), null); assert.deepEqual(env.errors, []);
    }
    assert.equal(session.room.service.getSnapshot().room, null);
    assert.equal(f.sockets.filter(socket => new URL(socket.url).searchParams.has('lobby')).length, 0);
    if (dismissal !== 'unmount' && dismissal !== 'newer destination') {
      assert.equal(node('#roomDialog').open, false);
      await click('#codeButton'); await click('#closeDialog');
      assert.equal(f.sockets.filter(socket => new URL(socket.url).searchParams.has('lobby')).length, 0, 'later close cannot replay a retired form');
      if (dismissal === 'newer lobby' || dismissal === 'newer same product') {
        await click('#codeButton'); await React.act(async () => session.directory.updateForm({code: '5678'})); await click('#submitRoom');
        await until(() => f.sockets.some(socket => new URL(socket.url).searchParams.has('lobby')), 'reopened form accepts its own newer submission');
        const roomSocket = f.sockets.find(socket => new URL(socket.url).searchParams.has('lobby'));
        assert.equal(new URL(roomSocket.url).searchParams.get('room'), `${dismissal === 'newer lobby' ? 'th07mp' : 'th06mp'}-5678`);
        assert.equal(session.room.service.getSnapshot().room.code, '5678');
      }
    }
  });
}

// Main app747–774 owns terminal lobby closure. Execute that pinned listener,
// then compare the actual document-lived session, BrowserRouter and feedback.
// Transport/Runtime endpoints remain synthetic; no native browser is exercised.
const terminalPinnedMain = 'edee9633e5e3ee79cd2e1aa334f84f6caf755090';
let pinnedTerminalCloseSource;
function pinnedTerminalClose({code, fromDirectory, launched = false, locale = 'en', storageBlocked = false}) {
  if (!pinnedTerminalCloseSource) {
    const source = readUiHistoryText(terminalPinnedMain, 'src/launcher/app.mts');
    const start = source.indexOf('  socket.addEventListener("close", event => {', source.indexOf('function mpConnectLobby('));
    const end = source.indexOf('\n  socket.addEventListener("error",', start);
    assert.ok(start > 0 && end > start); pinnedTerminalCloseSource = source.slice(start, end);
  }
  const result = {toasts: [], storageWrites: [], destination: null, retained: true, stopped: false};
  const room = {code: '1234'}, socket = {addEventListener(kind, listener) {assert.equal(kind, 'close'); this.listener = listener;}};
  const sandbox = {socket, room, mpLobby: {socket, connected: true}, mpUiState: {room}, state: {launched, product: 'th06mp'},
    roomNetwork: {reset() {}}, mpLobbyStopped: false,
    t: key => {assert.match(key, /^lobby\.(expired|gone|replaced|conflict|removed)$/); return api.translate(locale, key);},
    mpResetRoomState() {sandbox.mpUiState.room = null; result.retained = false;}, mpFromDirectory: () => fromDirectory,
    sessionStorage: {setItem(key, message) {result.storageWrites.push([key, message]); if (storageBlocked) throw new Error('Synthetic blocked session storage');}},
    mpReturnToDirectory() {result.destination = 'directory';},
    launcherOptionsHistoryOperation: () => ({}), applyHistoryOperations() {result.destination = 'options';},
    history: {state: null}, location: {href: 'https://launcher.invalid/'}, render() {}, renderMpRoom() {},
    showToast(message) {result.toasts.push(message);}, mpScheduleLobbyReconnect() {assert.fail('terminal main close cannot schedule reconnect');},
  };
  runInNewContext(pinnedTerminalCloseSource, sandbox); socket.listener({code}); result.stopped = sandbox.mpLobbyStopped;
  return result;
}
async function actualTerminalRoom({fromDirectory, locale = 'en', strictMode = false} = {}) {
  const host = siteManifest(); host.shared.netplayRelay = 'wss://relay.invalid/socket';
  const f = await mountBrowser({initial: `${locale === 'en' ? '/en.html' : '/'}?game=th06mp&mpRoom=1234${fromDirectory ? '&fromLobby=1' : ''}`,
    host, socketBoundary: true, directoryTransport: true, actualHistory: true, strictMode, seedPackages: ['th06'],
    seedStorage(storage) {storage.values.set('eagler-touhou-ui-locale-v1', locale);}});
  const session = api.getTestSession();
  await React.act(async () => {session.setLocale(locale);});
  await until(() => f.sockets.some(value => new URL(value.url).searchParams.has('lobby')), 'actual room transport exists before terminal closure');
  const socket = f.sockets.find(value => new URL(value.url).searchParams.has('lobby'));
  await React.act(async () => {socket.open(); socket.message({type: 'state', roomDirectory: {version: 1, controlModes: true}, room: {
    code: '1234', playerCount: 2, difficulty: 1, phase: 'lobby', inputDelay: 0, predictionLimit: 8, startSerial: 0,
    seats: [{clientId: new URL(socket.url).searchParams.get('lobby'), name: 'A', loadout: 0, ready: false}, null], spectators: [],
  }});});
  await until(() => session.room.service.getSnapshot().preparation?.status === 'ready', 'canonical local resources are ready',15_000);
  return {f, session, socket};
}
function captureTerminalFeedback(session) {
  const initial = session.feedback.getSnapshot(), toasts = [];
  let revision = initial.toastRevision;
  const unsubscribe = session.feedback.subscribe(() => {
    const value = session.feedback.getSnapshot();
    if (value.toastRevision !== revision) {revision = value.toastRevision; toasts.push(value.toast);}
  });
  return {initial, toasts, unsubscribe};
}
for (const locale of ['en', 'zh-CN']) for (const code of [4004, 4007, 4008, 4009, 4010]) for (const fromDirectory of [false, true]) {
  test(`actual BrowserLauncher terminal ${code} ${locale} ${fromDirectory ? 'directory notice' : 'single toast'} matches pinned close`, async () => {
    const {f, session, socket} = await actualTerminalRoom({fromDirectory, locale});
    const expected = pinnedTerminalClose({code, fromDirectory: true, locale}), feedback = captureTerminalFeedback(session);
    const writesBefore = f.sessionStorage.writes.length, removesBefore = f.sessionStorage.removals.length;
    if (code === 4007) await React.act(async () => {
      socket.message({type: 'error', code: 'room-unavailable', error: '房间已关闭，请返回大厅刷新。'});
    });
    await React.act(async () => {socket.close(code);});
    await until(() => session.room.service.getSnapshot().room === null && currentUrl().startsWith('/lobby.html'), 'terminal departure returns to its fixed lobby parent');
    await tick(); feedback.unsubscribe();
    assert.equal(session.room.service.getSnapshot().connected, false); assert.equal(expected.retained, false); assert.equal(expected.stopped, true);
    assert.equal(f.sessionStorage.getItem('eagler-touhou-th06mp-room-v1'), null);
    assert.equal(f.sessionStorage.removals.slice(removesBefore).filter(key => key === 'eagler-touhou-th06mp-room-v1').length, 1);
    assert.deepEqual(feedback.toasts, expected.toasts, 'one feedback owner; directory departure has no transient toast');
    assert.equal(session.feedback.getSnapshot().toastRevision - feedback.initial.toastRevision, expected.toasts.length);
    const message = expected.storageWrites[0][1];
    if (code === 4010) {
      assert.deepEqual(f.sessionStorage.writes.slice(writesBefore).filter(([key]) => key === 'eagler-lobby-message'), []);
      await until(() => node('#decisionDialog').open, 'removed player sees a modal');
      assert.equal(node('#decisionTitle').textContent, message);
      assert.equal(node('#decisionDialog').dataset.tone, 'danger');
      assert.ok(node('#decisionConfirm').className.includes('bg-destructive'));
      assert.equal(node('#notice').hidden, true);
      await click('#decisionConfirm');
    } else {
      assert.deepEqual(f.sessionStorage.writes.slice(writesBefore).filter(([key]) => key === 'eagler-lobby-message'), expected.storageWrites);
      assert.equal(session.directory.getSnapshot().notice, message); assert.equal(node('#notice').textContent, message); assert.equal(node('#notice').hidden, false);
    }
    assert.equal(f.sessionStorage.getItem('eagler-lobby-message'), null, 'directory consumes the committed return message once');
    assert.equal(session.feedback.getSnapshot().toastOpen, feedback.initial.toastOpen);
    const socketCount = f.sockets.filter(value => new URL(value.url).searchParams.has('lobby')).length;
    await React.act(async () => {
      env.window.dispatchEvent(new env.window.Event('online'));
      env.window.dispatchEvent(new env.window.PageTransitionEvent('pageshow', {persisted: true}));
      env.document.dispatchEvent(new env.window.Event('visibilitychange'));
      socket.message({type: 'state', room: {code: '1234'}});
    });
    assert.equal(session.room.service.getSnapshot().room, null);
    assert.equal(f.sockets.filter(value => new URL(value.url).searchParams.has('lobby')).length, socketCount, 'terminal closes cannot be revived by reconnect wakes or stale socket messages');
  });
}
for (const locale of ['en', 'ja', 'zh-CN']) for (const reason of ['room creation limit', 'connection limit']) {
  test(`actual BrowserLauncher terminal quota rejection ${reason} ${locale} explains the limit`, async () => {
    const {session, socket} = await actualTerminalRoom({fromDirectory: true, locale});
    const feedback = captureTerminalFeedback(session);
    const expected = api.translate(locale, reason === 'room creation limit' ? 'lobby.roomLimit' : 'lobby.connectionLimit');
    await React.act(async () => {
      if (reason === 'room creation limit') socket.message({type: 'error', code: 'rate-limited',
        error: '已达到同时保留的房间数量限制，请关闭原房间后重试。'});
      socket.close(4008, reason);
    });
    await until(() => session.room.service.getSnapshot().room === null && currentUrl().startsWith('/lobby.html'), 'quota rejection returns to the directory');
    feedback.unsubscribe();
    assert.equal(session.directory.getSnapshot().notice, expected);
    assert.equal(node('#notice').textContent, expected);
    assert.deepEqual(feedback.toasts, [], 'the departure notice owns quota feedback');
  });
}
for (const fromDirectory of [false, true]) test(`actual BrowserLauncher terminal launched ${fromDirectory ? 'directory' : 'direct'} room retains one pinned toast and membership`, async () => {
  const {f, session, socket} = await actualTerminalRoom({fromDirectory}), code = 4009;
  await click('[data-mp-seat="0"] .mp-seat-edit'); await click('#mpCheckGame');
  await until(() => session.getRuntime().getSnapshot().launched, 'actual multiplayer preflight Runtime has launched');
  const expected = pinnedTerminalClose({code, fromDirectory, launched: true}), feedback = captureTerminalFeedback(session), before = currentUrl();
  const room = session.room.service.getSnapshot().room, saved = f.sessionStorage.getItem('eagler-touhou-th06mp-room-v1'), writesBefore = f.sessionStorage.writes.length;
  await React.act(async () => {socket.close(code);}); feedback.unsubscribe();
  assert.equal(currentUrl(), before); assert.equal(session.getRuntime().getSnapshot().launched, true); assert.equal(playerOpen(), true);
  assert.equal(session.room.service.getSnapshot().room.code, room.code); assert.equal(session.room.service.getSnapshot().connected, false);
  assert.equal(f.sessionStorage.getItem('eagler-touhou-th06mp-room-v1'), saved);
  assert.deepEqual(feedback.toasts, expected.toasts); assert.equal(session.feedback.getSnapshot().toastRevision - feedback.initial.toastRevision, 1);
  assert.deepEqual(f.sessionStorage.writes.slice(writesBefore).filter(([key]) => key === 'eagler-lobby-message'), expected.storageWrites);
  assert.equal(expected.retained, true); assert.equal(expected.destination, null);
  const sockets = f.sockets.length; await React.act(async () => {session.room.service.reconnect(); session.room.service.pageShow(true);});
  assert.equal(f.sockets.length, sockets, 'retained terminal room still has reconnect stopped');
  await React.act(async () => {f.native.emit('exit', {status: 'error'});});
  await until(() => !session.getSnapshot().playerOpen && !session.getRuntime().getSnapshot().launched, 'authenticated Runtime Exit finishes the synthetic preflight');
  assert.equal(node('#player').classList.contains('room-workspace'), true);
});
test('removed player receives a warning modal while a game is running', async () => {
  const {session, socket} = await actualTerminalRoom({fromDirectory:true});
  await click('[data-mp-seat="0"] .mp-seat-edit'); await click('#mpCheckGame');
  await until(() => session.getRuntime().getSnapshot().launched, 'multiplayer Runtime has launched');
  await React.act(async () => {socket.close(4010);});
  await until(() => node('#decisionDialog').open, 'removed player sees a modal');
  assert.equal(node('#decisionTitle').textContent, api.translate('en','lobby.removed'));
  assert.equal(node('#decisionDialog').dataset.tone, 'danger');
  assert.ok(node('#decisionConfirm').className.includes('bg-destructive'));
  await click('#decisionConfirm');
});
for (const strictMode of [false, true]) test(`actual BrowserLauncher terminal warm directory return preserves notice (StrictMode=${strictMode})`, async () => {
  const {f, session, directorySocket} = await liveActualDirectory({strictMode});
  assert.equal(session.directory.getSnapshot().initialized, true);
  await click('#createButton'); await click('#submitRoom');
  await until(() => f.sockets.some(value => new URL(value.url).searchParams.has('lobby')), 'actual directory Create enters its room');
  const socket = f.sockets.find(value => new URL(value.url).searchParams.has('lobby')), roomCode = session.room.service.getSnapshot().room.code;
  await React.act(async () => {socket.open(); socket.message({type: 'state', room: {
    code: roomCode, playerCount: 2, difficulty: 1, phase: 'lobby', inputDelay: 0, predictionLimit: 8, startSerial: 0,
    seats: [{clientId: new URL(socket.url).searchParams.get('lobby'), name: 'A', loadout: 0, ready: false}, null], spectators: [],
  }});});
  const feedback = captureTerminalFeedback(session), expected = pinnedTerminalClose({code: 4004, fromDirectory: true}), writesBefore = f.sessionStorage.writes.length;
  await React.act(async () => {socket.close(4004);});
  await until(() => currentUrl().startsWith('/lobby.html') && !node('#notice').hidden, 'retained directory consumes the terminal return notice');
  feedback.unsubscribe();
  assert.deepEqual(feedback.toasts, expected.toasts); assert.equal(session.room.service.getSnapshot().room, null);
  assert.deepEqual(f.sessionStorage.writes.slice(writesBefore).filter(([key]) => key === 'eagler-lobby-message'), expected.storageWrites);
  assert.equal(node('#notice').textContent, expected.storageWrites[0][1]); assert.equal(session.directory.getSnapshot().notice, expected.storageWrites[0][1]);
  assert.equal(f.sessionStorage.getItem('eagler-lobby-message'), null);
  assert.deepEqual(directorySocket.closes, [{code: 1000, reason: 'leave directory'}]);
  assert.equal(f.sockets.filter(value => new URL(value.url).searchParams.has('lobby')).length, 1);
});
test('actual BrowserLauncher terminal blocked return-message storage preserves pinned departure and no toast', async () => {
  const {f, session, socket} = await actualTerminalRoom({fromDirectory: true});
  const expected = pinnedTerminalClose({code: 4004, fromDirectory: true, storageBlocked: true}), feedback = captureTerminalFeedback(session), writesBefore = f.sessionStorage.writes.length;
  f.sessionStorage.blocked = true;
  await React.act(async () => {socket.close(4004);});
  await until(() => currentUrl().startsWith('/lobby.html') && session.room.service.getSnapshot().room === null, 'storage denial cannot prevent terminal departure');
  feedback.unsubscribe();
  assert.deepEqual(feedback.toasts, expected.toasts);
  assert.deepEqual(f.sessionStorage.writes.slice(writesBefore).filter(([key]) => key === 'eagler-lobby-message'), expected.storageWrites);
  assert.equal(session.directory.getSnapshot().notice, ''); assert.equal(node('#notice').hidden, true);
  f.sessionStorage.blocked = false;
});

function assertLobbyAddress(product, locale = 'en') {
  const url = new URL(currentUrl(), env.window.location.href);
  assert.equal(url.pathname, '/lobby.html'); assert.equal(url.hash, '');
  assert.deepEqual([...url.searchParams].sort(), [['game', product], ['lang', locale]].sort(), 'room return preserves the UI language in its fixed lobby parent');
}

test('actual BrowserLauncher: authenticated native Return to Menu closes the Player and leaves its multiplayer room', async () => {
  const {f, session} = await actualTerminalRoom({fromDirectory: false});
  await click('[data-mp-seat="0"] .mp-seat-edit'); await click('#mpCheckGame');
  await until(() => session.getRuntime().getSnapshot().launched, 'native multiplayer preflight launched');
  await React.act(async () => f.native.emit('exit', {status: 'success', returnToMenu: true}));
  await until(() => !playerOpen() && session.room.service.getSnapshot().room === null, 'explicit native menu return retires game and membership');
  assertLobbyAddress('th06mp');
});

test('actual BrowserLauncher: leaving a directly loaded TH07 room selects TH07 after the directory manifest arrives', async () => {
  const host = installedHost(['th06', 'th07']); host.shared.netplayRelay = 'wss://relay.invalid/socket';
  const f = await mountBrowser({initial: `/?j=${api.encodeRoomInvite({g: 'th07mp', r: '1234'})}&lang=en`, host,
    socketBoundary: true, directoryTransport: true, actualHistory: true, seedPackages: ['th07']});
  const session = api.getTestSession();
  await until(() => f.sockets.some(value => new URL(value.url).searchParams.has('lobby')), 'direct TH07 room transport');
  const socket = f.sockets.find(value => new URL(value.url).searchParams.has('lobby'));
  await React.act(async () => {socket.open(); socket.message({type: 'state', roomDirectory: {version: 1, controlModes: true}, room: {
    code: '1234', playerCount: 2, difficulty: 1, phase: 'lobby', inputDelay: 0, predictionLimit: 8, startSerial: 0,
    seats: [{clientId: new URL(socket.url).searchParams.get('lobby'), name: 'A', loadout: 0, ready: false}, null], spectators: [],
  }});});
  assert.equal(session.directory.getSnapshot().initialized, false, 'room entry has no initialized directory');
  await click('#mpLeaveRoom');
  await until(() => session.directory.getSnapshot().initialized, 'returned directory loads its own manifest');
  assertLobbyAddress('th07mp');
  assert.equal(session.directory.getSnapshot().selectedProduct, 'th07mp');
  assert.ok(node('[data-lobby-icon="th07mp"][aria-pressed="true"]'), 'visible card matches the return URL');
});

for (const origin of ['directory create', 'directory join', 'direct']) test(`actual BrowserLauncher: ${origin} native Exit keeps its room, then Leave returns to lobby`, async () => {
  let f, session, socket, code;
  const fromDirectory = origin !== 'direct';
  if (fromDirectory) {
    ({f, session} = await liveActualDirectory());
    await click(origin === 'directory create' ? '#createButton' : '#codeButton');
    if (origin === 'directory join') await React.act(async () => session.directory.updateForm({code: '5678'}));
    await click('#submitRoom');
    await until(() => f.sockets.some(value => new URL(value.url).searchParams.has('lobby')), 'directory action enters one room');
    socket = f.sockets.find(value => new URL(value.url).searchParams.has('lobby')); code = session.room.service.getSnapshot().room.code;
    await React.act(async () => {socket.open(); socket.message({type: 'state', roomDirectory: {version: 1, controlModes: true}, room: {
      code, playerCount: 2, difficulty: 1, phase: 'lobby', inputDelay: 0, predictionLimit: 8, startSerial: 0,
      seats: [{clientId: new URL(socket.url).searchParams.get('lobby'), name: 'A', loadout: 0, ready: false}, null], spectators: [],
    }});});
    await until(() => session.room.service.getSnapshot().preparation?.status === 'ready', 'room resources prepared',15_000);
  } else {({f, session, socket} = await actualTerminalRoom({fromDirectory: false})); code = '1234';}
  const frame = node('#gameFrame'), savedRoom = session.room.service.getSnapshot().room;
  await click('[data-mp-seat="0"] .mp-seat-edit'); await click('#mpCheckGame');
  await until(() => session.getRuntime().getSnapshot().launched, 'actual multiplayer preflight Runtime launched');
  const socketCount = f.sockets.length, sentCount = socket.sent.length;
  await React.act(async () => f.native.emit('exit', {status: 'success'}));
  await until(() => !session.getSnapshot().playerOpen && !session.getRuntime().getSnapshot().launched, 'authenticated Runtime Exit returns to the room workspace');
  assert.equal(node('#player').classList.contains('room-workspace'), true);
  const invite = api.resolveRoomInvite(new URL(currentUrl(), env.window.location.href));
  assert.equal(invite.g, 'th06mp'); assert.equal(invite.r, code);
  assert.equal(invite.f === true, fromDirectory, 'authorized correction: same-room native return retains directory origin');
  assert.equal(invite.a, undefined, 'native return never repeats create/join');
  for (const key of ['p', 'd', 'v']) assert.equal(invite[key], undefined);
  assert.equal(invite.c, false); assert.equal(session.room.service.getSnapshot().room.code, savedRoom.code);
  assert.equal(session.room.service.getSnapshot().fromDirectory, fromDirectory);
  assert.equal(f.sockets.length, socketCount); assert.equal(node('#gameFrame'), frame);
  assert.ok(socket.sent.slice(sentCount).every(message => ['resources-changed', 'set-ready', 'resource-progress'].includes(message.type)),
    'returning to the retained room only cancels readiness and restarts preload, without rejoining');
  await until(() => session.room.service.getSnapshot().preparation?.status === 'ready', 'next-run resources are preloaded again',15_000);
  assert.equal(session.getRuntime().getSnapshot().launched, false);
  await click('#mpLeaveRoom');
  await until(() => session.room.service.getSnapshot().room === null, 'subsequent Leave clears membership');
  assertLobbyAddress('th06mp');
  assert.equal(f.sockets.filter(value => new URL(value.url).searchParams.has('lobby')).length, 1);
});

for (const testBuild of [false, true]) test(`BrowserSession preserves entry test-build flag for acquisition (${testBuild})`, async () => {
  await mountBrowser({initial:`/?game=th06${testBuild ? '&test' : ''}`});
  assert.equal(api.getAcquisitionOptions().testBuild, testBuild);
  assert.equal(new URL(api.getAcquisitionOptions().baseUrl).search, '');
});

test('actual BrowserLauncher: direct fallback import retires its loading epoch and ignores late ready', async () => {
  const host = directTh06Host();
  const f = await mountBrowser({autoReady:false, host}), session = api.getTestSession();
  await start({install:false});
  await until(() => session.getRuntime().getSnapshot().phase === 'loading', 'direct load starts');
  assert.equal(session.getRuntime().getSnapshot().generationId, null);
  await importTh06Recovery(session, host, true);
  assert.equal(session.getRuntime().getSnapshot().epoch, null);
  assert.equal(session.getRuntime().getSnapshot().launched, false);
  assert.equal(session.gameData.getSnapshot().attempt, null);
  await React.act(async () => {f.native.emit('ready');}); await tick();
  assert.equal(commands().includes('launch'), false); assert.equal(commands().includes('configure'), false);
  assert.equal(f.native.location.href, 'about:blank');
});


test('runtime reports do not rebuild unchanged launcher settings', async () => {
  const initial = api.getSettingsRenderCount();
  const f = await mountBrowser({seedPackages: ['th06']});
  await start();
  const runtime = api.getTestSession().getRuntime();
  await until(() => runtime.getSnapshot().launched, 'the selected game starts before telemetry');
  const before = api.getSettingsRenderCount();
  assert.ok(before > initial, 'the observer saw the settings render for this game');
  const form = node('#displayOptions');
  for (const renderer of ['WebGL', 'WebGL2']) {
    await React.act(async () => f.native.emit('runtime-info', {renderer}));
    assert.equal(runtime.getSnapshot().runtimeInfo.renderer, renderer);
  }
  assert.equal(node('#displayOptions'), form, 'the same settings stay mounted');
  assert.equal(api.getSettingsRenderCount(), before, 'game telemetry does not rebuild unrelated forms');
});

test('touch coordinate changes do not rebuild unchanged launcher settings', async () => {
  await mountBrowser();
  await click('#touchLayoutEdit');
  const model = api.getTestSession().touchLayout;
  await until(() => model.getSnapshot().isEditing, 'the editor owns its measured draft');
  await React.act(() => model.updateControl('bomb', {x:.3}));
  const before = api.getSettingsRenderCount();
  for (const x of [.4, .5, .6]) await React.act(() => model.updateControl('bomb', {x}));
  const state = model.getSnapshot();
  assert.equal(state.draft.profiles[state.orientation].controls.bomb.x, .6);
  assert.equal(api.getSettingsRenderCount(), before, 'control movement updates the editor without rebuilding its background forms');
});

test('lobby masthead Replay opens the selected multiplayer workspace without creating membership', async () => {
  const {session, f, directorySocket} = await liveActualDirectory(), directoryBefore = session.directory.getSnapshot();
  await click('#mastheadMenuToggle');
  const replayItem = node('#watchReplayButton');
  assert.equal(replayItem.getAttribute('role'),'menuitem');
  assert.notEqual(replayItem.getAttribute('aria-disabled'),'true');
  await click('#watchReplayButton');
  await until(() => !!env.document.querySelector('.replay-file-browser'), 'independent Replay workspace opens');
  assert.equal(session.getReplays().getSnapshot().productId, 'th06mp');
  assert.equal(session.directory.getSnapshot().rooms, directoryBefore.rooms, 'opening Replay preserves the room list');
  assert.equal(session.directory.getSnapshot().leaving, true, 'hidden directory stops its live subscription');
  assert.equal(directorySocket.readyState, 3);
  assert.equal(session.room.service.getSnapshot().room, null);
  assert.equal(f.sockets.some(socket => new URL(socket.url).searchParams.has('lobby')), false);
  await until(() => session.getRuntime().getSnapshot().launched, 'standalone viewer prepares its Replay engine');
  assert.equal(f.outbound.findLast(message => message.command === 'configure').options.replayViewer, true);
  assert.equal(f.outbound.findLast(message => message.command === 'configure').options.netplayMode, undefined);
  await click('.replay-workspace-header .replay-back');
  await until(() => !session.directory.getSnapshot().leaving, 'returning to the lobby resumes its directory');
});

test('offline lobby masthead Replay opens the selected multiplayer workspace and preserves the lobby', async () => {
  const {session, f, directorySocket} = await liveActualDirectory();
  await React.act(async () => {
    env.window.dispatchEvent(new env.window.Event('offline'));
    directorySocket.dispatchEvent(new env.window.Event('error'));
  });
  await until(() => session.directory.getSnapshot().connection === 'offline', 'directory follows the offline event');
  const directoryBefore = session.directory.getSnapshot();
  await click('#mastheadMenuToggle');
  assert.equal(node('#watchReplayButton').getAttribute('role'),'menuitem');
  await click('#watchReplayButton');
  await until(() => !!env.document.querySelector('.replay-file-browser'), 'Replay workspace opens while the directory is offline');
  assert.equal(session.getReplays().getSnapshot().productId, 'th06mp');
  assert.equal(session.directory.getSnapshot().rooms, directoryBefore.rooms, 'opening Replay preserves the offline room list');
  assert.equal(session.directory.getSnapshot().leaving, true);
  assert.equal(session.directory.getSnapshot().selectedProduct, 'th06mp');
  assert.equal(session.room.service.getSnapshot().room, null);
  assert.equal(f.sockets.some(socket => new URL(socket.url).searchParams.has('lobby')), false);
});

test('th09 profile replay sidebar loads sets on demand and switches within the same player', async () => {
  const first = '72aeaea1-dd24-43cb-ad47-68ced29d8881';
  const second = '72aeaea1-dd24-43cb-ad47-68ced29d8882';
  const endpoint = 'v1/profiles/alice/th09-replays';
  const name = '2026-11-17 13-26-34 UTC+08 - Alice (Youmu) vs Bob (Reisen)';
  const cursor = '1794884400000:' + first;
  const group = (duelId, wins, losses) => ({duelId, playedAt:1794884400000, wins, losses, replayCount:1,
    opponent:{username:'bob',displayName:'Bob'}});
  const calls = [];
  api.setAccountRequest(async (path, options) => {
    calls.push(path);
    if (path === endpoint) return options.query
      ? {duels:[group(second,0,1)],nextCursor:null} : {duels:[group(first,1,0)],nextCursor:cursor};
    if (path === `v1/th09/duels/${second}/replays`)
      return {files:[{roundId:'1:50',name,frames:60,characters:[3,4]}]};
    if (path.endsWith('/replays/1-50') || path.endsWith('/replays/1-100'))
      return new Blob([new Uint8Array([1,2,3])], {type:'application/x-th09-rpyx'});
    throw Error('Unexpected replay API request ' + path);
  });
  try {
    const f = await mountBrowser({host:subsetHost(['th09']), seedPackages:['th09']});
    const session = api.getTestSession(), frame = node('#gameFrame');
    let initialPlayback;
    await React.act(async () => {
      initialPlayback = session.accessMatchReplay({username:'alice',duelId:first,roundId:'1:100'}, 'play');
      void initialPlayback.catch(session.reportError);
    });
    await until(() => !!env.document.querySelector('.replay-archive-set summary'), 'archive opens for the profile being watched');
    await initialPlayback;
    assert.deepEqual(calls, [`v1/th09/duels/${first}/replays/1-100`, endpoint]);
    assert.match(node('.replay-file-browser h2').textContent, /@alice/);
    const epoch = session.getRuntime().getSnapshot().epoch;
    await click('.replay-workspace-files > button');
    await until(() => env.document.querySelectorAll('.replay-archive-set').length === 2, 'older sets are paginated');
    assert.equal(calls.length, 3);
    const set = env.document.querySelectorAll('.replay-archive-set')[1];
    await React.act(async () => {set.open = true;set.dispatchEvent(new env.window.Event('toggle'));});
    await until(() => !!set.querySelector('li button'), 'only the expanded set loads its files');
    assert.equal(calls.at(-1), `v1/th09/duels/${second}/replays`);
    await React.act(async () => {set.querySelector('li button').click();});
    await until(() => session.getSnapshot().competitionReplay?.duelId === second, 'choosing the second set starts playback');
    assert.equal(node('#gameFrame'), frame);
    assert.equal(session.getRuntime().getSnapshot().epoch, epoch);
    assert.equal(f.outbound.findLast(message => message.command === 'playback').path, `th09-${second}-1-50.rpyx`);
    assert.ok(set.querySelector('button[aria-current="true"]'));
    await React.act(async () => {set.querySelector('li button:last-child').click();});
    await until(() => f.downloads.at(-1)?.name === name + '.rpyx', 'download uses the readable filename and the actual extension');
  } finally {api.setAccountRequest(undefined);}
});

test('Replay root Back uses real BrowserHistory and folder, move, then manager layers unwind one at a time', async () => {
  const opener = React.createElement('button', {id: 'testReplayOpen', type: 'button', hidden: true,
    onClick: () => {const session = api.getTestSession(); void session.openReplayViewer('th09mp').catch(session.reportError);}}, 'open Replay');
  const f = await mountBrowser({initial: '/?keep=a%20b', actualHistory: true, host: subsetHost(['th06','th09']), seedPackages: ['th06','th09'], extra: opener});
  const session = api.getTestSession();
  const database = await new Promise((resolve, reject) => {
    const request = env.window.indexedDB.open('/savesth09mp', 21);
    request.onupgradeneeded = () => request.result.createObjectStore('FILE_DATA');
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  });
  await new Promise((resolve, reject) => {
    const transaction = database.transaction('FILE_DATA', 'readwrite');
    transaction.objectStore('FILE_DATA').put({mode: 0o100666, timestamp: new Date(2000), contents: new Uint8Array([3, 4, 5])}, '/savesth09mp/replay/group/th9_01.rpy');
    transaction.oncomplete = resolve; transaction.onabort = () => reject(transaction.error);
  });
  database.close();
  const openReplay = async () => {
    await click('#testReplayOpen');
    await until(() => !!env.document.querySelector('[data-replay-folder="replay/group"]'), 'Replay folder appears in the manager');
    await until(() => session.getRuntime().getSnapshot().launched, 'standalone Replay Runtime is ready');
  };
  await openReplay();
  const frame = node('#gameFrame'), replayFiles = node('.replay-workspace-files');
  const parentKey = f.router.state.location.state.launcherInformationDialogs.parentKey;
  assert.equal(typeof parentKey, 'string', 'home Replay owns a real Router parent even from the first browser entry');

  await click('[data-replay-folder="replay/group"]');
  await until(() => node('.replay-breadcrumb').textContent.includes('group'), 'folder layer opens');
  await browserBack();
  await until(() => !node('.replay-breadcrumb').textContent.includes('group'), 'Back restores the Replay root');
  assert.equal(node('.replay-workspace-files'), replayFiles);
  await click('[data-replay-folder="replay/group"]');
  await until(() => node('.replay-breadcrumb').textContent.includes('group'), 'the same folder can be opened immediately after Back');
  const manageLabel = api.translate(session.getSnapshot().locale, 'replay.ui.manage', {name: 'th9_01.rpy'});
  await click(`[aria-label=${JSON.stringify(manageLabel)}]`);
  const moveLabel = api.translate(session.getSnapshot().locale, 'replay.ui.move');
  const moveItem = [...env.document.querySelectorAll('.replay-file-menu [role="menuitem"]')].find(item => item.textContent.trim() === moveLabel);
  assert.ok(moveItem, 'file action menu exposes Move');
  await React.act(async () => {moveItem.click();}); await tick();
  await until(() => !!env.document.querySelector('.replay-workspace-move'), 'move layer opens above the folder');

  await browserBack();
  await until(() => !env.document.querySelector('.replay-workspace-move') && node('.replay-breadcrumb').textContent.includes('group'), 'first BrowserHistory Back closes only Move');
  assert.equal(playerOpen(), true); assert.equal(node('#gameFrame'), frame);
  await browserBack();
  await until(() => !node('.replay-breadcrumb').textContent.includes('group') && !!env.document.querySelector('.replay-file-browser'), 'second BrowserHistory Back closes only the folder');
  assert.equal(playerOpen(), true); assert.equal(node('#gameFrame'), frame);
  assert.equal(node('.replay-workspace-files'), replayFiles, 'returning to a parent folder preserves the scroll container');

  await browserBack();
  await until(() => f.router.state.location.key === parentKey && !env.document.querySelector('.replay-file-browser') && !session.getSnapshot().replayViewer,
    'manager Back closes its owned Replay Runtime and returns to the home Router parent');
  assert.equal(currentUrl(), '/?keep=a%20b'); assert.equal(playerOpen(), false); assert.equal(node('#gameFrame'), frame);
  assert.equal('launcherLocalLayers' in (f.router.state.location.state ?? {}), false, 'no folder or move state leaks into the parent');

  await openReplay();
  assert.ok(env.document.querySelector('.replay-file-browser') && session.getRuntime().getSnapshot().launched,
    'manager can be entered again after BrowserHistory cleanup');
  const secondParent = f.router.state.location.state.launcherInformationDialogs.parentKey;
  assert.equal(typeof secondParent, 'string');
  const previousEpoch = session.getRuntime().getSnapshot().epoch, manager = node('.replay-file-browser');
  await click('[data-replay-folder="replay/group"]');
  await until(() => node('.replay-breadcrumb').textContent.includes('group'), 'folder opens before switching games');
  await click('#replayProductSelect');
  await until(() => !!env.document.querySelector('[data-product-choice="th06mp"]'), 'Replay uses the shared product menu');
  await click('[data-product-choice="th06mp"]');
  await until(() => session.getReplays().getSnapshot().productId === 'th06mp' &&
    !node('.replay-breadcrumb').textContent.includes('group') && session.getRuntime().getSnapshot().launched, 'Replay opens the new title at its root');
  assert.notEqual(session.getRuntime().getSnapshot().epoch, previousEpoch);
  assert.equal(session.getRuntime().getSnapshot().game, 'th06');
  assert.equal(node('#gameFrame'), frame);
  assert.equal(node('.replay-file-browser'), manager, 'changing titles keeps the workspace mounted');
  assert.equal('launcherLocalLayers' in f.router.state.location.state, false);
  await browserBack();
  await until(() => f.router.state.location.key === secondParent && !env.document.querySelector('.replay-file-browser'),
    'second Replay Back returns to its parent without stale child layers');
  assert.equal(playerOpen(), false);
  // jsdom dispatches browser Back's asynchronous POP outside React's test act
  // scope; those development-only warnings are not page errors in Chromium.
  const nonActErrors = env.errors.filter(message => !message.includes('not wrapped in act'));
  assert.deepEqual(nonActErrors, [], 'BrowserHistory Back produces no DOM or application errors');
  env.errors.length = 0;
});

test('replace-root Replay Back preserves an ordinary running Runtime and can be repeated', async () => {
  const opener = React.createElement('button', {id: 'testReplayOpen', type: 'button', hidden: true,
    onClick: () => {const session = api.getTestSession(); void session.openReplayViewer('th06').catch(session.reportError);}}, 'open Replay');
  const f = await mountBrowser({initial: '/?game=th06&keep=a%20b', actualHistory: true, host: subsetHost(['th06']), seedPackages: ['th06'], extra: opener});
  const session = api.getTestSession(), frame = node('#gameFrame');
  await start(); await until(() => session.getRuntime().getSnapshot().launched, 'ordinary Runtime starts');
  const retired = f.navigations.filter(url => url === 'about:blank').length;
  await click('#testReplayOpen');
  await until(() => !!env.document.querySelector('.replay-file-browser'), 'Replay manager opens over the running game');
  const carrierKey = f.router.state.location.key;
  assert.equal(f.router.state.location.state.launcherInformationDialogs.parentKey, undefined, 'running-game Replay replaces its carrier');
  await browserBack();
  await until(() => f.router.state.location.key !== carrierKey && !env.document.querySelector('.replay-file-browser'),
    'replace-root BrowserHistory Back clears Replay in its carrier');
  assert.equal(playerOpen(), true); assert.equal(session.getRuntime().getSnapshot().launched, true);
  assert.equal(f.navigations.filter(url => url === 'about:blank').length, retired, 'closing the manager does not retire the underlying Runtime');
  assert.equal(node('#gameFrame'), frame);

  await click('#testReplayOpen');
  await until(() => !!env.document.querySelector('.replay-file-browser'), 'manager reopens over the same Runtime');
  const nextCarrierKey = f.router.state.location.key;
  await browserBack();
  await until(() => f.router.state.location.key !== nextCarrierKey && !env.document.querySelector('.replay-file-browser'),
    'manager cleanup remains repeatable');
  assert.equal(session.getRuntime().getSnapshot().launched, true); assert.equal(node('#gameFrame'), frame);
  assert.equal(env.errors.length, 0);
});

function replayOptionsOpener(product = 'th06') {
  return React.createElement('button', {id: 'testReplayOpen', type: 'button', hidden: true,
    onClick: () => {const session = api.getTestSession(); void session.openReplayViewer(product).catch(session.reportError);}}, 'open Replay');
}

async function openReplayFromOptions({autoReady}) {
  const f = await mountBrowser({initial: '/?keep=a%20b', actualHistory: true, autoReady,
    host: subsetHost(['th06']), seedPackages: ['th06'], extra: replayOptionsOpener()});
  const session = api.getTestSession();
  await click('.book-game-link[data-game="th06"]');
  await until(() => f.router.state.location.state.launcherSurfaceEntry?.surface === 'options', 'options owns its BrowserHistory parent');
  const parentKey = f.router.state.location.state.launcherSurfaceEntry.parentKey;
  assert.equal(typeof parentKey, 'string');
  await click('#testReplayOpen');
  await until(() => !!env.document.querySelector('.replay-file-browser'), 'Replay manager opens from Options');
  if (autoReady) await until(() => session.getRuntime().getSnapshot().launched, 'Replay viewer preload completes');
  else await until(() => session.getRuntime().getSnapshot().phase === 'loading', 'Replay viewer preload enters native loading');
  return {f, session, parentKey};
}

function assertReplayPreloadRetired(session, f) {
  const routeState = f.router.state.location.state ?? {};
  const runtime = session.getRuntime().getSnapshot();
  assert.equal(session.getSnapshot().playerOpen, false);
  assert.equal(session.getSnapshot().replayViewer, false);
  assert.equal(runtime.epoch, null);
  assert.equal(runtime.game, null);
  for (const key of ['launcherGameEntry', 'launcherInformationDialogs', 'launcherClosedPlayerSelection'])
    assert.equal(key in routeState, false, `${key} is cleared from the Replay carrier`);
}

test('Replay Options close during native preload cancels once and the next Back leaves Options', async () => {
  const {f, session, parentKey} = await openReplayFromOptions({autoReady: false});
  assert.equal(session.getSnapshot().playerOpen, true);
  assert.equal(session.getSnapshot().replayViewer, true);
  assert.equal(session.getRuntime().getSnapshot().ready, false);
  assert.equal(node('#player .game-viewport .loading-activity').dataset.loadingContext, 'solo');

  await click('.replay-workspace-header .replay-back');
  await until(() => !env.document.querySelector('.replay-file-browser') && !session.getSnapshot().replayViewer &&
    f.router.state.location.state.launcherSurfaceEntry?.surface === 'options', 'closing the loading manager returns to its Options carrier');
  assert.equal(f.router.state.location.state.launcherSurfaceEntry.parentKey, parentKey);
  assert.equal(env.document.querySelector('#player .game-viewport .loading-activity'), null);
  assertReplayPreloadRetired(session, f);

  await click('[data-book-category="all"]');
  await until(() => f.router.state.location.key === parentKey && currentUrl() === '/?keep=a%20b',
    'the sidebar commits a real BrowserHistory POP to its parent');
  assert.equal(f.router.state.location.state.launcherPageHistory.page, 'launcher');
  assert.equal(session.getSnapshot().playerOpen, false);
  assert.equal(env.errors.filter(message => !message.includes('not wrapped in act')).length, 0);
});

test('Browser Back cancels Replay preload, returns to Options, then a second Back leaves it', async () => {
  const {f, session, parentKey} = await openReplayFromOptions({autoReady: false});
  await browserBack();
  await until(() => !env.document.querySelector('.replay-file-browser') && !session.getSnapshot().replayViewer &&
    f.router.state.location.state.launcherSurfaceEntry?.surface === 'options', 'first BrowserHistory Back clears only the Replay manager');
  assert.equal(f.router.state.location.state.launcherSurfaceEntry.parentKey, parentKey);
  assertReplayPreloadRetired(session, f);

  await browserBack();
  await until(() => f.router.state.location.key === parentKey && currentUrl() === '/?keep=a%20b',
    'second BrowserHistory Back reaches the Options page parent');
  assert.equal(f.router.state.location.state.launcherPageHistory.page, 'launcher');
  assert.equal(session.getSnapshot().playerOpen, false);
  assert.equal(env.errors.filter(message => !message.includes('not wrapped in act')).length, 0);
});

test('Replay Options close cancels an in-flight native configure before the next Back', async () => {
  const {f, session, parentKey} = await openReplayFromOptions({autoReady: false});
  await until(() => f.frame.contentWindow.location.href === session.getRuntime().getSnapshot().source,
    'Replay Runtime navigation reaches the native endpoint before it reports ready');
  const native = f.frame.contentWindow;
  const postMessage = native.postMessage;
  let pendingConfigure = null;
  native.postMessage = (message, target) => {
    if (message.command === 'configure' && message.options?.replayViewer) {pendingConfigure = message; return;}
    postMessage(message, target);
  };
  await React.act(async () => {native.emit('ready');});
  await until(() => session.getRuntime().getSnapshot().phase === 'configuring' && pendingConfigure,
    'Replay preload is held in native configure');
  assert.equal(session.getRuntime().getSnapshot().ready, true);
  await click('.replay-workspace-header .replay-back');
  await until(() => !env.document.querySelector('.replay-file-browser') && !session.getSnapshot().replayViewer &&
    session.getRuntime().getSnapshot().epoch === null && f.router.state.location.state.launcherSurfaceEntry?.surface === 'options',
    'closing during configure retires its pending Runtime epoch and returns to Options');
  assert.equal(f.router.state.location.state.launcherSurfaceEntry.parentKey, parentKey);
  assertReplayPreloadRetired(session, f);

  await click('[data-book-category="all"]');
  await until(() => f.router.state.location.key === parentKey && currentUrl() === '/?keep=a%20b',
    'the next Options exit reaches its physical parent after configure cancellation');
  assert.equal(f.router.state.location.state.launcherPageHistory.page, 'launcher');
  assert.equal(env.errors.filter(message => !message.includes('not wrapped in act')).length, 0);
});

test('completed Replay preload closes from Options and leaves its parent on the next Back', async () => {
  const {f, session, parentKey} = await openReplayFromOptions({autoReady: true});
  await click('.replay-workspace-header .replay-back');
  await until(() => !env.document.querySelector('.replay-file-browser') && !session.getSnapshot().replayViewer &&
    f.router.state.location.state.launcherSurfaceEntry?.surface === 'options', 'closing the ready Replay viewer returns to Options');
  assert.equal(f.router.state.location.state.launcherSurfaceEntry.parentKey, parentKey);
  assertReplayPreloadRetired(session, f);

  await browserBack();
  await until(() => f.router.state.location.key === parentKey && currentUrl() === '/?keep=a%20b',
    'Options still leaves to its real parent after a completed Replay preload');
  assert.equal(f.router.state.location.state.launcherPageHistory.page, 'launcher');
  assert.equal(env.errors.filter(message => !message.includes('not wrapped in act')).length, 0);
});

test('opening Replay in a prepared room pauses its iframe owner and closing resumes preload without losing membership', async () => {
  const {session, f, socket} = await actualTerminalRoom({fromDirectory: false, locale: 'en'});
  const epoch = session.getRuntime().getSnapshot().epoch;
  await React.act(async () => {await session.openReplayViewer('th06mp');});
  assert.ok(node('.replay-file-browser'));
  assert.equal(session.room.service.getSnapshot().preparation.status, 'cancelled');
  await until(() => session.getRuntime().getSnapshot().launched, 'viewer owns the replacement native engine');
  assert.notEqual(session.getRuntime().getSnapshot().epoch, epoch);
  assert.equal(f.outbound.findLast(message => message.command === 'configure').options.replayViewer, true);
  await click('.replay-workspace-header .replay-back');
  await until(() => session.room.service.getSnapshot().preparation?.status === 'ready', 'room preload resumes after Replay browser closes');
  assert.notEqual(session.getRuntime().getSnapshot().epoch, epoch);
  assert.equal(session.room.service.getSnapshot().room.code, '1234');
  assert.equal(socket.closes.length, 0);
  assert.equal(f.outbound.some(message => message.command === 'configure' && message.options?.netplayMode), false);
  assert.equal(env.errors.length, 0);
});

test('room settings reload overlay is viewport-scoped and requires an explicit reload or restore', async () => {
  const host = subsetHost(['th06']); host.shared.netplayRelay = 'wss://relay.invalid/socket';
  const f = await mountSyncedRoom({initial: '/en.html?game=th06mp&mpRoom=1234', host, seedPackages: ['th06']});
  const session = api.getTestSession();
  await until(() => session.room.service.getSnapshot().preparation?.status === 'ready', 'room resources already prepared');
  const saved = session.settings.getSnapshot();
  await React.act(async () => {session.settings.setOption('alwaysHitbox', !saved.options.alwaysHitbox);});
  await until(() => !!env.document.querySelector('.room-resource-reload'), 'reload overlay');
  assert.equal(node('.room-resource-reload').parentElement, node('#gameViewport'));
  assert.equal(node('.room-resource-reload button').textContent, api.translate('en', 'room.reloadResources'));
  assert.equal(session.getSnapshot().roomReloadPending, true);
  const navigations = f.navigations.length;
  await React.act(async () => {session.settings.setOption('touchEnabled', !saved.options.touchEnabled);});
  assert.equal(f.navigations.length, navigations, 'editing another setting does not automatically reload');
  await click('.room-resource-reload button:last-child');
  assert.equal(session.settings.getSnapshot().options.alwaysHitbox, saved.options.alwaysHitbox);
  assert.equal(session.settings.getSnapshot().options.touchEnabled, saved.options.touchEnabled);
  assert.equal(env.document.querySelector('.room-resource-reload'), null);
  assert.notEqual(session.room.service.getSnapshot().preparation?.status, 'cancelled', 'original preparation resumed');
  await React.act(async () => {session.settings.setOption('alwaysHitbox', !saved.options.alwaysHitbox);});
  await click('.room-resource-reload button:first-child');
  assert.notEqual(session.room.service.getSnapshot().preparation?.status, 'cancelled', 'new preparation resumed');
  assert.equal(session.settings.getSnapshot().options.alwaysHitbox, !saved.options.alwaysHitbox);
  assert.equal(session.getSnapshot().roomReloadPending, false);
  assert.equal(env.document.querySelector('.room-resource-reload'), null);
});

test('room start binds the run to its native preload without a second navigation or DATA read', async () => {
  const host = subsetHost(['th06']); host.shared.netplayRelay = 'wss://relay.invalid/socket';
  const f = await mountBrowser({initial: '/en.html?game=th06mp&mpRoom=1234', host, socketBoundary: true, seedPackages: ['th06']});
  const session = api.getTestSession();
  const socket = f.sockets[0], localId = new URL(socket.url).searchParams.get('lobby');
  const room = {code: '1234', playerCount: 2, difficulty: 1, phase: 'starting', inputDelay: 0, predictionLimit: 8, startSerial: 2,
    seats: [{clientId: localId, name: 'A', loadout: 0, ready: true}, {clientId: 'peer12345', name: 'B', loadout: 1, ready: true}], spectators: []};
  await React.act(async () => {
    socket.open();
    socket.message({type:'state',room:{...room,phase:'lobby',startSerial:1,seats:room.seats.map(s=>({...s,ready:false}))}});
  });
  await until(() => session.room.service.getSnapshot().preparation?.status === 'ready', 'native preload completed before Ready', 15_000);
  const epoch = session.getRuntime().getSnapshot().epoch, navigations = f.navigations.length, reads = f.dataReads.length;
  await React.act(async () => {await session.room.service.toggleReady();});
  assert.equal(session.getRuntime().getSnapshot().epoch,epoch,'Ready must reuse the native engine prepared on room entry');
  assert.equal(f.navigations.length,navigations,'Ready never navigates the iframe again');
  assert.equal(f.dataReads.length,reads,'Ready never reloads DATA or resources');
  await React.act(async () => {socket.message({type: 'start', serial: 2, room});});
  await until(() => node('#decisionDialog').open, 'original music confirmation');
  await click('#decisionConfirm'); await until(() => session.getRuntime().getSnapshot().launched, 'preloaded engine launched');
  assert.equal(f.fullscreen,node('#player'),'desktop Start requests browser fullscreen for the game');
  assert.equal(node('#player').classList.contains('room-workspace'),false,'the fullscreen game is presented while waiting for the first frame/path');
  assert.equal(env.document.querySelector('#mpRoomView'),null,'startup has no second room renderer');
  assert.equal(session.getRuntime().getSnapshot().epoch, epoch);
  assert.equal(f.navigations.length, navigations); assert.equal(f.dataReads.length, reads);
  const configure = f.outbound.findLast(message => message.command === 'configure');
  assert.equal(configure.options.netplayMode, 'lan'); assert.equal(configure.options.netplayPlayer, 0);
  assert.equal(new URL(configure.options.netplayUrl).searchParams.get('run'), '2');

  await React.act(async () => f.native.emit('first-frame'));
  await click('.touch-utility-row .game-settings-toggle');
  assert.equal(node('.game-settings-exit').textContent, 'Return to room');
  await click('.game-settings-exit');
  await until(() => !session.getRuntime().getSnapshot().launched, 'game settings return the player to the room');
  assert.ok(commands().includes('return-room'));
  const departure = f.outbound.findLast(message => message.command === 'return-room');
  assert.equal(departure.leaveRun, true);
  assert.equal(departure.launchSerial, f.outbound.findLast(message => message.command === 'launch').launchSerial);
  assert.equal(session.room.service.getSnapshot().room?.code, '1234');
  assert.equal(socket.closes.length, 0);
});

for (const action of ['leave', 'back']) test('a waiting site update cannot reopen a TH08 invitation during ' + action, async t => {
  const invite = api.encodeRoomInvite({g: 'th08mp', r: '8937', f: true});
  const registration = Object.assign(new env.window.EventTarget(), {
    scope: env.window.location.origin + '/', active: {scriptURL: new URL('/app-shell-sw.js', env.window.location).href}, async update() {},
  });
  const shell = env.document.createElement('meta');
  shell.name = 'eagler-react-app-shell';
  shell.content = JSON.stringify({schema: 'eagler-touhou/react-app-shell/1', origin: 'same-origin', mountPath: '/'});
  env.document.head.appendChild(shell);
  const reloads = [], directory = Promise.withResolvers();
  const worker = {controller: registration.active, async register() {return registration;}, async getRegistration() {return registration;}};
  Object.defineProperty(env.window.navigator, 'serviceWorker', {value: worker, configurable: true});
  Object.defineProperty(env.window, 'isSecureContext', {value: true, configurable: true});
  env.window.captureSiteReload = () => reloads.push(env.window.location.href);
  let loading = false, leaving = false, commitBlank;
  t.onTestFinished(() => {
    commitBlank?.(); directory.resolve(); shell.remove(); delete env.window.captureSiteReload;
    delete env.window.navigator.serviceWorker; delete env.window.isSecureContext;
  });

  const f = await mountSyncedRoom({initial: '/?j=' + invite, ...mountedRoomFixture('th08'),
    actualHistory: true, nativeRoomPreview: true, directoryTransport: true,
    async routeLoader({request}) {
      if (leaving && new URL(request.url).pathname === '/lobby.html') {loading = true; await directory.promise;}
      return null;
    },
  });
  const session = api.getTestSession(), runtime = () => session.getRuntime().getSnapshot();
  await until(() => session.room.service.getSnapshot().preparation?.status === 'ready', 'TH08 preview', 15_000);
  assert.equal(await session.appShell.ready, registration);
  const socket = f.sockets[0], epoch = runtime().epoch;
  assert.ok(epoch != null && runtime().roomPreview);
  await until(() => f.router.state.location.state?.eaglerTouhouMpRoom === '8937' &&
    f.router.state.navigation.state === 'idle', 'invitation history ready');
  await React.act(async () => {
    // Another page activates the site update while this room still owns the iframe.
    registration.installing = Object.assign(new env.window.EventTarget(), {scriptURL: registration.active.scriptURL, state: 'installing'});
    registration.dispatchEvent(new env.window.Event('updatefound'));
    worker.controller = registration.active = registration.installing;
    registration.installing = null;
    worker.controller.state = 'activated';
    worker.controller.dispatchEvent(new env.window.Event('statechange'));
  });
  assert.equal(runtime().epoch, epoch);
  assert.equal(session.appShell.getSnapshot().state.reloadPending, true);
  assert.deepEqual(reloads, []);

  // A child navigation is asynchronous. The old URL also survives leave()
  // until the directory finishes loading and the Router commits its address.
  const replace = f.native.location.replace.bind(f.native.location);
  f.native.location.replace = url => {
    if (url !== 'about:blank') return replace(url);
    commitBlank = () => {
      commitBlank = undefined;
      replace(url);
      f.frame.dispatchEvent(new env.window.Event('load'));
    };
  };
  leaving = true;
  if (action === 'leave') await click('#mpLeaveRoom');
  else await React.act(async () => env.window.history.back());
  await until(() => !!commitBlank, 'retiring the child document');
  assert.equal(runtime().epoch, null);
  assert.equal(socket.closes.length, 0);
  assert.equal(session.room.service.getSnapshot().room.code, '8937');
  const whileUnloading = session.appShell.getSnapshot().state.reloadScheduled;
  await React.act(async () => commitBlank());
  await until(() => loading, 'directory navigation pending');
  assert.deepEqual(socket.closes, [{code: 1000, reason: 'leave room'}]);
  assert.equal(session.room.service.getSnapshot().room, null);
  assert.equal(new URL(env.window.location.href).searchParams.get('j'), invite);
  const whileNavigating = session.appShell.getSnapshot().state.reloadScheduled;
  await React.act(async () => directory.resolve());
  await until(() => env.window.location.pathname === '/lobby.html' && reloads.length, 'update after lobby commit');
  assert.deepEqual([whileUnloading, whileNavigating], [false, false]);
  assert.equal(reloads.length, 1);
  assert.equal(new URL(reloads[0]).pathname, '/lobby.html');
  assert.equal(new URL(reloads[0]).searchParams.has('j'), false);
});

async function startRoomForRestart(game, fixture, nativeRoomPreview) {
  const f = await mountSyncedRoom({initial: '/en.html?game=' + game + 'mp&mpRoom=1234', ...fixture, nativeRoomPreview,
    seedStorage(storage) {
      storage.values.set(api.gamePreferenceStorageKey(game + 'mp'), JSON.stringify({music: 'none', options: {thpracEnabled: false}}));
    }});
  const session = api.getTestSession(), service = session.room.service;
  const socket = f.sockets[0], clientId = new URL(socket.url).searchParams.get('lobby');
  const room = {code: '1234', roomInstance: 'instance_1234', playerCount: 2, difficulty: 1,
    phase: 'running', startSerial: 1, runtimeGeneration: fixture.runtimeGeneration, inputDelay: 0, predictionLimit: 8,
    seats: [{clientId, name: 'A', loadout: 0, ready: true}, {clientId: 'peer12345', name: 'B', loadout: 1, ready: true}], spectators: []};
  await until(() => service.getSnapshot().preparation?.status === 'ready', 'prepared room', 15_000);
  await React.act(async () => socket.message({type: 'start', serial: 1, room}));
  await until(() => node('#decisionDialog').open || session.getRuntime().getSnapshot().launched, 'music');
  if (node('#decisionDialog').open) await click('#decisionConfirm');
  await until(() => session.getRuntime().getSnapshot().launched, 'first game launched');
  const {firstFrame} = connectRoomRuntime(f.native, game, fixture, 'player');
  await React.act(async () => f.native.emit('first-frame', firstFrame));
  await until(() => !service.getSnapshot().launchBusy, 'first game connected');
  return {f, session, service, socket, room, firstFrame};
}

for (const game of ['th06', 'th10']) test(game + ' checks local files before consenting to an unversioned cold restart', async () => {
  const {f, session, socket, room} = await startRoomForRestart(game, mountedRoomFixture(game), 'preview-only');
  const runtime = session.getRuntime(), epoch = runtime.getSnapshot().epoch;
  assert.equal(runtime.getSnapshot().codeGeneration, null);
  assert.equal(runtime.getSnapshot().roomReturnSupported, false);
  async function vote(accept) {
    const id = crypto.randomUUID(), requests = f.fetches.length;
    const restartVote = {id, status: 'voting', accepted: [], remainingMs: 20_000};
    await React.act(async () => socket.message({type: 'state', roomDirectory: {version: 1, restartVote: true},
      room: {...room, restartAvailable: true, restartVote}}));
    await click('.room-restart-vote-actions button:last-of-type');
    const replies = () => socket.sent.filter(m => m.type === 'restart-vote' && m.id === id);
    await until(() => replies().length, 'restart vote checked');
    assert.deepEqual(replies(), [{type: 'restart-vote', serial: 1, id, accept}]);
    assert.equal(f.fetches.length, requests);
  }
  await vote(true);
  const file = importPackageFile(game, 'original', Uint8Array.of(4, 5, 6), 'sha256-' + 'd'.repeat(64));
  await React.act(async () => {await session.acquisition.importPackage({game, file});});
  await vote(false);
  assert.equal(runtime.getSnapshot().epoch, epoch);
  assert.equal(runtime.getSnapshot().launched, true);
});

for (const [game, afterStart, newerNotice = false] of [['th01', false], ['th04', true], ['th10', false], ['th10', true, true]]) {
  test(game + ' restart retires the previous error only when the run returns (' + (afterStart ? 'during save' : 'before start') + ')', async () => {
    const fixture = mountedRoomFixture(game, true);
    fixture.roomDirectory.runAbandon = true;
    const retained = game === 'th10';
    const {f, session, service, socket, room} = await startRoomForRestart(game, fixture, retained ? true : 'preview-only');
    const runtime = session.getRuntime(), previous = runtime.getCurrentRoomRun();
    assert(previous);
    const error = 'Runtime link failed';
    const fail = () => React.act(async () => f.native.emit('error', {error}));
    if (!afterStart) await fail();
    f.syncMode = 'hold';
    await React.act(async () => socket.message({type: 'start', serial: 2,
      room: {...room, phase: 'starting', startSerial: 2, restartFrom: 1}}));
    await until(() => f.pendingSync.length === 1, 'retiring the previous run');
    if (afterStart) await fail();
    assert.equal(runtime.getCurrentRoomRun(), previous);
    assert.equal(node('#toastText').textContent, error);
    assert(node('#toast').classList.contains('show'), 'the failure is visible until the engine returns');
    if (newerNotice) await React.act(async () => f.native.emit('notice', {message: 'Replay saved'}));
    const save = f.pendingSync.shift();
    f.syncMode = 'auto';
    await React.act(async () => f.native.respond(save));
    await until(() => runtime.getCurrentRoomRun() && runtime.getCurrentRoomRun() !== previous, 'second game launched');
    assert.equal(runtime.getSnapshot().epoch === previous.epoch, retained);
    const {firstFrame} = connectRoomRuntime(f.native, game, fixture, 'player');
    await React.act(async () => f.native.emit('first-frame', firstFrame));
    await until(() => !service.getSnapshot().launchBusy, 'second game connected');
    assert.equal(node('#toast').classList.contains('show'), newerNotice);
    if (newerNotice) assert.equal(node('#toastText').textContent, 'Replay saved');
    await fail();
    await React.act(async () => f.native.respond(save));
    assert.equal(node('#toastText').textContent, error);
    assert(node('#toast').classList.contains('show'), 'a real failure in the rematch remains visible');
  });
}

for (const game of ['th01', 'th04', 'th10']) test(game + ' reports the restarted run after its own save completes', async () => {
  const fixture = mountedRoomFixture(game, true);
  Object.assign(fixture.roomDirectory, {runAbandon: true, runReturn: true});
  const retained = game === 'th10';
  const {f, session, service, socket, room} = await startRoomForRestart(game, fixture, retained ? true : 'preview-only');
  const runtime = session.getRuntime(), previous = runtime.getCurrentRoomRun();
  const reports = () => socket.sent.filter(m => m.type === 'run-returned');
  assert(previous);
  const next = {...room, phase: 'starting', startSerial: 2, restartFrom: 1};
  await React.act(async () => socket.message({type: 'start', serial: 2, room: next}));
  await until(() => runtime.getCurrentRoomRun() && runtime.getCurrentRoomRun() !== previous, 'second game launched');
  assert.equal(runtime.getCurrentRoomRun().epoch === previous.epoch, retained);
  if (game === 'th01') {
    // A cold launch can return after ACK while launch() still waits for the first frame.
    assert.equal(runtime.getSnapshot().firstFrame, false);
    assert.equal(service.getSnapshot().launchBusy, true);
  } else {
    const {firstFrame} = connectRoomRuntime(f.native, game, fixture, 'player');
    await React.act(async () => f.native.emit('first-frame', firstFrame));
    await until(() => !service.getSnapshot().launchBusy, 'second game connected');
    await React.act(async () => socket.message({type: 'state', room: {...next, phase: 'running'}}));
  }
  f.syncMode = 'hold';
  let closing;
  await React.act(async () => {closing = session.requestRuntimeClose();});
  await until(() => f.pendingSync.length === 1, 'saving the second game');
  assert.deepEqual(reports(), [], 'retiring the old game did not return the new one');
  f.syncMode = 'auto';
  const save = f.pendingSync.shift();
  await React.act(async () => {f.native.respond(save); assert.equal(await closing, true);});
  await React.act(async () => f.native.respond(save));
  assert.deepEqual(reports(), [{type: 'run-returned', serial: 2}]);
});

for (const destination of ['lobby', 'new game']) test('TH10 finishes a delayed room return after a failed restart (' + destination + ')', async () => {
  const {f, session, service, socket, room, firstFrame} = await startRoomForRestart('th10', mountedRoomFixture('th10', true), true);
  const epoch = session.getRuntime().getSnapshot().epoch;
  assert.equal(f.fullscreen, node('#player'));
  f.syncMode = 'hold';
  const next = {...room, phase: 'starting', startSerial: 2, restartFrom: 1};
  await React.act(async () => socket.message({type: 'start', serial: 2, room: next}));
  await until(() => f.pendingSync.length === 1, 'returning the first game waits for saving');
  const lobby = {...room, startSerial: 2, phase: 'lobby', runtimeGeneration: undefined,
    seats: room.seats.map(seat => ({...seat, ready: false}))};
  await React.act(async () => socket.message({type: 'state', room: lobby}));
  if (destination === 'new game') await React.act(async () => socket.message({type: 'start', serial: 3, room: {...room, startSerial: 3}}));
  f.syncMode = 'auto';
  await React.act(async () => f.native.respond(f.pendingSync.shift()));
  if (destination === 'new game') {
    await until(() => commands().filter(command => command === 'launch').length === 2, 'the newer start owns the player');
    assert.equal(new URL(f.native.options.netplayUrl).searchParams.get('run'), '3');
    assert.equal(f.fullscreen, node('#player'));
    assert.equal(session.getSnapshot().playerOpen, true);
    await React.act(async () => f.native.emit('first-frame', firstFrame));
    await until(() => !service.getSnapshot().launchBusy, 'the newer game connected');
    return;
  }
  await until(() => !service.getSnapshot().launchBusy, 'superseded handoff finished');
  assert.equal(session.getRuntime().getSnapshot().epoch, epoch);
  assert.equal(session.getRuntime().getSnapshot().roomPreview, true);
  assert.equal(service.getSnapshot().startSerial, 2);
  assert.equal(service.getSnapshot().room.phase, 'lobby');
  assert.equal(commands().filter(command => command === 'launch').length, 1);
  assert.equal(session.getSnapshot().playerOpen, false, 'the old fullscreen player must release the room');
  assert.equal(f.fullscreen, null);
  await click('#mpReady');
  await until(() => socket.sent.some(m => m.type === 'set-ready' && m.ready), 'can prepare the same seat again');
});

for (const nextCode of [null, '8937', '7654']) {
  test(`TH10 Leave beats the pending return to the old room (${nextCode ?? 'stay in lobby'})`, async t => {
    const game = 'th10', product = 'th10mp', fixture = mountedRoomFixture(game);
    const invite = api.encodeRoomInvite({g: product, r: '8937', f: true});
    const f = await mountSyncedRoom({initial: '/?j=' + invite, ...fixture, actualHistory: true, directoryTransport: true,
      seedStorage(storage) {
        storage.values.set(api.gamePreferenceStorageKey(product), JSON.stringify({music: 'none', options: {thpracEnabled: false}}));
      }});
    const session = api.getTestSession(), service = session.room.service;
    await until(() => service.getSnapshot().preparation?.status === 'ready', 'prepared room', 15_000);
    const lobby = f.sockets[0], localId = new URL(lobby.url).searchParams.get('lobby');
    const room = {code: '8937', roomInstance: 'instance_8937', playerCount: 2, difficulty: 1, phase: 'running',
      inputDelay: 0, predictionLimit: 8, startSerial: 2,
      seats: [{clientId: localId, name: 'A', loadout: 0, ready: true}, {clientId: 'peer', name: 'B', loadout: 1, ready: true}], spectators: []};
    const state = {type: 'state', roomHandoff: 1, room};
    const offer = owner => ({type: 'room-handoff-ready', owner, serial: 2, ticket: 'a'.repeat(43), expiresAt: Date.now() + 5000});
    const accept = owner => ({type: 'room-handoff-result', owner, serial: 2, ok: true});
    await React.act(async () => {
      lobby.message(state);
      lobby.message({type: 'start', serial: 2, room});
    });
    await until(() => node('#decisionDialog').open || session.getRuntime().getSnapshot().launched, 'music');
    if (node('#decisionDialog').open) await click('#decisionConfirm');
    await until(() => session.getRuntime().getSnapshot().launched, 'started', 15_000);
    f.native.WebSocket = env.window.WebSocket;
    const {firstFrame} = connectRoomRuntime(f.native, game, fixture, 'player');
    await React.act(async () => f.native.emit('first-frame', firstFrame));
    await until(() => lobby.sent.some(m => m.type === 'prepare-room-handoff'), 'requested game ownership');
    let engine;
    await React.act(async () => {
      lobby.message(offer('game'));
      engine = f.sockets.at(-1);
      engine.open();
      engine.message(state);
      engine.message(accept('game'));
      lobby.close(4008, 'room handed off');
    });
    if (f.fullscreen) await React.act(async () => env.document.exitFullscreen());
    else if (session.getSnapshot().roomPlayerExpanded) await React.act(async () => session.togglePlayerFullscreen());
    await until(() => node('#player').classList.contains('room-workspace'), 'the game stays embedded');
    if (!nextCode) {
      const syncs = () => f.outbound.filter(message => message.command === 'sync').length;
      const before = syncs();
      f.syncMode = 'fail';
      await click('.game-settings-toggle');
      await click('.game-settings-exit');
      assert.equal(syncs(), before + 1);
      assert.equal(session.getRuntime().getSnapshot().launched, true, 'a failed save retains the running game');
      assert.equal(service.getSnapshot().room.roomInstance, room.roomInstance);
      assert.equal(engine.closes.length, 0);
      f.syncMode = 'auto';
    }
    await click('.game-settings-toggle');
    await click('.game-settings-exit');
    await until(() => engine.sent.some(m => m.type === 'prepare-room-handoff'), 'requested lobby ownership');
    const returned = {...state, room: {...room, phase: 'lobby', seats: room.seats.map(seat => ({...seat, ready: false}))}};
    await React.act(async () => {
      engine.message(returned);
      engine.message(offer('lobby'));
    });
    // Depart once before the new connection opens and once after Relay
    // retires the old one, while the new acknowledgement is still pending.
    const candidate = f.sockets.at(-1);
    assert.notEqual(candidate, engine);
    if (nextCode) await React.act(async () => {
      candidate.open();
      engine.close(4008, 'room handed off');
    });
    // Follow another invitation as soon as the real Router commits the lobby,
    // before the pending player exit can normalize the previous room URL.
    let departed = false, nextLocation;
    t.onTestFinished(f.router.subscribe(({location}) => {
      if (departed || location.pathname !== '/lobby.html') return;
      departed = true;
      if (nextCode) queueMicrotask(() => {
        service.enterRoom(product, nextCode, false);
        nextLocation = f.router.state.location;
        const next = f.sockets.at(-1);
        next.open();
        next.message({...returned, room: {...returned.room, code: nextCode, roomInstance: 'new_instance', startSerial: 0}});
      });
    }));
    await click('#mpLeaveRoom');
    assert.ok(departed);
    assert.ok(candidate.closes.some(close => close.reason === 'leave room'));
    await React.act(async () => {
      candidate.message(returned);
      candidate.message(accept('lobby'));
    });
    await tick();
    if (nextCode) {
      assert.equal(service.getSnapshot().room?.code, nextCode);
      assert.equal(service.getSnapshot().room?.roomInstance, 'new_instance');
      assert.equal(f.router.state.location.key, nextLocation.key, 'the prior close cannot rewrite even a same-code invite');
    } else {
      assert.equal(service.getSnapshot().room, null);
      assert.ok(currentUrl().startsWith('/lobby.html'));
      assert.equal(f.sockets.filter(s => new URL(s.url).searchParams.has('lobby')).length, 3);
    }
  });
}

test('TH08 room buttons use the last choice before and after sending a seat change', async () => {
  const f = await mountSyncedRoom({initial: '/?game=th08mp&mpRoom=1234', ...mountedRoomFixture('th08'), nativeRoomPreview: true});
  const service = api.getTestSession().room.service, socket = f.sockets[0];
  await until(() => service.getSnapshot().preparation?.status === 'ready', 'native menu presented', 15_000);
  const self = {clientId: new URL(socket.url).searchParams.get('lobby'), name: 'A', loadout: 0};
  const sync = seat => React.act(async () => socket.message({type: 'state', room: {
    playerCount: 3, difficulty: 1, phase: 'lobby', spectators: [],
    seats: [0, 1, 2].map(i => i === seat ? self : null),
  }}));
  const button = index => `[data-mp-seat-drop="${index}"] button`;
  const moves = () => socket.sent.filter(m => m.type === 'take-seat').map(m => m.seat);
  await sync(0);
  await React.act(async () => {node(button(1)).click(); node(button(2)).click();});
  assert.deepEqual(moves(), [2]);
  assert.equal(service.getSnapshot().seat, 0);
  await sync(2);
  assert.equal(service.getSnapshot().seat, 2);
  await click(button(0));
  await click(button(1));
  assert.deepEqual(moves(), [2, 0, 1]);
  await sync(0);
  await sync(1);
  assert.equal(service.getSnapshot().seat, 1);
  assert.equal(socket.sent.some(m => m.type === 'set-ready'), false);
});

for (const role of ['choose', 'player', 'spectator']) test(`a redirected room invitation preserves the visitor's choice (${role})`, async () => {
  const host = subsetHost(['th06', 'th07']);
  host.shared.netplayRelay = 'wss://relay.invalid/socket';
  // Include a legacy response as well as a resolved lifetime for both roles.
  const roomInstance = role === 'choose' ? undefined : 'invite_room';
  const initial = role === 'choose' ? '/?game=th06mp&mpRoom=4079&fromLobby=1' :
    '/?j=' + api.encodeRoomInvite({g: 'th06mp', r: '4079', f: true, a: 'join', s: role === 'spectator'});
  const f = await mountBrowser({initial, host, socketBoundary: true});
  await until(() => f.sockets.length === 1, 'room invitation');
  const [old] = f.sockets;
  const session = api.getTestSession();
  assert.equal(session.room.service.getSnapshot().preparation, null);
  await React.act(async () => {
    old.open();
    old.message({type: 'room-product', code: '4079', product: 'th07mp', roomInstance, spectator: false});
    old.close(4007, 'room product changed');
  });
  await until(() => f.sockets.length === 2, 'current game');
  const next = f.sockets[1];
  assert.equal(new URL(next.url).searchParams.get('room'), 'th07mp-4079');
  assert.equal(new URL(next.url).searchParams.get('roomInstance'), roomInstance ?? null);
  await React.act(async () => {
    next.open();
    next.message({type: 'state', room: {roomInstance, playerCount: 9, startSerial: 77}});
  });
  assert.equal(next.sent.some(row => ['take-seat', 'spectate'].includes(row.type)), false);
  assert.equal(session.room.service.getSnapshot().preparation, null);
  assert.equal(session.room.service.getSnapshot().startSerial, 0);
  assert.equal(node('#mpRoomConnection').textContent, api.translate(session.getSnapshot().locale, 'multiplayer.syncingMembers'));
  await React.act(async () => {
    next.message({type: 'state', room: {code: '4079', roomInstance, playerCount: 2, difficulty: 1, phase: 'lobby',
      ...(roomInstance ? {startSerial: 0} : {}),
      seats: [{clientId: 'room_owner', name: 'A', loadout: 0}, null], spectators: []}});
  });
  await until(() => !!session.getSnapshot().installationJob, 'confirmed game installation');
  assert.equal(session.getSnapshot().installationJob.game, 'th07');
  const actions = next.sent.filter(m => ['take-seat', 'spectate'].includes(m.type)).map(m => m.type);
  assert.deepEqual(actions, role === 'choose' ? [] : [role === 'player' ? 'take-seat' : 'spectate']);
});

async function requestRoomTitleSwitch(socket, product) {
  const before = socket.sent.length;
  assert.equal(socket.sent.some(message => message.type === 'switch-product'), false);
  await click(`[data-product-choice="${product}"]`);
  // Local package checks can report progress during the same click.
  const commands = socket.sent.slice(before).filter(message => message.type !== 'resource-progress');
  assert.deepEqual(commands, [{type: 'switch-product', product}]);
}

for (const localSeat of [0,1]) test(`room title switch reuses the room code and seat identity for P${localSeat+1}`, async () => {
  const host = subsetHost(['th06','th07']); host.shared.netplayRelay = 'wss://relay.invalid/socket';
  const f = await mountBrowser({initial:'/?game=th06mp&mpRoom=1234', host, socketBoundary:true, seedPackages:['th06','th07']});
  const session=api.getTestSession();
  await until(()=>f.sockets.length>0,'original room socket');
  const socket=f.sockets[0],clientId=new URL(socket.url).searchParams.get('lobby');
  const local={clientId,name:'Local',loadout:1,ready:false};
  const peer={clientId:'room_switch_peer',name:'Peer',loadout:0,ready:false};
  const seats=localSeat===0?[local,peer]:[peer,local];
  const room={code:'1234',roomInstance:'switched_room',playerCount:2,difficulty:1,phase:'lobby',startSerial:0,seats,spectators:[]};
  await React.act(async()=>{socket.open();socket.message({type:'state',roomDirectory:{version:1,globalRoomCodes:true},room});});
  await until(()=>session.room.service.getSnapshot().seat===localSeat,'original player seat');
  if(localSeat===0){
    await until(()=>!!env.document.querySelector('#roomProductSelect'),'host game selector');
    assert.equal(node('#roomProductSelect').textContent,'');
    await React.act(async()=>node('#roomProductSelect').dispatchEvent(
      new env.window.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true})));
    await until(()=>!!env.document.querySelector('[data-product-choice="th07mp"]'),'shared game menu option');
    assert.equal(node('[data-product-choice="th06mp"]').getAttribute('aria-checked'),'true');
    assert.ok(node('[data-product-choice="th07mp"] .book-lobby-cover'));
    await requestRoomTitleSwitch(socket, 'th07mp');
  }else assert.equal(env.document.querySelector('#roomProductSelect'),null);
  await React.act(async()=>socket.message({type:'room-product',product:'th07mp',code:'1234',roomInstance:room.roomInstance,spectator:false}));
  await until(()=>f.sockets.length>1,'replacement room socket');
  const moved=f.sockets.at(-1),url=new URL(moved.url);
  assert.equal(url.searchParams.get('room'),'th07mp-1234');
  assert.equal(url.searchParams.get('lobby'),clientId);
  assert.equal(url.searchParams.get('roomInstance'),room.roomInstance);
  await React.act(async()=>{moved.open();moved.message({type:'state',roomDirectory:{version:1,globalRoomCodes:true},room});});
  assert.equal(session.room.service.getSnapshot().product,'th07mp');
  assert.equal(session.room.service.getSnapshot().room.code,'1234');
  assert.equal(session.room.service.getSnapshot().seat,localSeat);
});

test('room title menu offers published PC-98 multiplayer and sends its switch request', async () => {
  const host=subsetHost(['th06','th03']);
  host.shared.testBuild=true;
  host.shared.netplayRelay='wss://relay.invalid/socket';
  const f=await mountBrowser({initial:'/?game=th06mp&mpRoom=1234',host,socketBoundary:true,seedPackages:['th06']});
  const session=api.getTestSession(); await until(()=>f.sockets.length>0,'room socket');
  const socket=f.sockets[0],clientId=new URL(socket.url).searchParams.get('lobby');
  const room={code:'1234',playerCount:2,difficulty:1,phase:'lobby',startSerial:0,seats:[{clientId,name:'Local',loadout:0,ready:false},null],spectators:[]};
  await React.act(async()=>{socket.open();socket.message({type:'state',roomDirectory:{version:1,globalRoomCodes:true},room});});
  await until(()=>session.metadata.getSnapshot().products.includes('th03mp'),'published PC-98 runtime is available');
  await until(()=>!!env.document.querySelector('#roomProductSelect'),'host game selector');
  await React.act(async()=>node('#roomProductSelect').dispatchEvent(new env.window.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true})));
  await until(()=>!!env.document.querySelector('[data-product-choice="th03mp"]'),'PC-98 game appears in switch menu');
  assert.equal(node('[data-product-choice="th03mp"]').closest('[data-lobby-category]').dataset.lobbyCategory,'versus');
  await requestRoomTitleSwitch(socket, 'th03mp');
});

for (const abandoned of [false, true])
test(`actual BrowserLauncher: TH128 spectator reconnects after every player returned (${abandoned ? 'team exit' : 'normal finish'})`, async () => {
  const fixture = mountedRoomFixture('th128');
  const invite = api.encodeRoomInvite({g:'th128mp', r:'1234', f:true, a:'join', s:true});
  const f = await mountBrowser({initial:'/?j=' + invite, ...fixture, socketBoundary:true, seedStorage(storage) {
    storage.values.set(api.gamePreferenceStorageKey('th128mp'), JSON.stringify({music:'none'}));
  }});
  await until(() => f.sockets.length > 0, 'room socket');
  const session = api.getTestSession(), service = session.room.service, socket = f.sockets[0];
  const local = new URL(socket.url).searchParams.get('lobby');
  const roomDirectory = {...fixture.roomDirectory, runReturn:true, runAbandon:true};
  const room = {roomInstance:'instance_1234', runtimeGeneration:fixture.runtimeGeneration, code:'1234',
    playerCount:3, difficulty:1, phase:'running', inputDelay:0, predictionLimit:2, adonisMode:0,
    startSerial:4, spectatorTimeline:true, spectators:[{clientId:local, name:'Viewer'}],
    seats:['A', 'B', 'C'].map(name => ({clientId:'player_' + name, name, loadout:0, ready:true}))};
  await React.act(async () => {
    socket.open();
    socket.message({type:'state', roomDirectory, room});
    socket.message({type:'spectator-start', serial:room.startSerial, room});
  });
  await until(() => commands().includes('launch'), 'spectator launch', 15_000);
  const {firstFrame} = connectRoomRuntime(f.native, 'th128', fixture, 'spectator');
  await React.act(async () => {
    f.native.emit('runtime-info', {spectatorPlayback:{version:1, run:'run_4', revision:1,
      min:0, position:30, received:1200, edge:1190, target:30, paused:true, seeking:false, following:false, ended:false, nodes:[]}});
    f.native.emit('first-frame', firstFrame);
  });
  await until(() => session.getSnapshot().roomLaunchStage === null, 'spectator picture');
  const runtime = session.getRuntime(), run = runtime.getCurrentRoomRun();
  const returns = () => f.outbound.filter(m => m.command === 'return-room');
  assert.equal(run.spectator, true);
  assert.notEqual(run.launchSerial, room.startSerial);
  await React.act(async () => {
    socket.close(1006);
    if (abandoned) f.native.emit('error', {error:'TH128 spectator link closed (1011)'});
    service.reconnect();
  });
  assert.equal(returns().length, 0);
  assert.equal(runtime.getCurrentRoomRun(), run);
  // The first admission can precede the renewed spectator subscription.
  const next = f.sockets.at(-1);
  assert.notEqual(next, socket);
  const lobby = {...room, phase:'lobby', runtimeGeneration:undefined, spectators:[],
    seats:room.seats.map(s => ({...s, ready:false})), ...(abandoned && {abandonedBy:2})};
  await React.act(async () => {
    next.open();
    next.message({type:'state', roomDirectory, room:lobby});
  });
  assert.equal(returns().length, abandoned ? 1 : 0, 'the first roster already identifies the finished run');
  await React.act(async () => next.message({type:'state', room:{...lobby, spectators:room.spectators}}));
  assert.equal(service.getSnapshot().room.phase, 'lobby');
  if (!abandoned) {
    assert.equal(runtime.getCurrentRoomRun(), run, 'the viewer may finish the earlier playback');
    assert.equal(returns().length, 0);
    return;
  }
  await until(() => !runtime.getSnapshot().launched, 'confirmed remote exit');
  assert.equal(runtime.getCurrentRoomRun(), null);
  assert.equal(returns().length, 1);
  assert.equal(returns()[0].leaveRun, undefined);
  assert.equal(next.sent.some(m => m.type === 'run-abandon' || m.type === 'run-returned'), false);
});

test('actual BrowserLauncher: spectator toolbar exits playback into the existing room', async () => {
  const invite = api.encodeRoomInvite({g: 'th09mp', r: '1234', f: true, a: 'join', s: true});
  const host = subsetHost(['th09']); host.shared.netplayRelay = 'wss://relay.invalid/socket';
  const f = await mountBrowser({initial: '/?j=' + invite, host, socketBoundary: true, seedPackages: ['th09']});
  await until(() => f.sockets.length > 0, 'room socket');
  const socket = f.sockets[0];
  const room = {code: '1234', playerCount: 2, difficulty: 1, phase: 'playing', inputDelay: 0, predictionLimit: 8,
    startSerial: 4, spectatorTimeline: true, seats: [{clientId: 'host', name: 'A', loadout: 0, ready: true}, {clientId: 'peer', name: 'B', loadout: 1, ready: true}], spectators: []};
  await React.act(async () => {socket.open(); socket.message({type: 'state', room}); socket.message({type: 'spectator-start', serial: 4, room});});
  const service = api.getTestSession().room.service;
  await until(() => commands().includes('launch'), 'spectator Runtime launched', 15_000);
  const {firstFrame} = connectRoomRuntime(f.native, 'th09', {host}, 'spectator');
  await React.act(async () => f.native.emit('first-frame', firstFrame));
  await until(() => !service.getSnapshot().launchBusy, 'spectator connected');
  assert.equal(f.outbound.findLast(message => message.command === 'configure').options.netplaySpectator, true);
  assert.ok(node('#playbackExit'), 'native spectator controls expose their playback exit');
  assert.equal(node('#player').classList.contains('room-workspace'), true, 'spectating starts inside the actual room player');
  await click('.room-workspace-fullscreen');
  assert.equal(f.fullscreen, node('#player'), 'room fullscreen includes the normal spectator controls');
  assert.equal(node('#player').classList.contains('room-workspace'), false);
  assert.equal(env.document.querySelector('.spectator-workspace-panel'), null, 'spectating uses the native Player controls');
  await click('#playbackExit'); await until(() => !api.getTestSession().getSnapshot().playerOpen && !api.getTestSession().getRuntime().getSnapshot().launched, 'spectator playback retired');
  assert.equal(node('#player').classList.contains('room-workspace'), true);
  assert.equal(node('#mpRoomCode').textContent, '1234');
  assert.equal(socket.closes.length, 0, 'room membership survives playback exit');
  assert.equal(env.document.querySelector('#playbackExit'), null);
  await React.act(async () => {
    socket.close(1006);
    service.reconnect();
    const next = f.sockets.at(-1);
    assert.notEqual(next, socket);
    next.open();
    next.message({type: 'state', room});
    assert.ok(next.sent.some(message => message.type === 'spectate'));
    next.message({type: 'spectator-start', serial: 4, room});
  });
  assert.equal(service.getSnapshot().launchBusy, false, 'reclaiming the spectator seat must not restart playback');
  assert.equal(service.getSnapshot().spectatorRequested, true);
  assert.equal(commands().filter(command => command === 'launch').length, 1);
  assert.equal(env.document.querySelector('#playbackExit'), null);
});

for (const mobileDevice of [false,true]) for (const game of ['th06','th07','th09','th12']) for (const spectator of [true,false]) {
if (game === 'th07' && (!mobileDevice || spectator)) continue;
test(`room Leave retires the ${mobileDevice?'mobile':'desktop'} ${game} ${spectator?'spectator':'player'} without exposing fullscreen`,async t=>{
 const agent=env.window.navigator.userAgent;t.onTestFinished(()=>Object.defineProperty(env.window.navigator,'userAgent',{configurable:true,value:agent}));
 Object.defineProperty(env.window.navigator,'userAgent',{configurable:true,value:mobileDevice?'Mozilla/5.0 Android Mobile':'Mozilla/5.0 Desktop'});
 const product=game+'mp',host=developmentAcquisitionHost([game]);host.shared.netplayRelay='wss://relay.invalid/socket';host.shared.testBuild=true;
 const invite=api.encodeRoomInvite({g:product,r:'1234',f:true,a:'join',s:spectator});
 const challenge = mobileDevice && !spectator && (game === 'th06' || game === 'th07');
 const f=await mountSyncedRoom({initial:'/?j='+invite+'&lang=en',host,actualHistory:true,seedPackages:[game],seedStorage(storage){
  storage.values.set(api.gamePreferenceStorageKey(game),JSON.stringify({music:'none',options:{thpracEnabled:false}}));
 }}),session=api.getTestSession();
 await until(()=>session.room.service.getSnapshot().preparation?.status==='ready','room native menu loaded',15_000);
 const socket=f.sockets[0],id=new URL(socket.url).searchParams.get('lobby');
 const room={code:'1234',playerCount:2,difficulty:1,phase:'running',inputDelay:0,predictionLimit:game==='th12'?12:8,startSerial:4,spectatorTimeline:true,challengeMode:challenge,
  seats:[{clientId:spectator?'host':id,name:'A',loadout:0,ready:true},{clientId:'peer',name:'B',loadout:1,ready:true}],spectators:spectator?[{clientId:id,name:'C'}]:[]};
 await React.act(async()=>{socket.message({type:'state',room});socket.message({type:spectator?'spectator-start':'start',serial:4,room});});
 await until(()=>node('#decisionDialog').open||session.getRuntime().getSnapshot().launched,'room launch accepted',15_000);
 if(node('#decisionDialog').open)await click('#decisionConfirm');
 await until(()=>session.getRuntime().getSnapshot().launched,'room game running');
 f.native.Module={eaglerOptions:{netplayMode:'lan'}};f.native.__eaglerNetplayTransport=spectator?'spectator':'relay';f.native.__eaglerNetplaySpectator=spectator;
 f.native[api.multiplayerConfigForProduct(product).peerTransportGlobal]={peers:new Map(),relay:{readyState:1}};
 await React.act(async()=>f.native.emit('first-frame'));
 if(spectator&&game!=='th09')await React.act(async()=>f.native.emit('runtime-info',{spectatorPlayback:{version:1,run:'run_4',revision:1,min:0,position:30,received:1200,edge:1190,target:30,paused:false,seeking:false,following:true,ended:false,nodes:[]}}));
 await until(()=>session.getSnapshot().roomLaunchStage===null,'game picture presented');
 if(!spectator){
  assert.equal(session.getSnapshot().roomPlayerExpanded,true,'Start leaves the input-blocking room preview on desktop and mobile');
  assert.equal(node('#player').classList.contains('room-workspace'),false,'live players mount gameplay input controls');
  assert.equal(node('#touchBomb').hidden,challenge && game !== 'th07');
  if(challenge){
   assert.equal(f.outbound.findLast(value=>value.command==='configure').options.netplayChallengeMode,true);
   assert.equal(node('#player').classList.contains('touch-enabled'),true);
   assert.equal(node('#touchFire').hidden,false);
   const fire=node('#touchFire'), before=session.touchFireState.getEnabled();
   const press=()=>React.act(async()=>fire.dispatchEvent(new env.window.MouseEvent('pointerdown',{bubbles:true,cancelable:true})));
   await press();assert.equal(session.touchFireState.getEnabled(),!before);
   await press();assert.equal(session.touchFireState.getEnabled(),before);
  }
 }
 if(f.fullscreen)await React.act(async()=>env.document.exitFullscreen());
 else if(session.getSnapshot().roomPlayerExpanded)await React.act(async()=>session.togglePlayerFullscreen());
 assert.equal(node('#player').classList.contains('room-workspace'),true);
 const entered=f.order.filter(value=>value==='fullscreen-enter').length,visibleWithoutRoom=[];
 const stop=session.room.service.subscribe(()=>{if(!session.room.service.getSnapshot().room&&session.getSnapshot().playerOpen)visibleWithoutRoom.push(true);});t.onTestFinished(stop);
 const held=spectator&&!mobileDevice&&game==='th06';
 if(held){
  const epoch=session.getRuntime().getSnapshot().epoch;
  f.syncMode='fail';await click('#mpLeaveRoom');
  await until(()=>node('#decisionDialog').open,'save failure keeps the room until a decision');
  await click('#decisionCancel');
  assert.equal(session.room.service.getSnapshot().room.code,'1234');assert.equal(session.getRuntime().getSnapshot().epoch,epoch);
  assert.equal(session.getRuntime().getSnapshot().launched,true);assert.equal(node('#player').classList.contains('room-workspace'),true);
  f.syncMode='hold';
 }
 await click('#mpLeaveRoom');
 if(held){
  await until(()=>f.pendingSync.length===1,'departure waits for the running game to save');
  await click('#mpLeaveRoom');
  assert.equal(f.pendingSync.length,1,'repeated Leave shares the pending departure');
  assert.equal(session.room.service.getSnapshot().room.code,'1234');assert.equal(node('#player').classList.contains('room-workspace'),true);
  await React.act(async()=>f.native.respond(f.pendingSync.shift()));
 }
 await until(()=>session.room.service.getSnapshot().room===null,'room membership retired');
 assert.equal(session.getSnapshot().playerOpen,false,'the game closes before its room chrome disappears');
 assert.equal(session.getRuntime().getSnapshot().epoch,null,'a departed room no longer owns a native game');
 assert.equal(session.getRuntime().getSnapshot().launched,false);assert.deepEqual(visibleWithoutRoom,[]);
 assert.equal(node('#player').getAttribute('aria-hidden'),'true');assert.equal(f.fullscreen,null);
 assert.equal(f.order.filter(value=>value==='fullscreen-enter').length,entered);
 assertLobbyAddress(product);assert.deepEqual(socket.closes,[{code:1000,reason:'leave room'}]);
});
}

for (const mobileDevice of [false,true]) for (const game of spectatorGames) {
 test(`actual BrowserLauncher: ${mobileDevice ? 'mobile' : 'desktop'} ${game} spectator return retains its Runtime and settles each launch cover`, async t => {
  const originalAgent=env.window.navigator.userAgent; t.onTestFinished(()=>Object.defineProperty(env.window.navigator,'userAgent',{configurable:true,value:originalAgent}));
  const androidEdge=mobileDevice && game==='th09';
  Object.defineProperty(env.window.navigator,'userAgent',{configurable:true,value:mobileDevice ? `Mozilla/5.0 Android Mobile${androidEdge?' EdgA/142.0':''}` : 'Mozilla/5.0 Desktop'});
  const orientation=Object.getOwnPropertyDescriptor(env.window.screen,'orientation'),locks=[];
  if(mobileDevice){
   Object.defineProperty(env.window.screen,'orientation',{configurable:true,value:{type:'portrait-primary',async lock(value){locks.push(value);},unlock(){},addEventListener(){},removeEventListener(){}}});
   t.onTestFinished(()=>{if(orientation)Object.defineProperty(env.window.screen,'orientation',orientation);else delete env.window.screen.orientation;});
  }
  const product=game+'mp',invite=api.encodeRoomInvite({g:product,r:'1234',f:true,a:'join',s:true});
  const fixture=mountedRoomFixture(game);
  const f=await mountBrowser({initial:'/?j='+invite,...fixture,socketBoundary:true,seedStorage(storage){
   storage.values.set(api.gamePreferenceStorageKey(product),JSON.stringify({music:'none',options:{touchEnabled:true,thpracEnabled:false}}));
  }});
  await until(()=>f.sockets.length>0,'room socket');const socket=f.sockets[0],session=api.getTestSession();
  const timing=multiplayerInputTimingPolicy(PRODUCT_GAMES[game].multiplayer);
  const room={runtimeGeneration:fixture.runtimeGeneration,code:'1234',playerCount:2,difficulty:1,phase:'running',inputDelay:0,inputDelayAuto:false,
   predictionLimit:timing.predictionLimit,adonisMode:timing.rollback?0:1,
   startSerial:4,spectatorTimeline:true,seats:[{clientId:'host_1234',name:'A',loadout:0,ready:true},{clientId:'peer_1234',name:'B',loadout:1,ready:true}],spectators:[]};
  await React.act(async()=>{socket.open();socket.message({type:'state',roomDirectory:fixture.roomDirectory,room});socket.message({type:'spectator-start',serial:4,room});});
  let previousEpoch=null,previousDocument=null,initialNavigations,initialReads;
  for(let attempt=0;attempt<3;++attempt){
   const fullscreenRequests = f.order.filter(value=>value==='fullscreen-enter').length;
   if(attempt)await React.act(async()=>{void session.room.service.launch();});
   await until(()=>f.outbound.filter(m=>m.command==='launch').length===attempt+1||session.startupError.getSnapshot().open,'spectator launch acknowledged',15_000);
   assert.equal(session.startupError.getSnapshot().open,false,session.startupError.getSnapshot().detail);
   const current=session.getRuntime().getSnapshot();
   if(attempt){assert.equal(current.epoch,previousEpoch);assert.equal(f.native.document,previousDocument);}
   else{initialNavigations=f.navigations.length;initialReads=f.dataReads.length;}
   assert.equal(f.native.options.netplaySpectator,true);
   assert.equal(f.order.filter(value=>value==='fullscreen-enter').length,fullscreenRequests,'spectating never requests fullscreen automatically');
   assert.equal(node('#player').classList.contains('room-workspace'),true,'the running spectator remains in the room player');
   assert.equal(node('.room-workspace-preparation .loading-activity').dataset.loadingContext, 'multiplayer');
   assert.equal(env.document.querySelector('#touchHud'),null,'spectating has no gameplay touch buttons');
   assert.equal(env.document.querySelector('#touchEscape'),null);
   assert.equal(env.document.querySelector('#touchHelpOpen'),null);
   const {firstFrame} = connectRoomRuntime(f.native, game, fixture, 'spectator');
   if(previousEpoch!==null){
    await React.act(async()=>f.native.emit('first-frame',{...firstFrame,launchSerial:f.native.launchSerial-1}));
    assert.equal(session.getRuntime().getSnapshot().firstFrame,false,'a previous launch cannot uncover the retained Runtime');
   }
   if (firstFrame.th128RoomPath) {
    await React.act(async()=>f.native.emit('first-frame',{th128RoomPath:'relay'}));
    assert.equal(session.getRuntime().getSnapshot().firstFrame,false,'a player connection cannot admit a spectator');
   } else await React.act(async()=>f.native.emit('first-frame', firstFrame));
   if(game!=='th09'){
    const presentsDuringCatchUp=game==='th14'||game==='th075';
    const playback={version:1,run:'run_4',revision:1,min:0,position:presentsDuringCatchUp?0:30,received:1200,edge:1190,target:900,paused:false,seeking:true,following:false,ended:false,nodes:[]};
    await React.act(async()=>f.native.emit('runtime-info',{spectatorPlayback:playback}));
    assert.notEqual(session.getSnapshot().roomLaunchStage,null,'initial accelerated reconstruction remains covered');
    await React.act(async()=>f.native.emit('runtime-info',{spectatorPlayback:{...playback,revision:2,position:900,
     seeking:presentsDuringCatchUp,following:game==='th075'}}));
   }
   if (firstFrame.th128RoomPath) {
    assert.notEqual(session.getSnapshot().roomLaunchStage, null, 'playback progress cannot stand in for the first frame');
    await React.act(async () => f.native.emit('first-frame', firstFrame));
   }
   await until(()=>session.getSnapshot().roomLaunchStage===null,'current first frame and receiver settle the loading cover');
   assert.equal(node('.room-workspace-preparation').hidden,true,'the cover exposes the running spectator picture');
   assert.equal(f.fullscreen,null,'the spectator picture is exposed before fullscreen');
   if(game==='th14'&&attempt===0){
    const playback={version:1,run:'run_4',revision:3,min:0,position:900,received:1800,edge:1710,target:900,
     paused:false,seeking:false,following:true,ended:false,nodes:[{id:1,kind:'stage',frame:0,stage:1,bossSlots:0},
      {id:2,kind:'stage',frame:1000,stage:2,bossSlots:0},{id:3,kind:'boss',frame:1300,stage:2,bossSlots:1}]};
    const report=async(fields)=>React.act(async()=>f.native.emit('runtime-info',{spectatorPlayback:{...playback,...fields}}));
    await report({});
    const seek=node('#cooperativeSpectatorSeek');
    assert.equal(seek.min,'0');assert.equal(seek.max,'999');
    await report({revision:4,position:1000});
    assert.equal(seek.min,'1000');assert.equal(seek.max,'1710');
    assert.equal(node('#cooperativeSpectatorCurrentTime').textContent,'0:00');
    await React.act(async()=>{
     seek.value='1000';seek.dispatchEvent(new env.window.Event('change',{bubbles:true}));
    });
    const action=f.outbound.findLast(message=>message.command==='spectator-playback');
    assert.equal(action?.frame,1000);assert.equal(action?.action,'seek');
    await report({revision:5,position:250,target:1000,seeking:true,following:false});
    assert.equal(seek.min,'1000');assert.equal(seek.value,'1000');
    await report({revision:6,position:1420,target:1420});
    assert.equal(node('#cooperativeSpectatorCurrentTime').textContent,'0:07');
   }
   if(game==='th075'&&attempt===0){
    assert.equal(env.document.querySelector('.room-workspace-score'),null,'old Relay snapshots do not manufacture a score');
    const stats=[{wins:2,losses:1,minutes:3},{wins:1,losses:2,minutes:3}];
    await React.act(async()=>socket.message({type:'state',room:{...room,seats:room.seats.map((seat,index)=>({...seat,stats:stats[index]}))}}));
    assert.equal(node('.room-workspace-score').textContent.trim(),'2 : 1');
    assert.equal(node('.spectator-score-value').textContent,'<2 : 1>');
   }
   if(game!=='th09'){
    const playback=node('.room-workspace-playback'),lounge=node('.room-workspace-spectators');
    assert.ok(playback.contains(node('#cooperativeSpectatorTimeline')),'embedded controls retain the shared spectator timeline');
    if(!env.window.matchMedia('(max-width:760px)').matches){
     assert.equal(playback.closest('.room-workspace-column'),lounge.parentElement,'desktop playback shares the chat and spectator column');
     assert.ok(playback.compareDocumentPosition(lounge)&env.window.Node.DOCUMENT_POSITION_FOLLOWING,'playback precedes the spectator lounge in keyboard order');
    }
    assert.equal(node('#cooperativeSpectatorDetails').hidden,false);
   }
   const frame=node('#gameFrame'),returns=f.outbound.filter(m=>m.command==='return-room').length;
   const route=f.router.state.location;
   const orientationRequests=locks.length;
   await click('.room-workspace-fullscreen');
   assert.equal(f.fullscreen,node('#player'));
   if(androidEdge) assert.deepEqual(locks.slice(orientationRequests),['landscape'],'Android Edge requests landscape on playback fullscreen entry');
   else assert.ok(!locks.slice(orientationRequests).includes('landscape'),'other browsers keep their original fullscreen orientation');
   assert.equal(node('#player').classList.contains('room-workspace'),false);
   assert.equal(env.document.querySelector('#mpRoomView'),null,'fullscreen never renders a room page over the game');
   assert.equal(env.document.querySelector('#touchHud'),null,'spectator fullscreen never mounts gameplay buttons');
   assert.equal(env.document.querySelector('#touchEscape'),null);
   assert.ok(node('#playbackExit'));
   if(game!=='th09'){
    assert.ok(node('#cooperativeSpectatorTimeline'),'normal spectator timeline remains available in fullscreen');
    assert.equal(node('#cooperativeSpectatorDetails').hidden,mobileDevice,'mobile fullscreen keeps the existing compact timeline');
    if(mobileDevice){
     await click('#cooperativeSpectatorTimeline .spectator-toggle');
     assert.equal(node('#cooperativeSpectatorDetails').hidden,false,'compact controls can still be expanded');
     await click('#cooperativeSpectatorTimeline .spectator-toggle');
    }
    if(game==='th075'&&attempt===0)assert.equal(node('.spectator-score-value').textContent,'<2 : 1>');
   }
   if(mobileDevice){
    assert.equal(node('#orientationToggle').hidden,false);
    const target=(env.window.visualViewport?.height||env.window.innerHeight)>(env.window.visualViewport?.width||env.window.innerWidth)?'landscape':'portrait';
    await click('#orientationToggle');assert.ok(locks.includes(target),'spectators use the normal orientation port');
   }
   if(attempt===1)await React.act(async()=>f.router.navigate(-1));
   else await React.act(async()=>env.document.exitFullscreen());
   await until(()=>!f.router.state.location.state?.launcherRoomFullscreen,'fullscreen history layer dismissed');
   assert.equal(node('#player').classList.contains('room-workspace'),true,'system fullscreen exit restores the room');
   assert.equal(node('#gameFrame'),frame);
   assert.equal(f.router.state.location.pathname+f.router.state.location.search,route.pathname+route.search,'Back dismisses only fullscreen presentation');
   assert.equal(session.getRuntime().getSnapshot().launched,true);
   assert.equal(f.outbound.filter(m=>m.command==='return-room').length,returns,'leaving fullscreen does not exit spectating');
   assert.equal(f.navigations.length,initialNavigations);assert.equal(f.dataReads.length,initialReads);
   await click('.room-workspace-fullscreen');
   previousEpoch=current.epoch;previousDocument=f.native.document;
   if(attempt===2)await React.act(async()=>f.native.emit('room-menu',{launchSerial:f.native.launchSerial}));
   else await click('#playbackExit');
   await until(()=>!session.getSnapshot().playerOpen&&!session.getRuntime().getSnapshot().launched,'spectator returns to the native room title');
   assert.equal(node('#player').classList.contains('room-workspace'),true);
   assert.equal(session.getRuntime().getSnapshot().phase,'prepared');assert.equal(session.getRuntime().getSnapshot().roomPreview,true);
   assert.equal(f.native.document,previousDocument);assert.equal(socket.closes.length,0);
   assert.equal(f.navigations.length,initialNavigations);assert.equal(f.dataReads.length,initialReads);
   assert.equal(f.outbound.filter(m=>m.command==='return-room').length,Math.min(attempt+1,2));
   assert.equal(f.outbound.filter(m=>m.command==='launch').length,attempt+1,'returning to the room never auto-launches the prepared spectator');
   assert.equal(session.room.service.getSnapshot().room.code,'1234');
   if(game==='th09'&&attempt===0){
    await React.act(async()=>assert.equal(await session.requestRuntimeClose(),true));
    assert.equal(session.getRuntime().getSnapshot().phase,'prepared','a repeated close keeps the already returned room title');
    assert.equal(session.getRuntime().getSnapshot().epoch,previousEpoch);assert.equal(f.native.document,previousDocument);
    assert.equal(f.navigations.length,initialNavigations);assert.equal(f.dataReads.length,initialReads);
   }
  }
 });
}

async function assertTh09TouchActions(outbound){
 const send=(id,type)=>React.act(async()=>node(id).dispatchEvent(new env.window.PointerEvent(type,{bubbles:true,cancelable:true,pointerType:'touch',pointerId:7})));
 for(const id of ['#touchFire','#touchFocus']){
  await send(id,'pointerdown');assert.equal(node(id).getAttribute('aria-pressed'),'true');
  await send(id,'pointerup');assert.equal(node(id).getAttribute('aria-pressed'),'false');
 }
 const bombSerial=()=>outbound.findLast(message=>message.command==='touch-controls')?.bombSerial??0;
 const before=bombSerial();await send('#touchBomb','pointerdown');assert.equal(bombSerial(),before+1);
}

for (const game of ['th06','th03','th09']) for (const mobileDevice of [false,true]) for (const nativeFullscreen of [true,false]) test(`actual BrowserLauncher: ${game} ${mobileDevice?'mobile':'desktop'} player fullscreen returns to the live room picture (${nativeFullscreen?'browser fullscreen':'blocked then retried'})`,async t=>{
 const competition = game === 'th03' ? await import('../../../services/relay/src/competition-room-stats.mjs') : null;
 const request=env.window.HTMLElement.prototype.requestFullscreen;
 t.onTestFinished(()=>{env.window.HTMLElement.prototype.requestFullscreen=request;});
 if(!nativeFullscreen)env.window.HTMLElement.prototype.requestFullscreen=async()=>{throw new env.window.DOMException('Fullscreen unavailable','NotSupportedError');};
 const agent=env.window.navigator.userAgent;t.onTestFinished(()=>Object.defineProperty(env.window.navigator,'userAgent',{configurable:true,value:agent}));
 Object.defineProperty(env.window.navigator,'userAgent',{configurable:true,value:mobileDevice?'Mozilla/5.0 Android Mobile':'Mozilla/5.0 Desktop'});
 const product=game+'mp',host=developmentAcquisitionHost([game]);host.shared.netplayRelay='wss://relay.invalid/socket';
 const tabletTouch=['th03','th09'].includes(game)&&mobileDevice;
 const f=await mountSyncedRoom({initial:`/?game=${product}&mpRoom=1234`,host,seedPackages:[game],touchDevice:tabletTouch,mobileDevice,seedStorage(storage){
  storage.values.set(api.gamePreferenceStorageKey(product),JSON.stringify({music:'none',options:{touchEnabled:true,thpracEnabled:false}}));
 }});
 const session=api.getTestSession();await until(()=>session.room.service.getSnapshot().preparation?.status==='ready','native room title prepared',15_000);
 const socket=f.sockets[0],localId=new URL(socket.url).searchParams.get('lobby');
 const room={code:'1234',playerCount:2,difficulty:1,phase:'running',inputDelay:0,adonisMode:0,predictionLimit:8,startSerial:2,
  seats:[{clientId:localId,name:'A',loadout:0,ready:true},{clientId:'peer12345',name:'B',loadout:game==='th03'?0:1,ready:true}],spectators:[]};
 const frame=node('#gameFrame'),epoch=session.getRuntime().getSnapshot().epoch,reads=f.dataReads.length,navigations=f.navigations.length;
 await React.act(async()=>{socket.message({type:'start',serial:2,roomDirectory:{version:1,restartVote:true},room:{...room,restartAvailable:true}});});
 await until(()=>node('#decisionDialog').open||session.getRuntime().getSnapshot().launched,'room launch music choice');
 if(node('#decisionDialog').open)await click('#decisionConfirm');
 await until(()=>session.getRuntime().getSnapshot().launched,'room player launched',15_000);
 if(mobileDevice){
  assert.equal(node('#player').classList.contains('room-workspace'),false,'mobile synchronized start opens the game presentation');
  assert.equal(env.document.querySelector('#mpRoomView'),null,'native loading never brings back the retired room renderer');
  assert.equal(node('#player').classList.contains('mp-room-launch-cover'),false);
 }
 f.native.Module={eaglerOptions:{netplayMode:'lan'}};
 f.native.__eaglerNetplayTransport='relay';
 f.native[api.multiplayerConfigForProduct(product).peerTransportGlobal]={peers:new Map(),relay:{readyState:1}};
 await React.act(async()=>f.native.emit('first-frame'));
 await until(()=>session.getSnapshot().roomLaunchStage===null,'player first frame and gameplay path settled');
 if(mobileDevice){
  const before=f.outbound.findLast(message=>message.command==='touch-controls')?.escapeSerial??0;
  await React.act(async()=>node('#touchEscape').dispatchEvent(new env.window.PointerEvent('pointerdown',{bubbles:true,cancelable:true,pointerType:'touch',pointerId:7})));
  if(game==='th06'){
   assert.ok(env.document.querySelector('.room-pause-menu'),'cooperative touch Escape offers the restart vote');
   await React.act(async()=>env.document.querySelector('.room-pause-menu button').click());
  }else{
   assert.equal(env.document.querySelector('.room-pause-menu'),null,'versus touch Escape reaches the native pause menu');
   assert.equal(f.outbound.findLast(message=>message.command==='touch-controls')?.escapeSerial,before+1);
   assert.equal(session.room.service.getSnapshot().room.restartAvailable,false);
  }
 }
 assert.ok(f.fullscreen === (nativeFullscreen ? node('#player') : null), 'Start fullscreen state: ' + JSON.stringify({element: f.fullscreen?.id, classes: node('#player').className, expanded: session.getSnapshot().roomPlayerExpanded, events: f.order.filter(event => event.startsWith('fullscreen'))}));
 assert.equal(node('#fullscreenToggle').dataset.fullscreen,String(nativeFullscreen),'the fullscreen button reports the native browser state');
 if(!nativeFullscreen){
  env.window.HTMLElement.prototype.requestFullscreen=request;
  await click('#fullscreenToggle');
  assert.ok(f.fullscreen === node('#player'),'one manual click retries a blocked automatic request');
  assert.ok(node('#gameFrame') === frame, 'The existing game frame stays mounted');assert.equal(f.navigations.length,navigations);assert.equal(f.dataReads.length,reads);
 }
 if(competition){
  const {bindDuel, acceptMatchStats, playerStats} = competition;
  const relayRoom={id:'th03mp-1234',lobby:room},run={lobbyClientIds:[localId,'peer12345']};bindDuel(relayRoom,run);
  await React.act(async()=>f.native.emit('runtime-info',{match:{version:1,game:'th03',start:120,frames:300,winner:0,characters:[0,1]}}));
  const report=socket.sent.findLast(message=>message.type==='competition-match');assert.ok(report,'BrowserSession forwards the confirmed result');
  assert.equal(acceptMatchStats(relayRoom,run,localId,report),true);
  await React.act(async()=>socket.message({type:'state',room:{...room,seats:room.seats.map(seat=>({...seat,stats:playerStats(relayRoom,seat.clientId)}))}}));
  assert.equal(session.room.service.getSnapshot().room.seats[0].stats.wins,1);
  assert.equal(session.room.service.getSnapshot().room.seats[1].stats.losses,1);
 }
 if(f.fullscreen)await React.act(async()=>env.document.exitFullscreen());
 else if(session.getSnapshot().roomPlayerExpanded)await React.act(async()=>session.togglePlayerFullscreen());
 assert.equal(node('#player').classList.contains('room-workspace'),true);
 assert.equal(node('.room-workspace-preparation').hidden,true);
 assert.ok(!env.document.querySelector('#fullscreenToggle'), 'The room picture uses the room fullscreen action');
 assert.ok(node('.room-workspace-fullscreen'));
 assert.equal(node('#player').dataset.roomTouch, tabletTouch ? game : undefined);
 if(tabletTouch){
  assert.equal(node('#player').classList.contains('touch-enabled'),true,'the live touch preference survives the Player class change');
  if(game==='th09')await assertTh09TouchActions(f.outbound);
 }
 assert.equal(frame.hasAttribute('inert'),false,'embedded Runtime stays active for native spectator initialization');
 assert.equal(frame.tabIndex,-1);
 assert.equal(frame.contentDocument.dispatchEvent(new env.window.KeyboardEvent('keyup',{code:'KeyZ',bubbles:true,cancelable:true})),true,'embedded Runtime can still clear synthetic keyboard transitions');
 for(let cycle=0;cycle<2;cycle++){
  if(!nativeFullscreen)env.window.HTMLElement.prototype.requestFullscreen=async()=>{throw new env.window.DOMException('Fullscreen unavailable','NotSupportedError');};
  await click('.room-workspace-fullscreen');
  assert.ok(f.fullscreen === (nativeFullscreen ? node('#player') : null), 'Manual fullscreen state matches browser support');assert.equal(frame.hasAttribute('inert'),false);
  assert.equal(frame.contentDocument.dispatchEvent(new env.window.KeyboardEvent('keydown',{code:'KeyZ',bubbles:true,cancelable:true})),true,'fullscreen releases the embedded input gate');
  assert.equal(node('#player').classList.contains('room-workspace'),false,'the expanded game keeps its normal controls available');
  assert.equal(env.document.querySelector('#mpRoomView'),null);
  assert.equal(node('#fullscreenToggle').dataset.fullscreen,String(nativeFullscreen));
  assert.ok(node('#touchHud'));assert.ok(node('#touchEscape'));assert.ok(node('#fullscreenToggle'));
  assert.equal(env.document.querySelector('#playbackExit'),null,'players get gameplay rather than spectator actions');
  if(!nativeFullscreen){
   env.window.HTMLElement.prototype.requestFullscreen=request;
   await click('#fullscreenToggle');
   assert.ok(f.fullscreen === node('#player'),'blocked manual entry can also retry without collapsing the game');
  }
  await click('#fullscreenToggle');
  assert.ok(f.fullscreen === null, 'Native fullscreen has exited');assert.equal(node('#player').classList.contains('room-workspace'),true);
  assert.ok(!env.document.querySelector('#fullscreenToggle'));
  assert.ok(node('.room-workspace-fullscreen'));
  assert.ok(node('#gameFrame') === frame, 'The existing game frame stays mounted');
  assert.equal(session.getRuntime().getSnapshot().epoch,epoch);assert.equal(session.getRuntime().getSnapshot().launched,true);
  assert.equal(f.navigations.length,navigations);assert.equal(f.dataReads.length,reads);
  assert.equal(f.outbound.filter(m=>m.command==='return-room').length,0);
 }
 if (!nativeFullscreen) {
  env.window.HTMLElement.prototype.requestFullscreen = async () => {
   throw new env.window.DOMException('Fullscreen unavailable', 'NotSupportedError');
  };
  await click('.room-workspace-fullscreen');
  assert.equal(node('#player').classList.contains('room-workspace'), false);
  assert.ok(f.fullscreen === null, 'The match is playable in the viewport');
  await until(() => Boolean(f.router.state.location.state?.launcherRoomFullscreen), 'the viewport owns one Back entry');
  await React.act(async () => {await f.router.navigate(-1);});
  await until(() => !f.router.state.location.state?.launcherRoomFullscreen, 'Back returns to the room');
  assert.equal(node('#player').classList.contains('room-workspace'), true);
  assert.ok(node('#gameFrame') === frame, 'Back retains the running game');
  assert.equal(session.getRuntime().getSnapshot().epoch, epoch);
  assert.equal(f.outbound.filter(m => m.command === 'return-room').length, 0);
 }
});

test('TH09 solo keeps tablet touch controls and the same game frame after fullscreen exit',async()=>{
 const f=await mountBrowser({initial:'/?game=th09',host:developmentAcquisitionHost(['th09']),seedPackages:['th09'],
  mobileDevice:true,touchDevice:true,seedStorage(storage){
   storage.values.set(api.gamePreferenceStorageKey('th09'),JSON.stringify({music:'none',options:{touchEnabled:true,touchFocusMode:'hold-button'}}));
  }});
 const session=api.getTestSession();
 await until(()=>node('#launchText').textContent===api.translate(session.getSnapshot().locale,'action.start')&&!node('#launch').disabled,'installed TH09 is ready to start');
 await click('#launch');
 if(node('#decisionDialog').open)await click('#decisionConfirm');
 await until(()=>session.getRuntime().getSnapshot().launched,'TH09 solo launched',15_000);
 assert.equal(f.fullscreen,node('#player'));
 const frame=node('#gameFrame'),epoch=session.getRuntime().getSnapshot().epoch;
 await React.act(async()=>env.document.exitFullscreen());
 assert.ok(node('#player').classList.contains('touch-enabled'));
 assert.equal(node('#player').hasAttribute('data-room-touch'),false);
 for(const id of ['#touchFire','#touchBomb','#touchFocus'])assert.equal(node(id).hidden,false);
 await assertTh09TouchActions(f.outbound);
 assert.equal(node('#gameFrame'),frame);
 assert.equal(session.getRuntime().getSnapshot().epoch,epoch);
});

for (const device of [
  {name: 'iPhone PWA', agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15', standalone: 'navigator'},
  {name: 'iPad PWA with desktop user agent', agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15', standalone: 'media'},
  {name: 'iPhone Safari without element fullscreen', agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15'},
  {name: 'iPad Safari rejecting fullscreen after system exit', agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15', nativeExit: true},
]) test(`Apple room fullscreen on ${device.name} keeps the same running multiplayer game`, async t => {
  const {navigator, HTMLElement, matchMedia} = env.window;
  const agent = Object.getOwnPropertyDescriptor(navigator, 'userAgent');
  const requestFullscreen = HTMLElement.prototype.requestFullscreen;
  let fullscreenRequests = 0;
  t.onTestFinished(() => {
    if (agent) Object.defineProperty(navigator, 'userAgent', agent); else delete navigator.userAgent;
    delete navigator.standalone;
    env.window.matchMedia = matchMedia;
    HTMLElement.prototype.requestFullscreen = requestFullscreen;
  });
  Object.defineProperty(navigator, 'userAgent', {configurable: true, value: device.agent});
  if (device.standalone === 'navigator') Object.defineProperty(navigator, 'standalone', {configurable: true, value: true});
  if (device.standalone === 'media') env.window.matchMedia = query => query === '(display-mode: standalone)'
    ? {...matchMedia(query), matches: true}
    : matchMedia(query);
  HTMLElement.prototype.requestFullscreen = undefined;
  if (device.nativeExit || device.standalone === 'media') {
    HTMLElement.prototype.requestFullscreen = async function (options) {
      fullscreenRequests++;
      if (device.nativeExit && fullscreenRequests === 1) return requestFullscreen.call(this, options);
      throw new env.window.DOMException('Fullscreen unavailable', 'NotSupportedError');
    };
  }

  const host = developmentAcquisitionHost(['th06']);
  host.shared.netplayRelay = 'wss://relay.invalid/socket';
  const invite = api.encodeRoomInvite({g: 'th06mp', r: '1234', f: true, a: 'join'});
  const f = await mountSyncedRoom({initial: '/?j=' + invite, host, seedPackages: ['th06'], touchDevice: true, actualHistory: true, seedStorage(storage) {
    const settings = JSON.stringify({music: 'none', options: {touchEnabled: true, thpracEnabled: false}});
    for (const product of ['th06', 'th06mp']) storage.values.set(api.gamePreferenceStorageKey(product), settings);
  }});
  const session = api.getTestSession();
  await until(() => session.room.service.getSnapshot().preparation?.status === 'ready', 'native room title prepared', 15_000);
  const socket = f.sockets[0];
  const localId = new URL(socket.url).searchParams.get('lobby');
  const room = {code: '1234', playerCount: 2, difficulty: 1, phase: 'running', inputDelay: 0, predictionLimit: 8, startSerial: 2,
    seats: [{clientId: localId, name: 'A', loadout: 0, ready: true}, {clientId: 'peer', name: 'B', loadout: 1, ready: true}], spectators: []};
  const frame = node('#gameFrame');
  const epoch = session.getRuntime().getSnapshot().epoch;
  await React.act(async () => {socket.message({type: 'state', room}); socket.message({type: 'start', serial: 2, room});});
  await until(() => node('#decisionDialog').open || session.getRuntime().getSnapshot().launched, 'room launch music choice');
  if (node('#decisionDialog').open) await click('#decisionConfirm');
  await until(() => session.getRuntime().getSnapshot().launched, 'room player launched', 15_000);
  f.native.Module = {eaglerOptions: {netplayMode: 'lan'}};
  f.native.__eaglerNetplayTransport = 'relay';
  f.native[api.multiplayerConfigForProduct('th06mp').peerTransportGlobal] = {peers: new Map(), relay: {readyState: 1}};
  await React.act(async () => f.native.emit('first-frame'));
  await until(() => session.getSnapshot().roomLaunchStage === null, 'room first frame and gameplay path settled');

  const assertExpanded = () => {
    assert.ok(node('#player').classList.contains('open'));
    assert.equal(node('#player').classList.contains('room-workspace'), false);
    assert.equal(node('#fullscreenToggle').dataset.fullscreen, 'true');
    assert.ok(node('#touchHud'));
    assert.ok(node('#touchEscape'));
    assert.equal(frame.tabIndex, 0);
  };
  assertExpanded();
  const ownsFullscreenEntry = () => Boolean(f.router.state.location.state?.launcherRoomFullscreen);
  await until(ownsFullscreenEntry, 'match start adds the fullscreen history entry');
  if (device.nativeExit) {
    assert.equal(f.fullscreen, node('#player'));
    await React.act(async () => env.document.exitFullscreen());
  } else {
    assert.equal(f.fullscreen, null);
    await React.act(async () => env.document.dispatchEvent(new env.window.Event('webkitfullscreenchange')));
    assertExpanded();
    await click('#fullscreenToggle');
  }
  await until(() => !ownsFullscreenEntry(), 'leaving fullscreen settles room navigation');
  assert.ok(node('#player').classList.contains('room-workspace'));
  assert.equal(frame.tabIndex, -1);
  await click('.room-workspace-fullscreen');
  assertExpanded();
  assert.equal(f.fullscreen, null, 'the room remains fullscreen in the page when WebKit cannot enter native fullscreen');
  await until(ownsFullscreenEntry, 'manual fullscreen adds its own history entry');
  await browserBack();
  await until(() => node('#player').classList.contains('room-workspace'), 'Back returns to the live room');
  await until(() => !ownsFullscreenEntry(), 'Back removes the fullscreen history entry');
  await click('.room-workspace-fullscreen');
  assertExpanded();
  await click('#fullscreenToggle');
  await until(() => !ownsFullscreenEntry(), 'the fullscreen button exits the second entry');
  assert.ok(node('#player').classList.contains('room-workspace'));
  assert.equal(node('#gameFrame'), frame);
  assert.equal(session.getRuntime().getSnapshot().epoch, epoch);
  assert.equal(session.getRuntime().getSnapshot().launched, true);
  assert.equal(f.outbound.filter(m => m.command === 'return-room').length, 0);
  assert.equal(fullscreenRequests, device.nativeExit ? 3 : 0);
});

for(const presented of [true,false])test(`room ready requires native game menu presentation (${presented?'presented':'rejected'})`,async()=>{
 const host=developmentAcquisitionHost(['th09']);host.shared.netplayRelay='wss://relay.invalid/socket';
 const invite=api.encodeRoomInvite({g:'th09mp',r:'1234',f:true,a:'join',s:true});
 const f=await mountSyncedRoom({initial:'/?j='+invite+'&lang=en',host,autoReady:false,seedPackages:['th09']});
 const session=api.getTestSession();
 await until(()=>!!f.native?.envelope,'native program loading',15_000);f.holdRoomPreview=true;
 await React.act(async()=>f.native.emit('ready',{roomPreview:true}));
 await until(()=>!!f.pendingRoomPreview,'resources configured and native menu starting');
 assert.equal(session.getRuntime().getSnapshot().ready,true);assert.equal(session.getRuntime().getSnapshot().roomPreview===true,false);
 assert.notEqual(session.room.service.getSnapshot().preparation?.status,'ready');
 assert.doesNotMatch(node('#playerStatus').textContent,/^(Ready|Running)$/);
 assert.notEqual(node('#mpRoomResourceLabel').textContent,'Game loaded');
 await React.act(async()=>f.native.respond(f.pendingRoomPreview,{presented}));
 await until(()=>session.room.service.getSnapshot().preparation?.status===(presented?'ready':'failed'),'native game menu result settled');
 assert.equal(session.getRuntime().getSnapshot().roomPreview===true,presented);
 if(presented)assert.equal(node('#playerStatus').textContent,'Ready');
 else assert.notEqual(node('#mpRoomResourceLabel').textContent,'Game loaded');
});

test('a prepared TH09 room shows reconnection until the new roster restores Ready', async () => {
  const f = await mountSyncedRoom({initial: '/?game=th09mp&mpRoom=1234', ...mountedRoomFixture('th09'), autoReady: false});
  const session = api.getTestSession(), socket = f.sockets[0];
  const clientId = new URL(socket.url).searchParams.get('lobby');
  const room = {code: '1234', playerCount: 2, difficulty: 1, phase: 'lobby', startSerial: 0,
    seats: [{clientId, name: 'A', loadout: 0}, null], spectators: []};
  await React.act(async () => socket.message({type: 'state', room}));
  await until(() => !!f.native?.envelope, 'native program loading', 15_000);
  await React.act(async () => f.native.emit('ready', {roomPreview: true}));
  await until(() => node('#decisionDialog').open || session.getRuntime().getSnapshot().roomPreview, 'preview music choice');
  if (node('#decisionDialog').open) await click('#decisionConfirm');
  await until(() => session.getRuntime().getSnapshot().roomPreview && !node('#mpReady').disabled,
    'loaded title and confirmed seat', 15_000);
  const frame = node('#gameFrame'), status = node('.room-workspace-preparation');
  const text = key => api.translate(session.getSnapshot().locale, key);
  assert.equal(status.hidden, true);

  await React.act(async () => socket.close(1006));
  assert.equal(node('#mpReady').disabled, true);
  assert.equal(status.hidden, false);
  assert.ok(node('#mpRoomConnection').textContent.includes(text('multiplayer.reconnecting')));
  await until(() => f.sockets.length === 2, 'automatic lobby retry', 15_000);
  const next = f.sockets[1];
  await React.act(async () => next.open());
  assert.equal(node('#mpReady').disabled, true);
  assert.equal(status.hidden, false);
  assert.equal(node('#mpRoomConnection').textContent, text('multiplayer.syncingMembers'));
  await React.act(async () => next.message({type: 'state', room}));
  assert.equal(status.hidden, true);
  assert.equal(node('#gameFrame'), frame);
  assert.equal(node('#mpReady').disabled, false);
  await click('#mpReady');
  await until(() => next.sent.some(m => m.type === 'set-ready' && m.ready), 'Ready after reconnection');
});

test('creating a room keeps loading visible until the initial roster sync even when resources are ready',async()=>{
 const host=developmentAcquisitionHost(['th09']);host.shared.netplayRelay='wss://relay.invalid/socket';
 const invite=api.encodeRoomInvite({g:'th09mp',r:'1234',f:true,a:'create'});
 const f=await mountBrowser({initial:'/?j='+invite,host,autoReady:false,socketBoundary:true,seedPackages:['th09']});
 const session=api.getTestSession();
 await until(()=>!!f.native?.envelope,'native program loading',15_000);
 const loader=node('.room-workspace-preparation .loading-activity');
 assert.equal(loader.dataset.loadingContext,'multiplayer');
 assert.ok(loader.querySelector('[data-loading-scene]'));
 assert.ok(loader.querySelector('.loading-activity-tip span').textContent);
 f.holdRoomPreview=true;
 await React.act(async()=>f.native.emit('ready'));
 await until(()=>session.room.service.getSnapshot().preparation?.status==='ready','prepared without a title preview');
 assert.equal(session.getRuntime().getSnapshot().phase,'prepared');
 assert.equal(f.outbound.some(message=>message.command==='prepare-room'),false);
 assert.equal(node('.room-workspace-preparation .loading-activity'),loader);
 const waiting=session.room.service.getSnapshot().room;
 assert.equal(waiting.synced,false);
 assert.equal(node('#mpRoomConnection').textContent,api.translate(session.getSnapshot().locale,
  waiting.connection === 'reconnecting' ? 'multiplayer.reconnecting' : 'multiplayer.connectingRoom'));
 const socket=f.sockets.at(-1);
 await React.act(async()=>socket.open());
 assert.equal(node('#mpRoomConnection').textContent,api.translate(session.getSnapshot().locale,'multiplayer.syncingMembers'));
 await React.act(async()=>socket.message({type:'state',room:{
  code:'1234',playerCount:2,difficulty:1,phase:'lobby',inputDelay:0,startSerial:0,seats:[null,null],spectators:[],
 }}));
 assert.equal(session.room.service.getSnapshot().room.synced,true);
 assert.equal(loader.isConnected,false,'the initial room snapshot removes the animation');
});

test('ordinary game loading reports success only after its first frame',async()=>{
 const f=await mountBrowser({seedPackages: ['th06']}),session=api.getTestSession();
 const ready = api.translate(session.getSnapshot().locale,'runtime.readyStatus');
 await start();await until(()=>session.getRuntime().getSnapshot().launched,'game acknowledged launch');
 assert.equal(session.getRuntime().getSnapshot().firstFrame,false);
 assert.notEqual(node('#playerStatus').textContent,ready);
 const cover = node('#player .player-loading-cover');
 assert.equal(cover.hasAttribute('data-block-game-pointers'),false);
 assert.ok(cover.querySelector('[data-loading-scene]'));
 assert.ok([...cover.querySelectorAll('.loading-scene-portrait')].some(image=>image.getAttribute('src')));
 assert.ok(cover.querySelector('.loading-activity-tip span')?.textContent);
 await React.act(async()=>f.native.emit('first-frame'));
 assert.equal(session.getRuntime().getSnapshot().firstFrame,true);assert.equal(node('#playerStatus').textContent,ready);
 assert.equal(cover.isConnected,false,'the loader leaves when a real frame arrives');
});

async function openTh09TitleNetwork(initial = '/?game=th09',fixture){
 const host=fixture?.host??developmentAcquisitionHost(['th09']);host.shared.netplayRelay='wss://relay.invalid/socket';
 const f=await mountBrowser({initial,host,socketBoundary:true,directoryTransport:fixture?.directoryTransport,seedPackages:['th09'],fetchBoundary:fixture?.fetchBoundary,seedStorage(storage){
  for(const product of ['th09','th09mp'])storage.values.set(api.gamePreferenceStorageKey(product),JSON.stringify({music:'none'}));
 }});
 const session=api.getTestSession();
 await until(()=>node('#launchText').textContent===api.translate(session.getSnapshot().locale,'action.start')&&!node('#launch').disabled,'installed TH09 is ready to start');
 await click('#launch');
 await until(()=>node('#decisionDialog').open||session.getRuntime().getSnapshot().launched,'ordinary TH09 startup');
 if(node('#decisionDialog').open)await click('#decisionConfirm');
 await until(()=>session.getRuntime().getSnapshot().launched,'ordinary TH09 title launched');
 await React.act(async()=>{f.native.emit('first-frame');f.native.emit('network-request');});
 return {f,session};
}

test('TH09 title can open another room on the same single-player game after leaving',async()=>{
 const title='/ja.html?game=th09';
 const {f,session}=await openTh09TitleNetwork(title);
 const epoch=session.getRuntime().getSnapshot().epoch;
 const currentWriter=()=>JSON.parse(f.storage.getItem('eagler-cloud-sync-v1:lock:th09'))?.token;
 const writer=currentWriter();
 assert.ok(writer);
 await click('#th09NetworkCreate');
 await until(()=>session.room.service.getSnapshot().preparation?.status==='ready','title room resources ready',15_000);
 await click('#mpLeaveRoom');
 await until(()=>currentUrl()===title&&!session.room.service.getSnapshot().room,'back to the ordinary title');
 assert.deepEqual(f.outbound.filter(message=>message.command==='network-cancel').map(message=>message.epoch),[epoch]);
 await React.act(async()=>f.native.emit('network-request'));
 await click('#th09NetworkCreate');
 await until(()=>f.sockets.length===2,'second title room opened');
 assert.equal(session.getPlayerMode(),'singleplayer');
 await back();
 await until(()=>currentUrl()===title&&!session.room.service.getSnapshot().room,'Back resumes the title');
 assert.equal(session.getPlayerMode(),'singleplayer');
 assert.equal(session.getRuntime().getSnapshot().epoch,epoch);
 assert.equal(currentWriter(),writer,'the ordinary title still owns its save');
 assert.deepEqual(f.outbound.filter(message=>message.command==='network-cancel').map(message=>message.epoch),[epoch,epoch]);
});

async function joinTh09TitleRoom(f,session,roomDirectory) {
 await React.act(async()=>{
  session.titleNetwork.setCode('1234');session.titleNetwork.join();
 });
 await until(()=>f.sockets.length>0,'title room opened');
 const socket=f.sockets[0],localId=new URL(socket.url).searchParams.get('lobby');
 const room={code:'1234',playerCount:2,difficulty:1,phase:'lobby',inputDelay:0,adonisMode:0,predictionLimit:8,startSerial:0,
  seats:[{clientId:localId,name:'A',loadout:0,ready:false},{clientId:'peer',name:'B',loadout:1,ready:false}],spectators:[]};
 if(roomDirectory)Object.assign(room,{settingsVersion:1,roomInstance:'title_room'});
 await React.act(async()=>{socket.open();socket.message({type:'state',roomDirectory,room});});
 return {socket,room};
}

for (const [game, strictMode = false] of [['th08'], ['th09'], ['th10'], ['th10', true]])
test(game + ' explicit Leave during reconnect releases only the disconnected seat' + (strictMode ? ' under StrictMode' : ''), async () => {
  const title = game === 'th09', initial = title ? '/ja.html?game=th09' : '/?game=' + game + 'mp&mpRoom=1234';
  const f = title ? (await openTh09TitleNetwork(initial, {directoryTransport: true})).f :
    await mountBrowser({...mountedRoomFixture(game), initial, strictMode, socketBoundary: true, directoryTransport: true});
  const session = api.getTestSession(), service = session.room.service;
  const mine = {product: game + 'mp', code: '1234', recoveryToken: 'previous-seat'};
  const roomDirectory = {version: 1, recoveryToken: mine.recoveryToken};
  const writer = () => JSON.parse(f.storage.getItem('eagler-cloud-sync-v1:lock:th09'))?.token;
  const before = writer(), epoch = session.getRuntime()?.getSnapshot().epoch;
  if (title) await joinTh09TitleRoom(f, session, roomDirectory);
  else {
    await until(() => f.sockets.length === 1, 'direct room connection');
    const socket = f.sockets[0], clientId = new URL(socket.url).searchParams.get('lobby');
    const room = {code: mine.code, roomInstance: 'current_room', settingsVersion: 1, startSerial: 0,
      playerCount: 2, difficulty: 1, phase: 'lobby', seats: [{clientId, loadout: 0, name: 'A'}, null], spectators: []};
    await React.act(async () => {
      socket.open();
      socket.message({type: 'state', roomDirectory, room: {...room, seats: [null, null]}});
      socket.message({type: 'state', room});
    });
  }
  await until(() => service.getSnapshot().preparation?.status === 'ready', 'waiting room prepared', 15_000);
  assert.equal(service.getSnapshot().seat, 0);
  assert.equal(JSON.stringify(service.getSnapshot()).includes(mine.recoveryToken), false);
  await React.act(async () => f.sockets[0].close(1006));
  assert.equal(service.getSnapshot().room.connection, 'reconnecting');
  await click('#mpLeaveRoom');
  await until(() => !service.getSnapshot().room, 'leave completed');
  if (title) {
    assert.equal(currentUrl(), initial);
    assert.equal(session.getRuntime().getSnapshot().epoch, epoch);
    assert.ok(before);
    assert.equal(writer(), before);
    assert.equal(session.directory.getSnapshot().initialized, false);
  } else await until(() => currentUrl().startsWith('/lobby.html') && f.sockets.length === 2, 'back to the directory');
  assert.equal(f.sockets.length, 2);
  const directorySocket = f.sockets[1];
  assert.equal(new URL(directorySocket.url).searchParams.get('directory'), '1');
  const frame = {type: 'directory', version: 1, rooms: [], membershipRecovery: true, mine};
  await React.act(async () => {
    directorySocket.open();
    directorySocket.message(frame);
    directorySocket.message(frame);
    directorySocket.message({...frame, mine: null});
  });
  assert.deepEqual(directorySocket.sent.filter(message => message.type === 'release-membership'),
    [{type: 'release-membership', recoveryToken: mine.recoveryToken}]);
  assert.equal(directorySocket.readyState, title ? 3 : 1);
  assert.equal(session.directory.getSnapshot().mine, null);
  assert.equal(session.directory.getSnapshot().recovering, null);
  assert.equal(f.sockets.length, 2);
});

test('TH09 another title room cancels an unanswered Leave even when the old directory replies late', async () => {
  const {f, session} = await openTh09TitleNetwork('/ja.html?game=th09', {directoryTransport: true});
  const mine = {product: 'th09mp', code: '1234', recoveryToken: 'old-seat'};
  const {socket} = await joinTh09TitleRoom(f, session, {version: 1, recoveryToken: mine.recoveryToken});
  await React.act(async () => socket.close(1006));
  await click('#mpLeaveRoom');
  const query = f.sockets[1];
  assert.equal(new URL(query.url).searchParams.get('directory'), '1');
  await React.act(async () => {query.open(); f.native.emit('network-request');});
  await click('#th09NetworkCreate');
  await until(() => f.sockets.length === 3, 'new title room opened');
  assert.equal(query.readyState, 3);
  await React.act(async () => query.message({type: 'directory', version: 1, rooms: [], membershipRecovery: true, mine}));
  assert.deepEqual(query.sent, []);
  assert.equal(f.sockets[2].readyState, 0);
  assert.equal(session.getPlayerMode(), 'singleplayer');
});

test('TH09 title checks old pages when creating a room before the first relay snapshot',async()=>{
 const {f,session}=await openTh09TitleNetwork('/en.html?game=th09');
 const title=f.native.document;
 await React.act(async()=>seedLegacyRuntime('th09',37));
 await click('#th09NetworkCreate');
 const prepared=()=>session.room.service.getSnapshot().preparation?.status;
 await until(()=>node('#decisionDialog').open||session.startupError.getSnapshot().open||prepared()==='ready',
  'the room owner can check old pages before connecting');
 assert.equal(session.startupError.getSnapshot().open,false,'a newly created room is still preparing');
 assert.equal(node('#decisionTitle').textContent,api.translate('en','cloudSave.legacyRoomTitle'));
 await click('#decisionCancel');
 await until(()=>prepared()==='cancelled','the host can stay on the ordinary title');
 assert.equal(f.native.document,title);
 await React.act(async()=>checkSoloWriterAvailability('th09',false));
});

test('TH09 title checks an older solo page before room readiness and keeps the title and chat on Stay',async()=>{
 const {f,session}=await openTh09TitleNetwork('/en.html?game=th09');
 const title=f.native.document;
 await React.act(async()=>seedLegacyRuntime('th09',33));
 const {socket}=await joinTh09TitleRoom(f,session);
 const prepared=()=>session.room.service.getSnapshot().preparation?.status;
 const warning=async()=>{
  await until(()=>node('#decisionDialog').open||prepared()==='ready','title handoff checks for an old solo page');
  assert.equal(node('#decisionTitle').textContent,api.translate('en','cloudSave.legacyRoomTitle'));
  assert.equal(node('#decisionConfirm').textContent,api.translate('en','cloudSave.legacyMigrationContinue'));
  assert.equal(node('#decisionCancel').textContent,api.translate('en','action.stayInGame'));
 };
 await warning();
 await click('#decisionCancel');
 await until(()=>prepared()==='cancelled','Stay keeps the ordinary title');
 assert.equal(f.native.document,title);
 assert.equal(session.getRuntime().getSnapshot().runtimeVariant,'normal');
 assert.equal(session.getRuntime().getSnapshot().launched,true);
 await React.act(async()=>checkSoloWriterAvailability('th09',false));
 assert.equal(socket.sent.some(m=>m.type==='set-ready'&&m.ready),false);
 await React.act(async()=>socket.message({type:'free-chat',room:'th09mp-1234',serial:0,
  messageId:51,authorId:'account-2',clientId:'peer',seat:1,name:'B',text:'still here'}));
 assert.equal(session.room.quickChat.getSnapshot().entries.at(-1)?.messageId,51);
 assert.ok(node('.mp-room-chat-log').textContent.includes('still here'));
 await click('#mpRoomResourceRetry');
 await warning();
 await click('#decisionConfirm');
 await until(()=>prepared()==='ready','title can prepare again after closing the old page');
 await click('#mpReady');
 await until(()=>socket.sent.some(m=>m.type==='set-ready'&&m.ready),'the same old lease is already confirmed');
 assert.equal(node('#decisionDialog').open,false);
 assert.equal(f.native.document,title);
 await React.act(async()=>checkSoloWriterAvailability('th09',false));
});

async function readyTh09TitleRoom(){
 const fixture=mountedRoomFixture('th09',true);
 const {f,session}=await openTh09TitleNetwork('/en.html?game=th09',fixture);
 const title=f.native.document;
 const {socket,room}=await joinTh09TitleRoom(f,session,{...fixture.roomDirectory,programCheck:true,runReturn:true});
 await until(()=>session.room.service.getSnapshot().preparation?.status==='ready','prepared versioned title room',15_000);
 await click('#mpReady');
 await until(()=>socket.sent.some(m=>m.type==='set-ready'&&m.ready&&m.programCheck),'prepared title has an agreement');
 const runtimeGeneration=fixture.runtimeGeneration;
 for(const seat of room.seats)Object.assign(seat,{ready:true,runtimeGeneration});
 await React.act(async()=>socket.message({type:'state',room}));
 const verify=async id=>{
  await React.act(async()=>socket.message({type:'verify-program',id,serial:1,runtimeGeneration,
    roomInstance:room.roomInstance,settingsVersion:room.settingsVersion}));
  const reply=()=>socket.sent.find(m=>m.type==='program-checked'&&m.id===id);
  await until(()=>reply()||node('#decisionDialog').open,'the room receives an immediate vote');
  assert.equal(node('#decisionDialog').open,false);
  return reply().ok;
 };
 return {f,session,title,socket,room,runtimeGeneration,verify};
}

function checkTitleSaveNotice(){
 assert.equal(node('#startupError').hidden,false);
 assert.ok(node('#startupErrorText').textContent.includes(api.translate('en','cloudSave.legacyRoomBlocked')));
}

test('TH09 title rejects a late old page at the shared program check without waiting for confirmation',async()=>{
 const {f,title,verify,socket,room}=await readyTh09TitleRoom();
 assert.equal(await verify('before'),true);
 await React.act(async()=>seedLegacyRuntime('th09',34));
 assert.equal(await verify('after'),false);
 const seats=room.seats.map(seat=>({...seat,ready:false}));
 await React.act(async()=>{
  socket.message({type:'state',room:{...room,seats}});
  socket.message({type:'error',code:'runtime-version',error:'Please ready up again'});
 });
 checkTitleSaveNotice();
 assert.equal(f.native.document,title);
 await React.act(async()=>checkSoloWriterAvailability('th09',false));
 await click('#startupErrorClose');
 const before=socket.sent.length;
 await click('#mpReady');
 await until(()=>node('#decisionDialog').open,'the next Ready reviews the newly arrived tab');
 assert.equal(node('#decisionTitle').textContent,api.translate('en','cloudSave.legacyRoomTitle'));
 assert.equal(socket.sent.slice(before).some(m=>m.type==='set-ready'&&m.ready),false);
 await click('#decisionConfirm');
 await until(()=>socket.sent.slice(before).some(m=>m.type==='set-ready'&&m.ready),'Ready after confirmation');
});

for(const [kind,roomDirectory] of [
 ['legacy relay',undefined],
 ['unversioned program',{version:1,programCheck:true,runReturn:true,runtimeVersions:true}],
])test('TH09 title blocks a late old page before a direct start with '+kind,async()=>{
 const {f,session}=await openTh09TitleNetwork('/en.html?game=th09');
 const title=f.native.document;
 const {socket,room}=await joinTh09TitleRoom(f,session,roomDirectory);
 await until(()=>session.room.service.getSnapshot().preparation?.status==='ready','prepared title room');
 await click('#mpReady');
 await until(()=>socket.sent.some(m=>m.type==='set-ready'&&m.ready),'the ordinary title is ready');
 await React.act(async()=>seedLegacyRuntime('th09',36));
 for(const seat of room.seats)seat.ready=true;
 const before=f.outbound.length;
 const starting={...room,phase:roomDirectory?'starting':'running',startSerial:1};
 await React.act(async()=>socket.message({type:'start',serial:1,room:starting}));
 await until(()=>session.startupError.getSnapshot().open||node('#decisionDialog').open||f.native.document!==title,
  'a blocked handoff is visible even without a program check');
 checkTitleSaveNotice();
 assert.equal(node('#decisionDialog').open,false);
 assert.equal(f.outbound.slice(before).some(m=>m.command==='sync'),false);
 assert.equal(f.native.document,title);
 assert.equal(session.getRuntime().getSnapshot().launched,true);
 assert.equal(session.getRuntime().getSnapshot().runtimeVariant,'normal');
 await until(()=>!session.room.service.getSnapshot().launchBusy,'the failed switch does not block room controls');
 if(roomDirectory)assert.equal(socket.sent.find(m=>m.type==='run-returned'&&m.serial===1)?.launchFailed,true);
 await click('#startupErrorClose');
 await click('#mpLeaveRoom');
 await until(()=>!session.room.service.getSnapshot().room,'a player can leave an older room still waiting for start');
 assert.equal(f.native.document,title);
 assert.equal(session.getRuntime().getSnapshot().launched,true);
 await React.act(async()=>checkSoloWriterAvailability('th09',false));
});

test('TH09 title keeps its writer and returns the room if an old page appears during the final sync',async()=>{
 const {f,session,title,socket,room,runtimeGeneration,verify}=await readyTh09TitleRoom();
 assert.equal(await verify('before'),true);
 f.syncMode='hold';
 const starting={...room,phase:'starting',startSerial:1,runtimeGeneration};
 await React.act(async()=>socket.message({type:'start',serial:1,room:starting}));
 await until(()=>node('#decisionDialog').open||f.pendingSync.length,'title handoff starts');
 if(node('#decisionDialog').open)await click('#decisionConfirm');
 await until(()=>f.pendingSync.length===1,'waiting on the last title sync');
 await React.act(async()=>seedLegacyRuntime('th09',35));
 f.syncMode='auto';
 await React.act(async()=>f.native.respond(f.pendingSync.shift()));
 const returned=()=>socket.sent.find(m=>m.type==='run-returned'&&m.serial===1);
 await until(()=>returned()||node('#decisionDialog').open||f.native.document!==title,'the room gets a failed start');
 assert.equal(returned()?.launchFailed,true);
 assert.equal(node('#decisionDialog').open,false);
 const seats=room.seats.map(seat=>({...seat,ready:false}));
 await React.act(async()=>socket.message({type:'state',room:{...room,seats,startSerial:1}}));
 await until(()=>!session.room.service.getSnapshot().launchBusy,'room returned');
 checkTitleSaveNotice();
 assert.equal(f.native.document,title);
 assert.equal(session.getRuntime().getSnapshot().runtimeVariant,'normal');
 assert.equal(session.getRuntime().getSnapshot().launched,true);
 await React.act(async()=>checkSoloWriterAvailability('th09',false));
});

async function checkRoomKeyboard(f, allowed) {
  const before = f.outbound.length;
  await React.act(async () => {
    for (const type of ['keydown', 'keyup'])
      env.window.dispatchEvent(new env.window.KeyboardEvent(type, {code: 'KeyZ', key: 'z', keyCode: 90, bubbles: true, cancelable: true}));
  });
  const input = f.outbound.slice(before).filter(message => message.command === 'keyboard');
  assert.deepEqual(input.map(message => [message.code, message.down]), allowed ? [['KeyZ', true], ['KeyZ', false]] : []);
}

test('TH09 native title room start keeps its loading cover until the gameplay path is ready',async()=>{
 const {f,session}=await openTh09TitleNetwork();
 const soloKey='eagler-cloud-sync-v1:lock:th09';
 const writer=JSON.parse(f.storage.getItem(soloKey))?.token;
 assert.ok(writer,'the ordinary title owns its save');
 const {socket,room}=await joinTh09TitleRoom(f,session,{version:1,runReturn:true});
 await until(()=>session.room.service.getSnapshot().preparation?.status==='ready','title room resources ready',15_000);
 room.seats[1].ready=true;
 await React.act(async()=>socket.message({type:'state',room}));
 const before=socket.sent.length;
 await click('#mpReady');
 await until(()=>socket.sent.slice(before).some(m=>m.type==='set-ready'&&m.ready),'host confirms Ready');
 assert.equal(socket.sent.slice(before).some(m=>m.type==='resources-changed'||m.type==='resource-progress'&&m.status!=='ready'),false,
  'rechecking the same title must leave the guest ready');
 room.seats[0].ready=true;
 f.syncMode='hold';
 await React.act(async()=>socket.message({type:'start',serial:2,room:{...room,phase:'running',startSerial:2}}));
 await until(()=>node('#decisionDialog').open||f.pendingSync.length===1,'title room starts swapping Runtime');
 if(node('#decisionDialog').open)await click('#decisionConfirm');
 await until(()=>f.pendingSync.length===1,'the ordinary title must save before handing off');
 assert.equal(JSON.parse(f.storage.getItem(soloKey))?.token,writer);
 f.syncMode='auto';
 await React.act(async()=>f.native.respond(f.pendingSync.shift()));
 await until(()=>session.getRuntime().getSnapshot().launched&&session.getRuntime().getSnapshot().runtimeVariant==='multiplayer','multiplayer Runtime launched');
 assert.equal(session.getSnapshot().roomLaunchStage,'runtime');
 assert.equal(session.getPlayerMode(),'multiplayer');
 assert.equal(f.storage.getItem(soloKey),null,'the retired title must not block a new solo tab');
 const cover=node('#player .player-loading-cover');
 assert.equal(cover.querySelector('.loading-activity').dataset.loadingContext,'multiplayer');
 assert.ok(cover.querySelector('[data-loading-scene]'));
 assert.equal(cover.dataset.blockGamePointers,'true','a tap cannot reach the native game during room startup');
 f.native.__eaglerRoomHud={active:true};
 await React.act(async()=>f.native.emit('first-frame'));
 await until(()=>session.getSnapshot().roomLaunchStage==='path','first frame still waits for gameplay transport');
 assert.equal(cover.isConnected,true);
 assert.equal(cover.dataset.blockGamePointers,'true');
 assert.equal(session.room.quickChat.getSnapshot().context.runtimeHud,false,'chat remains visible above the loading cover');
 assert.notEqual(node('#playerStatus').textContent,api.translate(session.getSnapshot().locale,'runtime.readyStatus'));
 await checkRoomKeyboard(f,false);
 f.native.Module={eaglerOptions:{netplayMode:'lan'}};
 f.native.__eaglerNetplayTransport='relay';
 f.native[api.multiplayerConfigForProduct('th09mp').peerTransportGlobal]={peers:new Map(),relay:{readyState:1}};
 await until(()=>session.getSnapshot().roomLaunchStage===null,'transport ready uncovers the game');
 assert.equal(cover.isConnected,false);
 assert.equal(session.room.quickChat.getSnapshot().context.runtimeHud,true);
 await checkRoomKeyboard(f,true);
 await React.act(async()=>assert.equal(await session.requestRuntimeClose(),true));
 assert.deepEqual(socket.sent.filter(m=>m.type==='run-returned'),[{type:'run-returned',serial:2}]);
});

test('Ready waits for a missing installation and loads the replacement DATA before confirming', async () => {
  const host = subsetHost(['th09']);
  host.shared.netplayRelay = 'wss://relay.invalid/socket';
  const f = await mountBrowser({initial: '/?game=th09mp&mpRoom=1234', host, socketBoundary: true, seedPackages: ['th09']});
  const session = api.getTestSession(), socket = f.sockets[0];
  const id = new URL(socket.url).searchParams.get('lobby');
  const room = {code: '1234', playerCount: 2, difficulty: 1, phase: 'lobby', startSerial: 0, spectators: [],
    seats: [{clientId: 'peer', name: 'A', loadout: 0, ready: true}, {clientId: id, name: 'B', loadout: 1, ready: false}]};
  await React.act(async () => {socket.open(); socket.message({type: 'state', room});});
  await until(() => !node('#mpReady').disabled, 'first installation ready', 15_000);
  assert.deepEqual(f.dataReads, [[1, 2, 3]]);
  await React.act(async () => session.installation.remove('th09', 'original'));
  const before = socket.sent.length;
  await click('#mpReady');
  await until(() => !!session.getSnapshot().installationJob, 'missing installation requested');
  const updates = () => socket.sent.slice(before);
  assert.ok(updates().some(m => m.type === 'resource-progress' && m.status === 'preparing' && m.stage === 'package'));
  assert.equal(updates().some(m => m.type === 'set-ready' && m.ready), false);
  await selectImport(importPackageFile('th09', 'original', new Uint8Array([4, 5, 6])));
  await until(() => updates().some(m => m.type === 'set-ready' && m.ready), 'new installation ready', 15_000);
  assert.deepEqual(f.dataReads.at(-1), [4, 5, 6]);
});

test('room game check shows the shared activity until its first frame',async()=>{
 const host=developmentAcquisitionHost(['th06']);host.shared.netplayRelay='wss://relay.invalid/socket';
 const f=await mountBrowser({initial:'/?game=th06mp&mpRoom=1234',host,socketBoundary:true,seedPackages:['th06']});
 const session=api.getTestSession();
 const socket=f.sockets[0],localId=new URL(socket.url).searchParams.get('lobby');
 await React.act(async()=>{socket.open();socket.message({type:'state',room:{
  code:'1234',playerCount:2,difficulty:1,phase:'lobby',inputDelay:0,predictionLimit:8,startSerial:0,
  seats:[{clientId:localId,name:'A',loadout:0,ready:false},null],spectators:[],
 }});});
 await until(()=>session.room.service.getSnapshot().preparation?.status==='ready','native room menu prepared',15_000);
 let check;
 await React.act(async()=>{check=session.room.service.checkGame();});
 await until(()=>session.getRuntime().getSnapshot().launched,'check game launched');
 const loader=node('.room-workspace-preparation .loading-activity');
 assert.equal(loader.dataset.loadingContext,'multiplayer');
 assert.ok(loader.querySelector('[data-loading-scene]'));
 assert.ok(loader.querySelector('.loading-activity-status').textContent.startsWith(api.translate(session.getSnapshot().locale,'multiplayer.checkingGame').replace(/…$/, '')));
 await React.act(async()=>{f.native.emit('first-frame');await check;});
 assert.equal(loader.isConnected,false);
});

test('an existing native menu without a room preload record survives role changes and Ready',async()=>{
 const host=developmentAcquisitionHost(['th09']);host.shared.netplayRelay='wss://relay.invalid/socket';
 const f=await mountBrowser({initial:'/?game=th09mp',host,socketBoundary:true,seedPackages:['th09']}),session=api.getTestSession();
 await React.act(async()=>{
  const {generation}=await session.acquisition.readCurrent('th09'),owner=session.getRuntime();
  await owner.prepare({game:'th09',runtimeVariant:'multiplayer',generation,entry:host.games.th09.multiplayerRuntime,publishedRuntime:false,
   developmentRuntimeHost:host,configure:{music:'none',language:'original',options:{},resources:[]}});
  await owner.prepareRoomPreview(owner.getSnapshot().epoch);
  session.room.service.enterRoom('th09mp','1234',false);
 });
 await until(()=>f.sockets.length>0,'in-game room entry');
 const socket=f.sockets[0],id=new URL(socket.url).searchParams.get('lobby');
 await React.act(async()=>{socket.open();socket.message({type:'state',room:{code:'1234',playerCount:2,difficulty:1,phase:'lobby',inputDelay:0,predictionLimit:8,startSerial:0,
  seats:[{clientId:'host',name:'A',loadout:0,ready:false},null],spectators:[{clientId:id,name:'C'}]}});});
 await until(()=>session.room.service.getSnapshot().preparation?.status==='ready','existing native title verified');
 const epoch=session.getRuntime().getSnapshot().epoch,document=f.native.document,navigations=f.navigations.length,reads=f.dataReads.length;
 await React.act(async()=>session.room.service.leaveSpectator());
 await React.act(async()=>session.room.service.takeSeat(1));
 await React.act(async()=>session.room.service.prepareResources(true));
 assert.equal(session.getRuntime().getSnapshot().roomPreview,true);assert.equal(session.getRuntime().getSnapshot().epoch,epoch);
 assert.equal(f.native.document,document);assert.equal(f.navigations.length,navigations);assert.equal(f.dataReads.length,reads);
});

test('leaving the spectator seat during configuration cancels its pending launch and keeps the loaded menu',async()=>{
 const host=developmentAcquisitionHost(['th06']);host.shared.netplayRelay='wss://relay.invalid/socket';
 const invite=api.encodeRoomInvite({g:'th06mp',r:'1234',f:true,a:'join',s:true});
 const f=await mountSyncedRoom({initial:'/?j='+invite,host,nativeRoomPreview:true,seedPackages:['th06']});
 const session=api.getTestSession();await until(()=>session.room.service.getSnapshot().preparation?.status==='ready','native menu loaded',15_000);
 const socket=f.sockets[0],id=new URL(socket.url).searchParams.get('lobby'),epoch=session.getRuntime().getSnapshot().epoch,navigations=f.navigations.length,reads=f.dataReads.length;
 const room={code:'1234',playerCount:2,difficulty:1,phase:'running',inputDelay:0,predictionLimit:8,startSerial:4,spectatorTimeline:true,
  seats:[{clientId:'host',name:'A',loadout:0,ready:true},{clientId:'peer',name:'B',loadout:1,ready:true}],spectators:[{clientId:id,name:'C'}]};
 f.holdRoomConfigure=true;
 await React.act(async()=>{socket.message({type:'state',room});socket.message({type:'spectator-start',serial:4,room});});
 await until(()=>!!f.pendingRoomConfigure,'spectator configuration awaiting native ACK');
 let leaving;await React.act(async()=>{leaving=session.room.service.leaveSpectator();});
 assert.equal(socket.sent.some(m=>m.type==='leave-spectator'),false,'the pending native command settles before membership changes');
 await React.act(async()=>{f.native.respond(f.pendingRoomConfigure);await leaving;});
 assert.equal(socket.sent.some(m=>m.type==='leave-spectator'),true);assert.equal(f.outbound.some(m=>m.command==='launch'),false);
 assert.equal(session.getRuntime().getSnapshot().roomPreview,true);assert.equal(session.getRuntime().getSnapshot().epoch,epoch);
 assert.equal(session.getSnapshot().roomLaunchStage,null,'the settled native menu is visible after cancelling configuration');
 assert.equal(session.room.service.getSnapshot().launchBusy,false);assert.equal(f.navigations.length,navigations);assert.equal(f.dataReads.length,reads);
});

for(const game of spectatorGames)for(const action of ['leave spectator','take seat'])test(`actual BrowserLauncher: ${game} ${action} retains its game through spectator to player`,async()=>{
 const product=game+'mp',fixture=mountedRoomFixture(game);
 const invite=api.encodeRoomInvite({g:product,r:'1234',f:true,a:'join',s:true});
 const f=await mountSyncedRoom({initial:'/?j='+invite,...fixture,seedStorage(storage){
  storage.values.set(api.gamePreferenceStorageKey(product),JSON.stringify({music:'none',options:{touchEnabled:false,thpracEnabled:false}}));
 }});
 const session=api.getTestSession();await until(()=>session.room.service.getSnapshot().preparation?.status==='ready','native menu loaded',15_000);
 const pendingStart=game==='th06'&&action==='leave spectator';
 const socket=f.sockets[0],id=new URL(socket.url).searchParams.get('lobby');
 const config=PRODUCT_GAMES[game].multiplayer;
 const timing=multiplayerInputTimingPolicy(config);
 const secondLoadout=Math.min(1,config.loadouts.length-1);
 const room={runtimeGeneration:fixture.runtimeGeneration,code:'1234',playerCount:2,difficulty:1,phase:'running',inputDelay:0,adonisMode:timing.rollback?0:1,inputDelayAuto:false,predictionLimit:timing.predictionLimit,startSerial:4,spectatorTimeline:true,
  seats:[{clientId:'host',name:'A',loadout:0,ready:true},{clientId:'peer',name:'B',loadout:secondLoadout,ready:true}],spectators:[{clientId:id,name:'C'}]};
 await React.act(async()=>{socket.message({type:'state',room});socket.message({type:'spectator-start',serial:4,room});});
 await until(()=>session.getRuntime().getSnapshot().launched,'spectator running');
 const epoch=session.getRuntime().getSnapshot().epoch,frame=node('#gameFrame'),nativeDocument=f.native.document,reads=f.dataReads.length,navigations=f.navigations.length;
 const {firstFrame} = connectRoomRuntime(f.native, game, fixture, 'spectator');
 if(!pendingStart){
  await React.act(async()=>{f.native.emit('first-frame',firstFrame);if(game!=='th09')f.native.emit('runtime-info',{spectatorPlayback:{version:1,run:'run_4',revision:1,min:0,position:30,received:1200,edge:1190,target:30,paused:false,seeking:false,following:false,ended:false,nodes:[]}});});
  await until(()=>session.getSnapshot().roomLaunchStage===null,'spectator picture presented');
 }
 const lobby={...room,phase:'lobby',seats:[room.seats[0],null]};
 if(!pendingStart)await React.act(async()=>socket.message({type:'state',room:lobby}));
 const observations=[],send=socket.send.bind(socket);
 socket.send=payload=>{const message=JSON.parse(payload);if(['leave-spectator','take-seat'].includes(message.type))observations.push({type:message.type,preview:session.getRuntime().getSnapshot().roomPreview,epoch:session.getRuntime().getSnapshot().epoch});send(payload);};
 if(action==='leave spectator'){
  const admissions=socket.sent.filter(m=>m.type==='spectate').length;
  await React.act(async()=>session.room.service.leaveSpectator());
  assert.equal(socket.sent.filter(m=>m.type==='spectate').length,admissions,'leaving during the first-frame wait never re-admits the old spectator');
 }
 if(pendingStart)await React.act(async()=>socket.message({type:'state',room:{...lobby,spectators:[]}}));
 await React.act(async()=>session.room.service.takeSeat(1));
 assert.ok(observations.length);assert.ok(observations.every(o=>o.preview&&o.epoch===epoch),'the game returns to its menu before the relay removes the spectator receiver');
 const seated={...lobby,spectators:[],seats:[room.seats[0],{clientId:id,name:'C',loadout:secondLoadout,ready:false}]};
 await React.act(async()=>{socket.message({type:'state',room:seated});await session.room.service.prepareResources(true);});
 assert.equal(session.getRuntime().getSnapshot().roomPreview,true);assert.equal(session.getRuntime().getSnapshot().epoch,epoch);
 assert.equal(node('#gameFrame'),frame);assert.equal(f.native.document,nativeDocument);assert.equal(f.navigations.length,navigations);assert.equal(f.dataReads.length,reads);
 await React.act(async()=>socket.message({type:'start',serial:5,room:{...seated,phase:'running',startSerial:5,seats:seated.seats.map(s=>({...s,ready:true}))}}));
 await until(()=>node('#decisionDialog').open||f.outbound.filter(m=>m.command==='launch').length===2,'player starts from retained title');
 if(node('#decisionDialog').open)await click('#decisionConfirm');
 await until(()=>f.outbound.filter(m=>m.command==='launch').length===2&&session.getRuntime().getSnapshot().launched,'player running in same game');
 assert.equal(f.outbound.findLast(m=>m.command==='configure').options.netplaySpectator,false);
 assert.equal(session.getRuntime().getSnapshot().epoch,epoch);assert.equal(f.native.document,nativeDocument);assert.equal(f.navigations.length,navigations);assert.equal(f.dataReads.length,reads);
});

for (const [failure, locale] of [
  ['first frame', 'zh-CN'], ['first frame', 'en'], ['first frame', 'ja'],
  ['gameplay path'], ['early gameplay path'], ['native error during path'],
]) test(`actual BrowserLauncher: room ${failure} failure preserves the acknowledged native game${locale ? ' in ' + locale : ''}`,async()=>{
 const timers=capturePreparationTimers();
 try{
  const host=developmentAcquisitionHost(['th09']);host.shared.netplayRelay='wss://relay.invalid/socket';
  const f=await mountSyncedRoom({initial:'/?game=th09mp&mpRoom=1234',host,seedPackages:['th09'],seedStorage(storage){
   storage.values.set(api.gamePreferenceStorageKey('th09mp'),JSON.stringify({music:'none',options:{thpracEnabled:false}}));
  }});
  const session=api.getTestSession();await until(()=>session.room.service.getSnapshot().preparation?.status==='ready','room native menu prepared',15_000);
  if (locale) await React.act(async () => session.setLocale(locale));
  const socket=f.sockets[0],localId=new URL(socket.url).searchParams.get('lobby');
  const room={code:'1234',playerCount:2,difficulty:1,phase:'running',inputDelay:0,adonisMode:0,predictionLimit:8,startSerial:2,
   seats:[{clientId:localId,name:'A',loadout:0,ready:true},{clientId:'peer',name:'B',loadout:1,ready:true}],spectators:[]};
  const frame=node('#gameFrame'),epoch=session.getRuntime().getSnapshot().epoch,reads=f.dataReads.length,navigations=f.navigations.length;
  await React.act(async()=>{socket.message({type:'start',serial:2,room});});
  await until(()=>node('#decisionDialog').open||session.getRuntime().getSnapshot().launched,'room music choice');
  if(node('#decisionDialog').open)await click('#decisionConfirm');
  await until(()=>session.getRuntime().getSnapshot().launched,'native acknowledged launch');
  assert.equal(f.fullscreen,node('#player'),'room Start already entered browser fullscreen before the failed wait');
  if(failure==='first frame')await React.act(async()=>timers.fire(timers.live(122_000)[0]));
  else if(failure==='native error during path')await React.act(async()=>{
   f.native.emit('first-frame');
   f.native.emit('error',{error:'fixture renderer stopped'});
  });
  else await React.act(async()=>{
   f.native.Module={eaglerOptions:{netplayMode:'lan'}};
   f.native.__eaglerPeerTransport={peers:new Map()};
   f.native.__eaglerNetplayFailed=true;
   f.native.__eaglerNetplayError='fixture gameplay path failed';
   if(failure==='gameplay path')f.native.emit('first-frame');
  });
  await until(()=>session.startupError.getSnapshot().open,'room reports the failed wait');
  const reason=node('#playerStatus').textContent;
  if (failure === 'first frame') {
    const message = api.translate(locale, 'runtime.firstFrameLate');
    assert.equal(node('#startupError').hidden, false);
    assert.ok(node('#startupErrorText').textContent.includes(message));
    assert.equal(reason, message);
    assert.doesNotMatch(message, /\d+\s*(?:秒|seconds?)/i, 'the same message covers different waits and unconfirmed presentations');
  }
  if(failure==='native error during path')assert.equal(reason,'fixture renderer stopped');
  if(failure==='early gameplay path')assert.equal(reason,'fixture gameplay path failed');
  await React.act(async()=>f.native.emit('first-frame'));
  assert.equal(node('#playerStatus').textContent,reason,'a late receipt cannot overwrite a failed launch');
  assert.equal(session.getRuntime().getInputContext().launched,false);
  await checkRoomKeyboard(f,false);
  assert.equal(session.getRuntime().getSnapshot().launched,true);assert.equal(session.getRuntime().getSnapshot().epoch,epoch);
  assert.equal(node('#gameFrame'),frame);assert.equal(f.navigations.length,navigations);assert.equal(f.dataReads.length,reads);
  assert.equal(f.fullscreen,null);assert.equal(node('#player').classList.contains('room-workspace'),true);
  assert.equal(session.getSnapshot().roomLaunchStage,null);assert.equal(f.outbound.some(m=>m.command==='return-room'),false);
 }finally{timers.restore();}
});

for (const global of [true, false]) for (const enabled of [false, true])
test(`actual BrowserLauncher: TH19 launches with ${global ? 'global' : 'game'} replay auto-save ${enabled ? 'on' : 'off'}`, async () => {
  const game = 'th19', product = 'th19mp';
  const active = api.multiplayerReplayAutoSaveStorageKey(global ? 'global' : product);
  const other = api.multiplayerReplayAutoSaveStorageKey(global ? product : 'global');
  const f = await mountSyncedRoom({initial:'/?game=th19mp&mpRoom=1234', ...mountedRoomFixture(game),
    nativeRoomPreview:true, seedStorage(storage) {
      storage.values.set('eagler-touhou-use-global-v1-th19', global ? '1' : '0');
      storage.values.set(api.gamePreferenceStorageKey(global ? 'global' : game), JSON.stringify({music:'none'}));
      storage.values.set(active, enabled ? '1' : '0');
      storage.values.set(other, enabled ? '0' : '1');
    }});
  const session = api.getTestSession();
  await until(() => session.room.service.getSnapshot().preparation?.status === 'ready', 'room title prepared', 15_000);
  assert.equal(session.settings.getSnapshot().replayAutoSave, enabled);
  const socket = f.sockets[0], localId = new URL(socket.url).searchParams.get('lobby');
  const room = {code:'1234', playerCount:2, difficulty:1, phase:'running', inputDelay:0, adonisMode:0,
    predictionLimit:multiplayerInputTimingPolicy(PRODUCT_GAMES.th19.multiplayer).predictionLimit, startSerial:2,
    seats:[{clientId:localId, name:'A', loadout:0, ready:true}, {clientId:'guest12345', name:'B', loadout:0, ready:true}], spectators:[]};
  await React.act(async () => socket.message({type:'start', serial:2, room}));
  await until(() => node('#decisionDialog').open || session.getRuntime().getSnapshot().launched, 'room music choice');
  if (node('#decisionDialog').open) await click('#decisionConfirm');
  await until(() => session.getRuntime().getSnapshot().launched, 'game launched', 15_000);
  assert.equal(f.native.options.netplayReplayAutoSave, enabled);
  assert.equal(f.storage.getItem(other), enabled ? '0' : '1');
});

for (const [game, earlyLobby, mixed] of [
  ['th06'], ['th07'], ['th128'], ['th19'], ['th19', true],
  ['th01'], ['th02'], ['th03'], ['th04'],
  ...['th01', 'th02', 'th03'].map(game => [game, false, true]),
])
test(`actual BrowserLauncher: ${game} input wait ends only this run after an explicit team decision${earlyLobby ? ' with early lobby' : ''}${mixed ? ' in a mixed room' : ''}`, async () => {
  const previewOnly = /^th0[1-4]$/.test(game);
  const product = game + 'mp', fixture = mountedRoomFixture(game, previewOnly || game === 'th128');
  const f = await mountSyncedRoom({initial:'/?game=' + product + '&mpRoom=1234', ...fixture,
    nativeRoomPreview:previewOnly ? 'preview-only' : true, seedStorage(storage) {
    storage.values.set(api.gamePreferenceStorageKey(product), JSON.stringify({music:'none'}));
  }});
  const session = api.getTestSession(), service = session.room.service;
  await until(() => service.getSnapshot().preparation?.status === 'ready', 'room title prepared', 15_000);
  const socket = f.sockets[0], localId = new URL(socket.url).searchParams.get('lobby');
  const timing = multiplayerInputTimingPolicy(PRODUCT_GAMES[game].multiplayer);
  const room = {roomInstance:'instance_1234', runtimeGeneration:fixture.runtimeGeneration, code:'1234',
    playerCount:2, difficulty:1, phase:'running', inputDelay:0, adonisMode:timing.rollback ? 0 : 1,
    inputDelayAuto:false, predictionLimit:timing.predictionLimit, startSerial:2,
    seats:[{clientId:localId, name:'A', loadout:0, ready:true}, {clientId:'guest12345', name:'B', loadout:0, ready:true}], spectators:[]};
  if (mixed) {
    room.seats[1].nativeRuntime = true;
    for (const seat of room.seats) seat.runtimeGeneration = fixture.runtimeGeneration;
  }
  const state = {type:'state', roomHandoff:1, roomDirectory:{...fixture.roomDirectory, runReturn:true, runAbandon:true}, room};
  await React.act(async () => {socket.message(state); socket.message({type:'start', serial:2, room});});
  const dialog = () => node('#decisionDialog').open;
  await until(() => dialog() || session.getRuntime().getSnapshot().launched, 'room music choice');
  if (dialog()) await click('#decisionConfirm');
  await until(() => session.getRuntime().getSnapshot().launched, 'room launched', 15_000);
  f.native.WebSocket = env.window.WebSocket;
  const launch = f.outbound.findLast(row => row.command === 'launch');
  assert.equal(service.getSnapshot().room.seats[1]?.clientId, 'guest12345');
  assert.equal(!!session.getRuntime().getSnapshot().roomReturnSupported, !previewOnly);
  assert.equal(launch.netplayWaitOnInputLoss, previewOnly || game === 'th19' ? true : undefined);
  assert.equal(new URL(f.native.options.netplayUrl).searchParams.get('pc98Native'), mixed ? '1' : null);
  assert.ok(Number.isSafeInteger(launch.launchSerial) && launch.launchSerial > 0);
  assert.notEqual(launch.launchSerial, room.startSerial);
  const {firstFrame} = connectRoomRuntime(f.native, game, fixture, 'player');
  await React.act(async () => f.native.emit('first-frame', firstFrame));
  await until(() => session.getSnapshot().roomLaunchStage === null, 'gameplay path settled');
  const ownsSocket = PRODUCT_GAMES[game].multiplayer.gameOwnsRoomSocket;
  const offer = owner => ({type:'room-handoff-ready', owner, serial:2, ticket:'a'.repeat(43), expiresAt:Date.now() + 5000});
  const accept = owner => ({type:'room-handoff-result', owner, serial:2, ok:true});
  let engine = socket;
  if (ownsSocket) {
    await until(() => socket.sent.some(m => m.type === 'prepare-room-handoff'), 'requested game socket');
    await React.act(async () => {
      socket.message(offer('game'));
      engine = f.sockets.at(-1);
      engine.open(); engine.message(state); engine.message(accept('game'));
      socket.close(4008, 'room handed off');
    });
  }
  const notify = (waiting, serial) => React.act(async () =>
    f.native.emit('runtime-info', {launchSerial:serial, netplayInputWaiting:waiting}));
  const banner = () => env.document.querySelector('.room-input-wait');
  const abandon = () => engine.sent.filter(row => row.type === 'run-abandon');
  const commands = () => f.outbound.filter(m => m.command === 'return-room');
  const lobby = {...state, room:{...room, phase:'lobby', seats:room.seats.map(s => ({...s, ready:false}))}};
  const before = commands().length;
  await notify(true);
  await notify(true, launch.launchSerial - 1);
  assert.equal(banner(), null);
  await notify(true, launch.launchSerial);
  await until(banner, 'show the input wait in the expanded player');
  await click('.room-input-wait button');
  await until(dialog, 'team exit warning');
  assert.equal(env.document.activeElement, node('#decisionCancel'));
  await React.act(async () => dialog() && node('#decisionDialog').dispatchEvent(
    new env.window.KeyboardEvent('keydown', {key:'Enter', repeat:true, bubbles:true, cancelable:true})));
  assert(dialog());
  assert.deepEqual(abandon(), []);
  await notify(false, launch.launchSerial - 1);
  assert(dialog());
  await notify(false, launch.launchSerial);
  await until(() => !dialog() && !banner(), 'recovery dismisses a pending decision');
  if (f.fullscreen) await React.act(async () => env.document.exitFullscreen());
  else if (session.getSnapshot().roomPlayerExpanded) await React.act(async () => session.togglePlayerFullscreen());
  await until(() => node('#player').classList.contains('room-workspace'), 'embedded room');
  await notify(true, launch.launchSerial);
  await click('.game-settings-toggle'); await click('.game-settings-exit');
  await until(dialog, 'room settings also require a decision');
  await click('#decisionCancel');
  await until(() => !dialog() && banner(), 'stay in the game');
  assert.equal(commands().length, before);
  assert.deepEqual(abandon(), []);
  if (previewOnly) f.syncMode = 'hold';
  if (game === 'th07' || game === 'th01') {
    await React.act(async () => engine.message({...state, room:{...room, abandonedBy:1}}));
  } else {
    await click('.room-input-wait button');
    await until(dialog, 'repeat team exit warning');
    await click('#decisionConfirm');
    await until(() => abandon().length > 0, 'deliver the decision');
    const [message] = abandon();
    assert.equal(message.serial, room.startSerial);
    assert.equal(message.roomInstance, room.roomInstance);
    assert.equal(commands().length, before);
    if (game === 'th19') {
      // The other player can see abandonedBy and close RTC while the first
      // receipt for our decision is lost. The engine then presents its menu.
      await React.act(async () => engine.message({...state, room:{...room, abandonedBy:0}}));
      await notify(false, launch.launchSerial);
      await React.act(async () => f.native.emit('notice', {
        message:'对手的数据通道已关闭', netplayDisconnected:true, launchSerial:launch.launchSerial,
      }));
      assert.equal(node('#toastText').textContent, '对手的数据通道已关闭');
      assert(node('#toast').classList.contains('show'), 'the local seat still has no receipt');
      await React.act(async () => f.native.emit('room-menu', {launchSerial:launch.launchSerial}));
      if (earlyLobby) await React.act(async () => engine.message({...lobby, room:{...lobby.room, abandonedBy:0}}));
      assert.equal(service.getSnapshot().inputWait, 'sending');
      assert.equal(banner()?.dataset.state, 'sending');
      assert.equal(banner().querySelector('button').disabled, true);
      assert.equal(session.getRuntime().getCurrentRoomRun()?.launchSerial, launch.launchSerial);
      assert.equal(engine.sent.some(m => m.type === 'run-returned'), false);
      await until(() => abandon().length >= 2, 'retry after the engine presented its menu');
      assert.deepEqual(abandon()[1], message);
      if (earlyLobby) {
        await until(() => banner()?.dataset.state === 'failed', 'offer a retry after lost receipts', 15_000);
        assert.equal(abandon().length, 10);
        await click('.room-input-wait button');
        await until(dialog, 'retry still requires an explicit team decision');
        await click('#decisionConfirm');
        await until(() => abandon().length > 10, 'send the new decision');
        assert.notEqual(abandon()[10].id, message.id);
        await React.act(async () => engine.message({...message, type:'run-abandon-result', ok:true, seat:0}));
        assert.equal(banner()?.dataset.state, 'sending', 'the previous receipt cannot accept a new request');
        await React.act(async () => f.native.emit('notice', {message:'对局录像已保存'}));
      } else {
        assert(node('#toast').classList.contains('show'), 'an unanswered retry keeps the disconnect visible');
      }
    }
    await React.act(async () => engine.message({...abandon().at(-1), type:'run-abandon-result', ok:true, seat:0}));
    if (game === 'th19') {
      assert.equal(node('#toast').classList.contains('show'), !!earlyLobby, 'only the unresolved disconnect is dismissed');
      if (earlyLobby) assert.equal(node('#toastText').textContent, '对局录像已保存');
    }
  }
  if (previewOnly) {
    await until(() => f.pendingSync.length === 1, 'save before retiring the old game');
    assert.equal(engine.sent.some(row => row.type === 'run-returned'), false);
    assert(session.getSnapshot().playerOpen);
    f.syncMode = 'auto';
    await React.act(async () => f.native.respond(f.pendingSync.shift()));
    await until(() => !session.getSnapshot().playerOpen && engine.sent.some(row => row.type === 'run-returned'),
      'retire the preview-only document after saving, then report the return');
    assert.equal(f.outbound.some(m => m.command === 'sync'), true);
    assert.deepEqual(engine.sent.filter(row => row.type === 'run-returned'), [{type:'run-returned', serial:2}]);
  } else if (earlyLobby) {
    await until(() => !session.getSnapshot().playerOpen, 'close the player after receiving the receipt in the lobby');
    assert.equal(engine.sent.some(m => m.type === 'run-returned'), false);
  } else if (game === 'th19') {
    await until(() => engine.sent.some(m => m.type === 'run-returned'), 'report the already presented menu');
    assert.deepEqual(engine.sent.filter(m => m.type === 'run-returned'), [{type:'run-returned', serial:2}]);
  } else {
    await until(() => commands().length === before + 1, 'return to the original room');
    assert.equal(commands().at(-1).leaveRun, undefined, 'the team already ended this run');
  }
  if (ownsSocket) {
    await until(() => engine.sent.some(m => m.type === 'prepare-room-handoff'), 'restore the lobby socket');
    await React.act(async () => {
      engine.message(lobby); engine.message(offer('lobby'));
      const next = f.sockets.at(-1);
      next.open(); next.message(lobby); next.message(accept('lobby'));
    });
  } else if (!earlyLobby) await React.act(async () => engine.message(lobby));
  await until(() => !session.getSnapshot().playerOpen && !banner(), 'restore lobby after a team decision');
  assert.equal(commands().length, before + (previewOnly || game === 'th19' ? 0 : 1));
  assert.equal(service.getSnapshot().seat, 0);
});

test('actual BrowserLauncher: th19 peer exit retires only the matching disconnect notice', async t => {
  const fixture = mountedRoomFixture('th19');
  const f = await mountSyncedRoom({initial:'/?game=th19mp&mpRoom=1234', ...fixture, nativeRoomPreview:true,
    seedStorage(storage) {storage.values.set(api.gamePreferenceStorageKey('th19'), JSON.stringify({music:'none'}));}});
  const session = api.getTestSession(), socket = f.sockets[0];
  await until(() => session.room.service.getSnapshot().preparation?.status === 'ready', 'room title prepared', 15_000);
  const localId = new URL(socket.url).searchParams.get('lobby');
  const room = {roomInstance:'instance_1234', code:'1234', playerCount:2, difficulty:1, phase:'running',
    inputDelay:0, adonisMode:0, inputDelayAuto:false, startSerial:2,
    predictionLimit:multiplayerInputTimingPolicy(PRODUCT_GAMES.th19.multiplayer).predictionLimit,
    seats:[{clientId:localId, name:'A', loadout:0, ready:true}, {clientId:'guest12345', name:'B', loadout:0, ready:true}], spectators:[]};
  const state = {type:'state', roomHandoff:1, roomDirectory:{...fixture.roomDirectory, runReturn:true, runAbandon:true}, room};
  await React.act(async () => {socket.message(state); socket.message({type:'start', serial:2, room});});
  await until(() => node('#decisionDialog').open || session.getRuntime().getSnapshot().launched, 'room music choice');
  if (node('#decisionDialog').open) await click('#decisionConfirm');
  await until(() => session.getRuntime().getSnapshot().launched, 'room launched', 15_000);
  const native = f.native, launchSerial = native.launchSerial;
  const {firstFrame} = connectRoomRuntime(native, 'th19', fixture, 'player');
  await React.act(async () => native.emit('first-frame', firstFrame));
  await until(() => session.getSnapshot().roomLaunchStage === null, 'gameplay path settled');

  // A peer decision can close RTC either during sync or while the game is returning.
  f.syncMode = 'hold';
  let pendingReturn;
  const respond = native.respond;
  native.respond = (command, reply) => {
    if (command.command === 'return-room') pendingReturn = command;
    else respond(command, reply);
  };
  await React.act(async () => socket.message({...state, room:{...room, abandonedBy:1}}));
  await until(() => f.pendingSync.length === 1, 'peer decision saves the run');
  const notice = fields => React.act(async () => native.emit('notice', fields));
  const closed = {message:'对手已退出对局', netplayDisconnected:true, launchSerial};
  const revision = () => session.feedback.getSnapshot().toastRevision;
  const initial = revision();
  await notice(closed);
  assert.equal(revision(), initial);
  await notice({message:closed.message});
  assert.equal(revision(), initial + 1, 'legacy notices with the same text remain visible');
  await notice({message:'对局录像已保存'});
  f.syncMode = 'auto';
  await React.act(async () => respond(f.pendingSync.shift()));
  await until(() => pendingReturn, 'return after saving');
  await notice(closed);
  assert.equal(revision(), initial + 2);
  assert.equal(node('#toastText').textContent, '对局录像已保存');
  native.respond = respond;
  await React.act(async () => respond(pendingReturn, {presented:true}));
  await React.act(async () => socket.message({...state, room:{...room, phase:'lobby', seats:room.seats.map(s => ({...s, ready:false}))}}));
  await until(() => !session.getSnapshot().playerOpen && !node('#mpReady').disabled, 'room restored');
  assert(node('#toast').classList.contains('show'));
  await click('#mpReady');
  await until(() => socket.sent.some(m => m.type === 'set-ready' && m.ready), 'ready for rematch', 15_000);
  await React.act(async () => socket.message({type:'start', serial:3, room:{...room, startSerial:3}}));
  await until(() => native.launchSerial !== launchSerial, 'same document starts the next run', 15_000);
  await React.act(async () => native.emit('first-frame', firstFrame));
  await until(() => session.getSnapshot().roomLaunchStage === null, 'rematch underway');
  await notice({...closed, launchSerial:native.launchSerial});
  assert.equal(node('#toastText').textContent, closed.message);
  assert(node('#toast').classList.contains('show'), 'a real disconnect in the rematch is visible');
  t.onTestFinished(async () => {
    assert.equal(env.document.querySelector('#gameFrame'), null);
    const last = revision();
    await notice({...closed, launchSerial:native.launchSerial});
    assert.equal(revision(), last, 'late notices cannot reach a disposed session');
  });
});

for (const [game, recovery] of [...multiplayerGames.map(game => [game]), ['th08', 'embedded'], ['th08', 'fullscreen']])
test(`actual BrowserLauncher: ${game} ${recovery ? recovery + ' reconnecting ' : ''}Return to room restores its native menu and reuses the engine for the next start`,async()=>{
 const product=game+'mp',fixture=mountedRoomFixture(game);
 const replayLocale = game === 'th15' || game === 'th17';
 const f=await mountSyncedRoom({initial:`/?game=${product}&mpRoom=1234`,...fixture,seedStorage(storage){
  storage.values.set(api.gamePreferenceStorageKey(product),JSON.stringify({music:'none',options:{touchEnabled:true,thpracEnabled:false}}));
  if (replayLocale) storage.values.set(api.languagePreferenceStorageKey(game), 'ja');
 }});
 const session=api.getTestSession();await until(()=>session.room.service.getSnapshot().preparation?.status==='ready','native room title prepared',15_000);
 const socket=f.sockets[0],localId=new URL(socket.url).searchParams.get('lobby');
 const timing=multiplayerInputTimingPolicy(PRODUCT_GAMES[game].multiplayer);
 const room={runtimeGeneration:fixture.runtimeGeneration,code:'1234',playerCount:2,difficulty:1,phase:'running',inputDelay:0,adonisMode:timing.rollback?0:1,inputDelayAuto:false,predictionLimit:timing.predictionLimit,startSerial:2,
  seats:[{clientId:localId,name:'A',loadout:0,ready:true},{clientId:'peer',name:'B',loadout:1,ready:true}],spectators:[]};
 const frame=node('#gameFrame'),epoch=session.getRuntime().getSnapshot().epoch,reads=f.dataReads.length,navigations=f.navigations.length;
 if (replayLocale) await React.act(async () => session.setLocale('en'));
 await React.act(async()=>{socket.message({type:'start',serial:2,room});});
 await until(()=>node('#decisionDialog').open||session.getRuntime().getSnapshot().launched,'room launch music choice');
 if(node('#decisionDialog').open)await click('#decisionConfirm');
 await until(()=>session.getRuntime().getSnapshot().launched,'room player launched',15_000);
 const firstLaunch = f.native.launchSerial;
 const {peer, firstFrame} = connectRoomRuntime(f.native, game, fixture, 'player');
 if (game==='th08' && !recovery) await checkRoomKeyboard(f,false);
 if (firstFrame.th128RoomPath) {
  await React.act(async()=>f.native.emit('first-frame',{th128RoomPath:'spectator-relay'}));
  assert.equal(session.getRuntime().getSnapshot().firstFrame,false,'a spectator receipt cannot admit a player');
 }
 await React.act(async () => f.native.emit('first-frame', firstFrame));
 await until(()=>session.getSnapshot().roomLaunchStage===null,'gameplay path settled');
 assert.equal(session.getSnapshot().roomPlayerExpanded,true,'Start already expands the game for player input');
 const reports = () => socket.sent.filter(message => message.type === 'competition-match').map(message => [message.serial, message.winner]);
 const th09Match = {start: 0, frames: 120, winner: 0};
 if (game === 'th09') {
  await React.act(async () => f.native.emit('runtime-info', {launchSerial: firstLaunch, th09Match}));
  assert.deepEqual(reports(), [[2, 0]]);
 }
 if (game==='th08' && !recovery) await checkRoomKeyboard(f,true);
 if (recovery) {
  peer.isRecovering = () => true;
  await until(() => session.getGameplayNetwork().getSnapshot().connection?.reconnecting, 'peer is reconnecting');
  if (recovery === 'embedded') {
   await click('#fullscreenToggle');
   assert.equal(f.fullscreen,null);
   assert.equal(session.getRuntime().getSnapshot().launched,true,'leaving fullscreen alone keeps the game running');
   assert.equal(f.outbound.some(message => message.command === 'return-room'),false);
   const stale = node('#netplayConnectionReturn');
   await React.act(async () => {
    peer.isRecovering = () => false;
    session.getGameplayNetwork().refresh();
    stale.click();
   });
   assert.equal(session.getRuntime().getSnapshot().launched,true,'a stale button cannot exit an already recovered game');
   peer.isRecovering = () => true;
   await React.act(async () => session.getGameplayNetwork().refresh());
  }
  const button = node('#netplayConnectionReturn');
  assert.equal(button.textContent,api.translate(session.getSnapshot().locale,'netplay.return'));
  f.syncMode = 'hold';
  await React.act(async () => {button.click(); button.click();});
  await until(() => f.pendingSync.length === 1,'a double click starts a single save while reconnecting');
  assert.equal(f.outbound.some(message => message.command === 'return-room'),false,'return waits for the save');
  peer.isRecovering = () => false;
  f.syncMode = 'auto';
  await React.act(async () => f.native.respond(f.pendingSync.shift()));
 } else if (peer) {
  peer.disconnected=true;
  await until(()=>session.getGameplayNetwork().getSnapshot().returnToRoom,'ended connection offers Return to room');
  await click('#netplayConnectionReturn');
 } else {
  await React.act(async () => assert.equal(await session.requestRuntimeClose(), true));
 }
 await until(()=>!f.fullscreen&&node('#player').classList.contains('room-workspace')&&session.getRuntime().getSnapshot().phase==='prepared','Return to room restores the native title');
 assert.equal(session.getRuntime().getSnapshot().launched,false,'the ended run retires without destroying its engine');
 assert.equal(session.getRuntime().getSnapshot().roomPreview,true);
 assert.equal(session.getRuntime().getSnapshot().epoch,epoch);assert.equal(node('#gameFrame'),frame);
 assert.equal(f.outbound.filter(m=>m.command==='return-room').length,1,'Return ends the failed run even when presentation is already collapsed');
 if (recovery) {
  const departure = f.outbound.findLast(message => message.command === 'return-room');
  assert.equal(departure.leaveRun,true);
  assert.equal(departure.launchSerial,f.outbound.findLast(message => message.command === 'launch').launchSerial);
  assert.equal(session.room.service.getSnapshot().seat,0);
  assert.equal(socket.closes.length,0,'the player stays in the room');
 }
 assert.equal(f.navigations.length,navigations);assert.equal(f.dataReads.length,reads);
 if (peer) peer.disconnected=false;
 await React.act(async()=>socket.message({type:'state',room:{...room,phase:'lobby',seats:room.seats.map(seat=>({...seat,ready:false}))}}));
 await until(()=>!node('#mpReady').disabled,'Relay lobby acknowledgement restores room actions');
 if (replayLocale) await React.act(async () => session.setLocale('zh-CN'));
 const beforeReady=socket.sent.length;
 await click('#mpReady');
 await until(()=>socket.sent.slice(beforeReady).some(message=>message.type==='set-ready'&&message.ready===true),
  'Ready can be submitted through the actual room control',15_000);
 await React.act(async()=>socket.message({type:'start',serial:3,room:{...room,startSerial:3}}));
 await until(()=>f.outbound.filter(m=>m.command==='launch').length===2,'next Start reuses the retained engine',15_000);
 if (['th08', 'th09', 'th10'].includes(game) && !recovery) {
  await React.act(async()=>f.native.emit('first-frame',{launchSerial:firstLaunch}));
  assert.equal(session.getRuntime().getSnapshot().firstFrame,false);
  if (game === 'th08') await checkRoomKeyboard(f,false);
 }
 if (replayLocale) {
  const starts = f.outbound.filter(m => m.command === 'configure' && m.options.netplayMode === 'lan');
  assert.deepEqual(starts.map(m => [m.options.roomReplayLocale, m.language]), [['en', 'ja'], ['zh-CN', 'ja']],
   'each start uses the current launcher locale for replay messages without changing the game language');
 }
 assert.equal(f.outbound.filter(m=>m.command==='return-room').length,1,'new Start consumes the retained native title without a second return');
 assert.equal(session.getRuntime().getSnapshot().epoch,epoch);assert.equal(node('#gameFrame'),frame);
 assert.equal(f.navigations.length,navigations);assert.equal(f.dataReads.length,reads);
 await React.act(async () => f.native.emit('first-frame', firstFrame.th128RoomPath ? {th128RoomPath: 'rtc'} : firstFrame));
 await until(()=>session.getSnapshot().roomLaunchStage===null,'second run presented');
 if (game === 'th09') {
  await React.act(async () => f.native.emit('runtime-info', {launchSerial: firstLaunch, th09Match}));
  assert.deepEqual(reports(), [[2, 0]], 'the previous match cannot score in the next run');
  await React.act(async () => f.native.emit('runtime-info', {launchSerial: f.native.launchSerial, th09Match: {...th09Match, winner: 1}}));
  assert.deepEqual(reports(), [[2, 0], [3, 1]]);
 }
 if (game === 'th09' || game === 'th10') {
  await React.act(async () => f.native.emit('exit', {launchSerial: firstLaunch, status: 'success'}));
  assert.equal(session.getRuntime().getSnapshot().launched, true, 'a late exit cannot close a new run in the same document');
  assert.equal(session.getRuntime().getSnapshot().epoch, epoch);
 }
});

for(const saveFailure of [false,true])test(`actual BrowserLauncher: failed room engine saves before replacement${saveFailure?' and Stay preserves the writer':''}`,async()=>{
 const game='th10',product='th10mp',host=developmentAcquisitionHost([game]);host.shared.netplayRelay='wss://relay.invalid/socket';
 const f=await mountSyncedRoom({initial:`/?game=${product}&mpRoom=1234`,host,seedPackages:[game],seedStorage(storage){
  storage.values.set(api.gamePreferenceStorageKey(product),JSON.stringify({music:'none',options:{thpracEnabled:false}}));
 }});
 const session=api.getTestSession();await until(()=>session.room.service.getSnapshot().preparation?.status==='ready','room native menu prepared',15_000);
 const socket=f.sockets[0],localId=new URL(socket.url).searchParams.get('lobby');
 const room={code:'1234',playerCount:2,difficulty:1,phase:'running',inputDelay:0,adonisMode:0,predictionLimit:8,startSerial:2,
  seats:[{clientId:localId,name:'A',loadout:0,ready:true},{clientId:'peer',name:'B',loadout:1,ready:true}],spectators:[]};
 await React.act(async()=>{socket.message({type:'start',serial:2,room});});
 await until(()=>node('#decisionDialog').open||session.getRuntime().getSnapshot().launched,'room launch music choice');
 if(node('#decisionDialog').open)await click('#decisionConfirm');
 await until(()=>session.getRuntime().getSnapshot().launched,'room player launched',15_000);
 const native=f.native,epoch=session.getRuntime().getSnapshot().epoch,frame=node('#gameFrame');
 native.Module={eaglerOptions:{netplayMode:'lan'}};native.__eaglerNetplayTransport='relay';
 const peer={peers:new Map(),relay:{readyState:1}};
 native[api.multiplayerConfigForProduct(product).peerTransportGlobal]=peer;
 await React.act(async()=>native.emit('first-frame'));
 await until(()=>session.getSnapshot().roomLaunchStage===null,'gameplay is presented before its native engine fails');
 await React.act(async()=>{
  peer.disconnected=true;native.__eaglerNetplayFailed=true;native.__eaglerNetplayError='Game error -6';
  native.emit('error',{error:'Game error -6'});
  socket.message({type:'state',room:{...room,phase:'lobby',seats:room.seats.map(seat=>({...seat,ready:false}))}});
 });
 await until(()=>session.getGameplayNetwork().getSnapshot().returnToRoom,'failed native engine offers Return to room');
 const navigations=f.navigations.length,order=f.order.length;
 if(saveFailure){
  f.syncMode='fail';await click('#netplayConnectionReturn');
  await until(()=>node('#decisionDialog').open,'save failure requires an explicit choice');
  assert.equal(session.getRuntime().getSnapshot().epoch,epoch);assert.equal(f.navigations.length,navigations);
  await click('#decisionCancel');
  assert.equal(session.getRuntime().getSnapshot().epoch,epoch);assert.equal(session.getRuntime().getSnapshot().launched,true);
  assert.equal(session.room.service.getSnapshot().room.code,'1234');assert.equal(f.navigations.length,navigations);
 }
 f.syncMode='hold';await click('#netplayConnectionReturn');
 await until(()=>f.pendingSync.length===1,'replacement waits for the failed engine filesystem to acknowledge sync');
 assert.equal(session.getRuntime().getSnapshot().epoch,epoch);assert.equal(f.navigations.length,navigations);
 assert.equal(f.outbound.some(message=>message.command==='return-room'),false,'a failed engine is not asked to restore its unusable title');
 await React.act(async()=>native.respond(f.pendingSync.shift()));f.syncMode='auto';
 await until(()=>session.room.service.getSnapshot().preparation?.status==='ready'&&session.getRuntime().getSnapshot().epoch!==epoch,'same room prepares a replacement native engine',15_000);
 assert.equal(session.room.service.getSnapshot().room.code,'1234');assert.equal(node('#gameFrame'),frame);
 assert.equal(session.getRuntime().getSnapshot().launched,false);assert.equal(session.getRuntime().getSnapshot().error,null);
 assert.equal(node('#player').classList.contains('room-workspace'),true);
 const closingOrder=f.order.slice(order);assert.ok(closingOrder.indexOf('sync')<closingOrder.indexOf('native-retired'));
 assert.ok(f.navigations.slice(navigations).includes('about:blank'),'the failed native document retires after save acknowledgement');
});

async function pendingRoomMusic() {
 const host=developmentAcquisitionHost(['th06']);host.shared.netplayRelay='wss://relay.invalid/socket';
 const f=await mountBrowser({initial:'/?game=th06mp&mpRoom=1234',host,socketBoundary:true,seedPackages:['th06'],autoReady:false,
  seedStorage(storage){storage.values.set(api.gamePreferenceStorageKey('th06mp'),JSON.stringify({music:'none',options:{touchEnabled:false,thpracEnabled:false}}));}});
 const session=api.getTestSession();
 const socket=f.sockets[0],localId=new URL(socket.url).searchParams.get('lobby');
 await React.act(async()=>{
  socket.open();socket.message({type:'state',room:{code:'1234',playerCount:2,difficulty:1,phase:'lobby',
   seats:[{clientId:localId,name:'A',loadout:0,ready:false},null],spectators:[]}});
 });
 await until(()=>f.native?.envelope,'room program loading',15_000);
 await React.act(async()=>{
  f.native.emit('transfer',{kind:'game',mode:'runtime',loaded:1048576,total:1048576});
  f.native.emit('ready',{roomPreview:true});
 });
 await until(()=>node('#decisionDialog').open,'room music confirmation');
 return {session,f,socket};
}

test('removing a player during the room music prompt shows the reason instead of the old choice', async () => {
  const {session, socket} = await pendingRoomMusic();
  await React.act(async () => {socket.close(4010);});
  await until(() => !session.room.service.getSnapshot().room, 'left the room');
  assert.equal(node('#decisionDialog').open, true);
  assert.equal(node('#decisionTitle').textContent, api.translate(session.getSnapshot().locale, 'lobby.removed'));
  await click('#decisionConfirm');
  assert.equal(node('#decisionDialog').open, false);
  assert.equal(commands().includes('launch'), false);
});

test('cancelling room music preparation closes its transfer and retries the same loaded program',async()=>{
 const {session,f}=await pendingRoomMusic();
 const epoch=session.getRuntime().getSnapshot().epoch,navigations=f.navigations.length,reads=f.dataReads.length;
 assert.equal(node('#transfer').hidden,false);
 await click('#decisionCancel');
 await until(()=>['failed','cancelled'].includes(session.room.service.getSnapshot().preparation?.status),'preparation stopped');
 assert.equal(session.room.service.getSnapshot().preparation.status,'cancelled');
 assert.equal(node('#transfer').hidden,true,'a completed transfer is not left loading after cancellation');
 assert.equal(node('.room-preparation-caption strong').textContent,node('[data-mp-seat="0"] [role="status"]').textContent);
 assert.equal(node('#mpRoomResourceLabel').hidden,true,'the primary cancellation status is not repeated below its heading');
 await click('#mpRoomResourceRetry');
 await until(()=>node('#decisionDialog').open,'retry asks for music consent');
 await click('#decisionConfirm');
 await until(()=>session.room.service.getSnapshot().preparation?.status==='ready','the prepared native menu resumes',15_000);
 assert.equal(node('#transfer').hidden,true);
 assert.equal(session.getRuntime().getSnapshot().epoch,epoch);
 assert.equal(f.navigations.length,navigations,'retry reuses the already loaded native document');
 assert.equal(f.dataReads.length,reads,'retry does not reread completed DATA');
});

test('actual BrowserLauncher: room loading renders authenticated Runtime byte progress across fullscreen changes', async () => {
  const host = developmentAcquisitionHost(['th06']);
  host.shared.netplayRelay = 'wss://relay.invalid/socket';
  const f = await mountSyncedRoom({initial: '/?game=th06mp&mpRoom=1234', host, seedPackages: ['th06'], autoReady: false});
  await until(() => f.native?.envelope, 'room Runtime begins loading', 15_000);
  const native = f.native;
  const locale = api.getTestSession().getSnapshot().locale;
  const report = {kind: 'game', mode: 'runtime', title: 'Program loading', label: 'game.wasm', loaded: 1048576, total: 2097152, speed: 524288};
  await React.act(async () => native.emit('transfer', report));
  assert.equal(node('#transfer').closest('[hidden],[aria-hidden="true"]'), null);
  assert.equal(node('#transferLabel').textContent, 'game.wasm');
  assert.equal(node('#transferAmount').textContent, '1.0 / 2.0 MiB');
  assert.equal(node('#transfer .transfer-bar').getAttribute('aria-valuenow'), '50');
  assert.equal(node('#transferSpeed').textContent, '512 KiB/s');
  await click('.room-workspace-fullscreen');
  assert.equal(f.fullscreen, node('#player'));
  assert.ok(f.fullscreen.contains(node('#transfer')), 'progress stays in the visible fullscreen surface');
  assert.equal(node('#transfer').closest('[hidden],[aria-hidden="true"]'), null);
  await React.act(async () => native.emit('transfer', {...report, loaded: 1572864}));
  assert.equal(node('#transfer .transfer-bar').getAttribute('aria-valuenow'), '75');
  await React.act(async () => native.emit('transfer', {...report, epoch: native.envelope.epoch + 1}));
  assert.equal(node('#transferAmount').textContent, '1.5 / 2.0 MiB', 'a different Runtime cannot replace the active progress');
  await click('#fullscreenToggle');
  assert.equal(f.fullscreen, null, 'a loading title can also exit fullscreen');
  assert.equal(node('#transfer').closest('[hidden],[aria-hidden="true"]'), null);
  assert.equal(node('#transferAmount').textContent, '1.5 / 2.0 MiB');
  await click('#mpLeaveRoom');
  await until(() => api.getTestSession().room.service.getSnapshot().room === null, 'leaving during loading ends membership');
  assertLobbyAddress('th06mp', locale);
  await React.act(async () => native.emit('transfer', report));
  assert.equal(env.document.querySelector('#transfer:not([hidden])'), null, 'a late report cannot reopen progress in the lobby');
});

test('th075 room opens the shared installer directly despite a saved legacy resource mode', async () => {
  const host = developmentAcquisitionHost(['th075']);
  host.shared.netplayRelay = 'wss://relay.invalid/socket';
  host.games.th075.th075MultiplayerAssets = {path: 'assets/th075mp/' + 'a'.repeat(64) + '.json', sha256: 'a'.repeat(64)};
  const initial = '/en.html?game=th075mp&mpRoom=1234';
  const f = await mountBrowser({initial, host, holdHost: true, socketBoundary: true, nativeRoomPreview: true,
    seedStorage: storage => storage.values.set('eagler-touhou-th075mp-resource-mode-v1', 'lazy'),
    fetchBoundary(url) {if (url.pathname === '/fixture-th075.data') return new Response('', {status: 503});}});
  const sharedFonts = importPackageFile('th06', 'original', strToU8('ttcf'));
  await React.act(async () => api.installParsedPackageZip(await api.parsePackageZip(sharedFonts)));
  await acceptHeldHost(f);
  const socket = f.sockets[0], id = new URL(socket.url).searchParams.get('lobby');
  const room = {code: '1234', playerCount: 2, difficulty: 1, phase: 'lobby', startSerial: 0, spectators: [],
    seats: [{clientId: 'peer', name: 'A', loadout: 0, ready: true}, {clientId: id, name: 'B', loadout: 1, ready: false}]};
  await React.act(async () => {socket.open(); socket.message({type: 'state', room});});
  await until(() => env.document.querySelector('[data-install-action="download"]:enabled'), 'shared resource installer');
  let requested = false;
  node('.game-install-dialog input[type=file]').addEventListener('click', () => {requested = true;});
  assert.equal(node('[data-install-action="import"]').textContent.trim(), api.translate('en', 'action.import'));
  await click('[data-install-action="import"]');
  assert.ok(requested, 'room import opens the file picker');
  const downloaded = () => f.fetches.some(({url}) => url.endsWith('/fixture-th075.data'));
  assert.equal(downloaded(), false);
  assert.equal(node('#mpReady').disabled, true);
  await click('.game-install-dialog .ui-kit-dialog-close');
  await until(() => env.document.querySelector('#mpRoomResourceRetry:not([hidden])'), 'can retry without leaving');
  assert.equal(currentUrl(), initial);
  assert.equal(env.document.querySelector('.game-install-dialog'), null);
  await click('#mpRoomResourceRetry');
  await until(() => env.document.querySelector('[data-install-action="download"]:enabled'), 'installer available again');
  assert.equal(node('[data-install-action="download"]').textContent.trim(), api.translate('en', 'action.download'));
  await click('[data-install-action="download"]');
  await until(() => downloaded() && !node('#mpRoomResourceRetry').hidden, 'failed download can be retried');
  assert.equal(node('#mpRoomCode').textContent, '1234');
  assert.equal(node('#mpReady').disabled, true);
  assert.equal(socket.sent.some(message => message.type === 'resource-progress' && message.status === 'ready'), false);
  assert.ok(socket.sent.some(message => message.type === 'resource-progress' && message.status === 'failed'));
});

for(const game of multiplayerGames)test(`${game} prepared room title stays visible when entering fullscreen before a match starts`,async()=>{
 const fixture=mountedRoomFixture(game);
 const f=await mountSyncedRoom({initial:'/?game='+game+'mp&mpRoom=1234',...fixture,nativeRoomPreview:true}),session=api.getTestSession();
 await until(()=>session.room.service.getSnapshot().preparation?.status==='ready','native menu presented',15_000);
 assert.equal(session.getRuntime().getSnapshot().roomPreview,true);assert.equal(session.getRuntime().getSnapshot().launched,false);
 if (game === 'th075') assert.deepEqual(f.dataReads, [[...strToU8('catalog')]]);
 const frame=node('#gameFrame'),epoch=session.getRuntime().getSnapshot().epoch,navigations=f.navigations.length;
 await click('.room-workspace-fullscreen');
 assert.equal(f.fullscreen,node('#player'));assert.equal(node('#player').getAttribute('aria-hidden'),'false');
 assert.equal(node('#player').classList.contains('open'),true);assert.equal(node('#gameFrame'),frame);
 assert.equal(session.getRuntime().getSnapshot().epoch,epoch);assert.equal(f.navigations.length,navigations);
 await click('#fullscreenToggle');
 assert.equal(f.fullscreen,null);assert.equal(node('#player').classList.contains('room-workspace'),true);
 assert.equal(node('#player').getAttribute('aria-hidden'),'false');
});


test('actual BrowserLauncher: save choice runs after native preparation and before the first launch', async () => {
  const registration = 'v1/me/cloud-saves/th06/sessions';
  const {requests} = enableCloudSessions({
    pending: [{product: 'th06', deviceId: '550e8400-e29b-41d4-a716-446655440000', runId: '550e8400-e29b-41d4-a716-446655440001',
      baseRevision: 0, startedAt: '2026-11-06T00:00:00.000Z'}],
  });
  const f = await mountBrowser({autoReady: false, seedPackages: ['th06']});
  await until(() => api.testAccountSession.getSnapshot().status === 'member', 'the signed-in player can review saves');
  await start();
  await until(() => f.native?.envelope && requests.includes('v1/me/cloud-saves'), 'cloud preflight overlaps game loading');
  const session = api.getTestSession();
  const otherDevice = api.translate(session.getSnapshot().locale, 'cloudSave.otherPlayTitle');
  const asking = () => node('#decisionDialog').open && node('#decisionTitle').textContent === otherDevice;
  assert.equal(asking(), false, 'save review waits for game preparation');
  await React.act(async () => f.native.emit('ready'));
  await until(asking, 'the player must confirm the unfinished save on another device');
  assert.equal(session.getRuntime().getSnapshot().ready, true);
  assert.equal(commands().includes('launch'), false, 'the game must wait for the player');
  assert.equal(requests.includes(registration), false, 'a pending choice cannot register a new run');
  await click('#decisionConfirm');
  await until(() => session.getRuntime().getSnapshot().launched && requests.includes(registration),
    'the browser save starts and registers this run');
  assert.equal(commands().filter(command => command === 'launch').length, 1);
});

test('game settings open all sections by default and remember manual collapse', async () => {
  await mountBrowser({initial:'/?game=th06&lang=en'});
  await click('#gameSettingsOpen');
  const settings='.book-game-detail-settings';
  for (const selector of ['#displayOptions .options-group-head','.input-settings-heading','#mobileOptionsToggle','#audioOptions .options-group-head','#fileOptions .options-group-head','#advancedOptions .options-group-head']) {
    assert.equal(node(settings+' '+selector).getAttribute('aria-expanded'),'true',selector);
  }
  await click(settings+' #fileOptions .options-group-head');
  assert.equal(node(settings+' #fileOptions .options-group-head').getAttribute('aria-expanded'),'false');
  await click('.book-game-settings-back');
  await click('#gameSettingsOpen');
  assert.equal(node(settings+' #fileOptions .options-group-head').getAttribute('aria-expanded'),'false');
});

 test('loading artwork has readable fallback while assets stall and recovers after load',async()=>{
  const element=env.document.createElement('div');
  element.innerHTML='<strong class="loading-activity-status"><span class="sr-only">Loading</span><img src="https://assets.invalid/slow.svg"></strong>';
  env.document.body.append(element);
  const image=element.querySelector('img'), label=element.querySelector('span');
  Object.defineProperty(image,'complete',{value:false,configurable:true});
  Object.defineProperty(image,'naturalWidth',{value:128,configurable:true});
  image.decode=()=>Promise.resolve();
  const dispose=api.prepareLoadingActivity(element);
  try {
    await new Promise(resolve=>setTimeout(resolve,2100));
    assert.equal(element.dataset.assetsReady,'fallback');
    assert.equal(label.classList.contains('sr-only'),false);
    image.dispatchEvent(new env.window.Event('load'));await tick();
    assert.equal(element.dataset.assetsReady,'true');
    assert.equal(label.classList.contains('sr-only'),true);
  } finally {dispose();element.remove();}
 });

 test('loading artwork keeps its status when an asset fails',async()=>{
  const element=env.document.createElement('div');
  element.innerHTML='<strong class="loading-activity-status"><span class="sr-only">Loading</span><img src="https://assets.invalid/missing.svg"></strong>';
  env.document.body.append(element);
  const image=element.querySelector('img');
  Object.defineProperty(image,'complete',{value:true});
  Object.defineProperty(image,'naturalWidth',{value:0});
  const dispose=api.prepareLoadingActivity(element);await tick();
  assert.equal(element.dataset.assetsReady,'fallback');
  assert.equal(element.querySelector('span').classList.contains('sr-only'),false);
  dispose();element.remove();
 });

 test('loading artwork waits for every decode and ignores disposal',async()=>{
  const element=env.document.createElement('div');env.document.body.append(element);
  const images=[0,1].map(i=>{const image=env.document.createElement('img');image.src='https://assets.invalid/'+i;Object.defineProperty(image,'complete',{value:false,configurable:true});Object.defineProperty(image,'naturalWidth',{value:128});element.append(image);return image;});
  let release;images[0].decode=()=>Promise.resolve();images[1].decode=()=>new Promise(resolve=>{release=resolve;});
  const dispose=api.prepareLoadingActivity(element);
  images[0].dispatchEvent(new env.window.Event('load'));await tick();assert.equal(element.dataset.assetsReady,'false');
  images[1].dispatchEvent(new env.window.Event('load'));await tick();assert.equal(element.dataset.assetsReady,'false');
  release();await tick();assert.equal(element.dataset.assetsReady,'true');dispose();
  element.dataset.assetsReady='false';let settle;Object.defineProperty(images[0],'complete',{value:true,configurable:true});
  images[0].decode=()=>new Promise(resolve=>{settle=resolve;});const cancel=api.prepareLoadingActivity(element);cancel();settle();await tick();assert.equal(element.dataset.assetsReady,'false');
  element.remove();
 });

test('the settings switch also switches the live input owners and touch editor in both directions', async () => {
  const f = await mountBrowser({mobileDevice: true, seedStorage(storage) {
    storage.values.delete(api.gamePreferenceStorageKey('th06'));
  }});
  const session = api.getTestSession();
  await click('#gameSettingsOpen');
  const toggle = '#useGlobalSettings';
  assert.equal(node(toggle).getAttribute('aria-checked'), 'true');
  const {keyboardPreferences: keyboard, gamepad, preferences, touchLayout: layout} = session;
  const controls = ['fire','focus','bomb','joystick','escape','restart','function','thpracTab','thpracMenu'];
  const defaults = {controls:Object.fromEntries(controls.map((key,priority)=>[key,{x:.3,y:.5,scale:1,priority}])),viewport:{x:0}};
  const edit = x => {
    layout.begin('landscape', defaults, ['bomb']);
    layout.updateControl('bomb',{x});
    layout.save();
  };
  await React.act(async () => {
    keyboard.selectLayout('wasd');
    gamepad.setEnabled(true);
    preferences.setQuickChatVolume(56);
    edit(.25);
  });
  await click(toggle);
  assert.equal(node(toggle).getAttribute('aria-checked'), 'false');
  assert.equal(layout.getSnapshot().saved.profiles.landscape.controls.bomb.x,.25);
  assert.equal(keyboard.getLayoutSnapshot().selected, 'wasd');
  assert.equal(gamepad.getSnapshot().enabled,true);
  await React.act(async () => {
    keyboard.selectLayout('arrows');
    gamepad.setEnabled(false);
    preferences.setQuickChatVolume(17);
    edit(.65);
  });
  await click(toggle);
  assert.equal(layout.getSnapshot().saved.profiles.landscape.controls.bomb.x,.25);
  assert.equal(keyboard.getLayoutSnapshot().selected,'wasd');
  assert.equal(gamepad.getSnapshot().enabled,true);
  assert.equal(preferences.getSnapshot().quickChatVolume,56);
  await click(toggle);
  assert.equal(layout.getSnapshot().saved.profiles.landscape.controls.bomb.x,.65);
  assert.equal(keyboard.getLayoutSnapshot().selected,'arrows');
  assert.equal(gamepad.getSnapshot().enabled,false);
  assert.equal(preferences.getSnapshot().quickChatVolume,17);
  assert.equal(f.storage.getItem('eagler-touhou-use-global-v1-th06'),'0');
});
