import {authoredSourcesPlugin} from './authored-sources.mjs';
/** Main-derived metadata service contract, synthetic fetch/readonly IDB ports.
 * This does not establish real network, IndexedDB persistence or browser behavior.
 * Main authorities: app:1395–1490,1924–1936,1988–1998,4299–4317;
 * original test-remote-metadata and test-language-catalog assertions stay intact.
 */
import {test, beforeAll as before, afterAll as after, vi} from 'vitest';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {resolveBunExecutable} from '../../host/lib/bun-environment.mjs';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {build} from 'esbuild';

const project = fileURLToPath(new URL('../../', import.meta.url));
let work, createMetadataService;
before(async () => {
  await mkdir(resolve(project, '.cache'), {recursive: true});
  work = await mkdtemp(resolve(project, '.cache/react-main-metadata-'));
  const outfile = resolve(work, 'actual-service.mjs');
  await build({absWorkingDir: project, entryPoints: ['app/services/metadata.ts'], outfile,
    bundle: true, platform: 'node', format: 'esm', packages: 'external', logLevel: 'silent',
    plugins: [authoredSourcesPlugin(project)],
  });
  ({createMetadataService} = await import(pathToFileURL(outfile).href));
});
after(async () => {if (work) await rm(work, {recursive: true, force: true});});
const flush = async () => {for (let i = 0; i < 15; i++) await Promise.resolve();};
const hash = 'a'.repeat(64);
const pack = {url: 'lang-en.zip', bytes: 123, sha256: hash, runtimeVersion: 'runtime-v1'};
const hostGame = (game, extra = {}) => ({runtime: `runtime/${game}/${game}.html`,
  gameData: {version: `sha256-${hash}`, layout: `sha256-${'b'.repeat(64)}`, path: `${game}.data`, bytes: 1, sha256: hash},
  music: {midi: {files: []}}, ...extra});
const host = (games = {th06: hostGame('th06')}, shared = {}) => ({schema: 'eagler-touhou/site-manifest/1',
  protocol: 'eagler-touhou/1', profile: 'web-validation-test',
  shared: {resourceMode: 'hosted', vanillaFont: '../shared/msgothic.ttc', unicodeFont: '../shared/unifont.otf', ...shared}, games});
const catalog = {schema: 'eagler-touhou/release-catalog/1', games: {th06: {revision: 'published-r1', descriptor: 'th06.package.json'}}};
function network(hostValue = host(), catalogValue = catalog) {
  const calls = [];
  return {calls, fetch: async (url, init) => {
    const file = new URL(url).pathname.split('/').at(-1); calls.push({url: String(url), init});
    const value = file === 'site-manifest.json' ? hostValue : catalogValue;
    if (value instanceof Error) throw value;
    return {ok: true, status: 200, json: async () => value};
  }};
}
function fixture(net = network(), extra = {}) {
  return createMetadataService({baseUrl: 'https://launcher.invalid/deploy/index.html?game=th06',
    fetchImpl: net.fetch, storage: null, indexedDBFactory: {open() {throw new Error('Synthetic IDB unavailable');}},
    translate: (locale, key, params) => `${locale}:${key}${params ? ':' + JSON.stringify(params) : ''}`,
    webAudioAvailable: true, webMidiAvailable: false, mobile: false, ...extra});
}
/** Only the actual Package Store read protocol is implemented. There is no write
 * API, migration, fake service replacement or claim of durable IDB behavior. */
function readonlyIdb() {
  const owner = {mode: 'auto', generation: null, requests: [], closed: 0, transactions: [],
    open() {
      if (owner.mode === 'error') throw new Error('Synthetic IDB read failure');
      const request = {}, {generation, beauty} = owner;
      const db = {close() {owner.closed++;}, transaction(stores, mode) {
        assert.equal(mode, 'readonly'); owner.transactions.push({stores, mode});
        const transaction = {objectStore(name) {return {get(key) {
          const query = {};
          const visual = Array.isArray(key) && (key[1] === 'beauty' || key[1] === beauty?.id);
          const installed = visual ? beauty : generation;
          const game = Array.isArray(key) ? key[0] : key;
          const value = installed?.game !== game ? null : name === 'installations'
            ? {currentGeneration: installed.id} : key[1] === installed.id ? installed : null;
          const respond = () => queueMicrotask(() => {query.onsuccess?.({target: {result: value}}); queueMicrotask(() => transaction.oncomplete?.());});
          if (name === 'installations' && key === owner.hold) {owner.hold = null; owner.release = respond;}
          else respond();
          return query;
        }};}};
        return transaction;
      }};
      const pending = {succeed() {request.onsuccess?.({target: {result: db}});}, fail() {request.error = new Error('Synthetic IDB read failure'); request.onerror?.();}};
      owner.requests.push(pending);
      if (owner.mode === 'auto') queueMicrotask(pending.succeed);
      return request;
    },
  };
  return owner;
}
function generation(revision = 'installed-r1', game = 'th06') {
  return {id: `gen-${revision}`, game, descriptor: {schema: 'eagler-touhou/package/1', game, revision,
    runtimeRequirement: {protocol: 'eagler-touhou/1', target: game, dataFile: 'data'}, base: {files: ['data']},
    components: {ogg: {type: 'ogg', files: ['ogg-1']}, language: {type: 'language', entries: [{id: 'lang_zh-hant', file: 'lang-zh'}]}},
    files: {data: {source: 'game.data', target: '/game.data', revision: 'data-r1'},
      'ogg-1': {source: 'one.ogg', target: '/bgm/one.ogg', revision: 'ogg-r1', bytes: 1},
      'lang-zh': {source: 'lang-zh.zip', target: '/language/lang-zh.zip', revision: 'lang-r1', bytes: 456}}},
    files: {'ogg-1': {objectId: 'obj-ogg'}, 'lang-zh': {objectId: 'obj-zh'}}};
}

test('metadata: construction is side-effect free; concurrent initialize shares actual work', async () => {
  const net = network(), service = fixture(net);
  assert.equal(service.getSnapshot().phase, 'idle'); assert.equal(net.calls.length, 0);
  let notifications = 0; const unsubscribe = service.subscribe(() => notifications++);
  const first = service.initialize(), second = service.initialize(); assert.equal(first, second);
  await first; assert.equal(net.calls.length, 2); assert.equal(service.getSnapshot().phase, 'ready');
  assert.ok(notifications >= 2); unsubscribe(); service.dispose();
});
test('th16 restores the built-in practice option only for its verified published program', async () => {
  const digest = bytes => createHash('sha256').update(bytes).digest('hex');
  for (const {supported, corrupt, testBuild, available} of [
    {supported: true, corrupt: false, testBuild: true, available: true},
    {supported: true, corrupt: true, testBuild: true, available: false},
    {supported: false, corrupt: false, testBuild: true, available: false},
    {supported: true, corrupt: false, testBuild: false, available: false},
  ]) {
    const payload = JSON.stringify({game: 'th16', protocol: 'eagler-touhou/1', features: {thprac: supported}});
    const files = [{path: 'manifest.json', bytes: Buffer.byteLength(payload), sha256: digest(payload)},
      {path: 'th16.html', bytes: 1, sha256: hash}];
    const generation = digest(JSON.stringify(['eagler-touhou/runtime-generation/1', 'th16.html',
      files.map(({path, bytes, sha256}) => [path, bytes, sha256])]));
    const runtime = `runtime/th16/${generation}/th16.html?hosted=1`;
    const manifest = host({th16: hostGame('th16', {runtime, features: {thprac: false, focusHitbox: false},
      gameData: {...hostGame('th16').gameData, path:'th16.dat'}})}, {runtimeManifest:'runtime-manifest.json'});
    const net = network(manifest), calls = [];
    const fetchImpl = async (url, init) => {
      const path = new URL(url).pathname;
      calls.push(path);
      if (path === '/deploy/runtime-manifest.json') return Response.json({schema:'eagler-touhou/runtime-manifest/1',
        protocol:'eagler-touhou/1', groups:[{root:'runtime/th16/', current:{generation, entry:'th16.html', files}, previous:[]}]});
      if (path === `/deploy/runtime/th16/${generation}/manifest.json`) return new Response(corrupt ? payload + ' ' : payload);
      return net.fetch(url, init);
    };
    const service = fixture(net, {testBuild, fetchImpl});
    await service.initialize();
    assert.deepEqual(service.settingsContext('th16','en').hostFeatures, {thprac: available, focusHitbox: false});
    assert.equal(calls.includes('/deploy/runtime-manifest.json'), testBuild);
    assert.equal(service.getSnapshot().siteManifest.games.th16.runtime, runtime);
    assert.equal(manifest.games.th16.features.thprac, false);
    service.dispose();
  }
});
test('TH03 multiplayer pause languages do not depend on the solo story packs', async () => {
  const service = fixture(network(host({th03: hostGame('th03', {
    languageOptions:[{id:'ja', title:'Japanese', pack:null}],
  })})));
  await service.initialize();
  const room = service.settingsContext('th03mp','en').languages;
  assert.deepEqual(room.map(entry=>entry.id).sort(),['ja','lang_en','lang_zh-hans','lang_zh-hant']);
  assert.ok(room.every(entry=>entry.pack===null&&!entry.packageFile));
  assert.deepEqual(service.settingsContext('th03','en').languages.map(entry=>entry.id),['ja']);
  service.dispose();
});
for (const fail of ['host', 'catalog', 'both']) test(`metadata: ${fail} failure preserves independent successful authority`, async () => {
  const net = network(fail === 'host' || fail === 'both' ? new Error('host offline') : host(),
    fail === 'catalog' || fail === 'both' ? new Error('catalog offline') : catalog);
  const service = fixture(net); await service.initialize(); const snapshot = service.getSnapshot();
  assert.equal(snapshot.phase, 'ready'); assert.equal(snapshot.siteManifest !== null, fail === 'catalog');
  assert.equal(snapshot.releaseCatalog !== null, fail === 'host'); assert.equal(snapshot.metadataErrors.length, fail === 'both' ? 2 : 1);
  for (const call of net.calls) {assert.equal(call.init.cache, 'no-store'); assert.ok(call.init.signal instanceof AbortSignal); assert.match(call.url, /^https:\/\/launcher.invalid\/deploy\/(site-manifest|release-catalog).json$/);}
  service.dispose();
});

test('metadata: 12-second deadline aborts both requests and reports original localized timeout key', async t => {
  vi.useFakeTimers({toFake: ['setTimeout']});
  t.onTestFinished(() => vi.useRealTimers());
  const calls = [];
  const service = fixture({fetch: (url, init) => new Promise((_resolve, reject) => {
    calls.push({url, init}); init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
  })}, {locale: () => 'en'});
  const pending = service.initialize(); vi.advanceTimersByTime(11999); await flush();
  assert.equal(service.getSnapshot().phase, 'loading'); assert.ok(calls.every(call => !call.init.signal.aborted));
  vi.advanceTimersByTime(1); await pending;
  assert.equal(service.getSnapshot().metadataErrors.length, 2); assert.ok(calls.every(call => call.init.signal.aborted));
  for (const error of service.getSnapshot().metadataErrors) assert.match(error.message, /^en:runtime.requestTimeoutDetail:.*"seconds":12/);
  service.dispose();
});

test('metadata: slow local hints do not block remote ready; readonly results hydrate later', async () => {
  const idb = readonlyIdb(); idb.mode = 'hold'; idb.generation = generation();
  const service = fixture(network(), {indexedDBFactory: idb}); await service.initialize();
  assert.equal(service.getSnapshot().phase, 'ready'); assert.equal(service.getSnapshot().installed.size, 0);
  assert.ok(idb.requests.length > 1); for (const request of idb.requests) request.succeed(); await flush();
  assert.equal(service.getSnapshot().installed.get('th06').descriptor.revision, 'installed-r1');
  assert.ok(idb.transactions.every(transaction => transaction.mode === 'readonly')); service.dispose();
});

test('metadata: initial empty hints publish together and repeated initialization still reads both versions', async () => {
  const idb = readonlyIdb(), service = fixture(network(), {indexedDBFactory: idb});
  const events = [];
  service.subscribe(() => events.push(service.getSnapshot()));
  await service.initialize(); await flush(); await flush();
  const games = service.getSnapshot().installedChecked.size;
  assert.ok(games > 1);
  assert.equal(idb.transactions.length, games * 2);
  const first = events.length;
  events.length = 0;
  await service.initialize(); await flush(); await flush();
  assert.equal(idb.transactions.length, games * 4);
  assert.deepEqual(events.map(value => value.phase), ['loading', 'ready']);
  assert.equal(first, 3, 'loading, ready and one batch of empty hints');
  events.length = 0;
  await service.refreshInstalled('th06');
  assert.equal(events.length, 1, 'an explicit refresh still notifies even if empty');
  await service.refreshInstalled();
  assert.equal(events.length, games + 1);
  service.dispose();
});

test('metadata: held empty hints cannot delay installation changes or overwrite a newer explicit read', async () => {
  const idb = readonlyIdb(), service = fixture(network(), {indexedDBFactory: idb});
  idb.generation = generation('old');
  await service.refreshInstalled('th06');
  idb.generation = generation('also-installed', 'th09');
  idb.beauty = generation('visual');
  idb.beauty.descriptor.gameVersion = 'beauty';
  idb.hold = 'th07';
  await service.initialize(); await flush(); await flush();
  assert.equal(service.getSnapshot().phase, 'ready');
  assert.equal(service.getSnapshot().installed.has('th06'), false);
  assert.equal(service.getSnapshot().beautyInstalled.has('th06'), true);
  assert.equal(service.getSnapshot().installed.get('th09')?.id, 'gen-also-installed');
  idb.generation = generation('new', 'th08');
  await service.refreshInstalled('th08');
  assert.equal(service.getSnapshot().installed.get('th08')?.id, 'gen-new');
  idb.release(); await flush(); await flush();
  assert.equal(service.getSnapshot().installed.get('th08')?.id, 'gen-new');
  assert.ok(service.getSnapshot().installedChecked.has('th07'));
  idb.beauty = null;
  await service.initialize(); await flush(); await flush();
  assert.equal(service.getSnapshot().beautyInstalled.has('th06'), false);
  service.dispose();
});

test('metadata: delayed empty hints respect version changes, newer requests and disposal', async () => {
  const idb = readonlyIdb();
  let selected = 'original';
  const service = fixture(network(), {indexedDBFactory: idb, getGameVersion: id => id === 'th06' ? selected : 'original'});
  idb.hold = 'th07';
  await service.initialize(); await flush();
  const finishScan = idb.release;
  selected = 'beauty';
  idb.hold = 'th08';
  const newer = service.refreshInstalled('th08'); await flush();
  finishScan(); await flush(); await flush();
  const checked = service.getSnapshot().installedChecked;
  assert.ok(checked.has('th07'));
  assert.equal(checked.has('th06'), false, 'the selected version changed');
  assert.equal(checked.has('th08'), false, 'a newer read is still pending');
  idb.release(); await newer;
  assert.ok(service.getSnapshot().installedChecked.has('th08'));
  idb.hold = 'th07';
  await service.initialize(); await flush();
  const before = service.getSnapshot();
  service.dispose(); idb.release(); await flush(); await flush();
  assert.equal(service.getSnapshot(), before);
});

test('metadata: failed hint refresh preserves prior value; successful empty read removes it', async () => {
  const idb = readonlyIdb(); idb.generation = generation(); const service = fixture(network(), {indexedDBFactory: idb});
  await service.refreshInstalled('th06'); const prior = service.getSnapshot().installed.get('th06'); assert.ok(prior);
  idb.mode = 'error'; await service.refreshInstalled('th06'); assert.equal(service.getSnapshot().installed.get('th06'), prior);
  idb.mode = 'auto'; idb.generation = null; await service.refreshInstalled('th06'); assert.equal(service.getSnapshot().installed.has('th06'), false); service.dispose();
});

test('metadata: latest per-game read wins and dispose prevents stale read/network publication', async () => {
  const idb = readonlyIdb(); idb.mode = 'hold'; idb.generation = generation('old');
  const service = fixture(network(), {indexedDBFactory: idb}); const old = service.refreshInstalled('th06');
  idb.generation = generation('new'); const current = service.refreshInstalled('th06');
  idb.requests[1].succeed(); await current; idb.requests[0].succeed(); await old;
  assert.equal(service.getSnapshot().installed.get('th06').descriptor.revision, 'new');
  idb.requests.at(-1).succeed(); await flush(); // settle the optional beauty hint independently
  idb.generation = generation('after-dispose'); const stale = service.refreshInstalled('th06'), snapshot = service.getSnapshot();
  service.dispose(); idb.requests.at(-1).succeed(); await stale; assert.equal(service.getSnapshot(), snapshot);
  const calls = [], deferred = [];
  const net = {fetch: (url, init) => new Promise(resolve => {calls.push({url, init}); deferred.push(() => resolve({ok: true, json: async () => String(url).includes('site-manifest') ? host() : catalog}));})};
  const other = fixture(net); const pending = other.initialize(); const loading = other.getSnapshot(); other.dispose();
  assert.ok(calls.every(call => call.init.signal.aborted)); deferred.forEach(resolve => resolve()); await pending;
  assert.equal(other.getSnapshot(), loading); await other.initialize(); assert.equal(calls.length, 2);
});

test('metadata: host publication, test-only product and multiplayer-runtime filters retain main policy', async () => {
  const published = host({th06: hostGame('th06'), th07: hostGame('th07', {multiplayerRuntime: 'runtime/th07/mp.html'}),
    th075: hostGame('th075', {multiplayerRuntime: 'runtime/th075/mp.html'}),
    th14: hostGame('th14', {gameData: {...hostGame('th14').gameData, path: 'th14.dat'}, multiplayerRuntime: 'runtime/th14/mp.html'}),
    th17: hostGame('th17', {
      gameData: {...hostGame('th17').gameData, path: 'th17.dat'}, multiplayerRuntime: 'runtime/th17/mp.html',
    }), th20: hostGame('th20')});
  const testProducts = ['th20'];
  const normal = fixture(network(published));
  for (const product of testProducts) assert.equal(normal.getSnapshot().products.includes(product), false);
  await normal.initialize();
  assert.deepEqual(normal.getSnapshot().products, ['th06', 'th07', 'th075', 'th14', 'th17', 'th07mp', 'th075mp', 'th14mp', 'th17mp']);
  normal.dispose();
  for (const extra of [{testBuild: true}, {baseUrl: 'https://launcher.invalid/deploy/?test'}]) {
    const service = fixture(network(published), extra); await service.initialize();
    for (const product of testProducts) assert.ok(service.getSnapshot().products.includes(product));
    service.dispose();
  }
  const hostTest = fixture(network({...published, shared: {...published.shared, testBuild: true}})); await hostTest.initialize();
  for (const product of testProducts) assert.ok(hostTest.getSnapshot().products.includes(product));
  hostTest.dispose();
});

test('published experimental games and multiplayer runtimes require the visibility preference', async () => {
  const experimental = ['th01', 'th02', 'th04', 'th13', 'th19', 'th20', 'hsob'];
  const multiplayer = ['th01', 'th02', 'th04', 'th13', 'th19'];
  const games = Object.fromEntries(experimental.map(game => [game, hostGame(game,
    multiplayer.includes(game) ? {multiplayerRuntime: `runtime/${game}/mp.html`} : {})]));
  games.th03 = hostGame('th03', {multiplayerRuntime: 'runtime/th03/mp.html'});
  games.th19.gameData.path = 'th19.dat';
  const runtime = `runtime/th19/${hash}/th19.html`;
  games.th19.runtime = runtime;
  games.hsob.offlineCompatibility = {schema: 'eagler-touhou/offline-game-pack/1', requiredShared: ['/msgothic.ttc'],
    runtimeCompatibility: {protocol: 'eagler-touhou/1', dataLayout: games.hsob.gameData.layout, versionSource: 'offline-pack'},
    languages: {source: 'offline-pack', baseline: ['ja']}};
  const regular = ['th03', 'th03mp'];
  const products = [...experimental, ...multiplayer.map(game => `${game}mp`)];
  for (const testBuild of [false, true]) {
    const service = fixture(network(host(games)), {testBuild});
    const initial = service.getSnapshot().products;
    assert.ok(initial.includes('th07'));
    for (const product of regular) assert.ok(initial.includes(product), product);
    for (const product of products) assert.equal(initial.includes(product), testBuild, product);
    await service.initialize();
    const {siteManifest, siteManifestError, products: visible} = service.getSnapshot();
    assert.equal(siteManifestError, null);
    assert.ok(siteManifest);
    assert.equal(siteManifest.games.th07, undefined);
    assert.equal(siteManifest.games.th19.runtime, runtime);
    assert.equal(siteManifest.games.th19.multiplayerRuntime, 'runtime/th19/mp.html');
    assert.deepEqual([...visible].sort(), [...regular, ...(testBuild ? products : [])].sort());
    service.dispose();
  }
});

test('local manifest types retain the selected game and its room capabilities', async () => {
  const source = resolve(work, 'local-catalog.mts');
  await writeFile(source, `
    import {createLocalProductManifest, PRODUCT_GAMES} from '../../src/contracts/product-catalog.mts';
    const games = createLocalProductManifest().games;
    const catalog: typeof PRODUCT_GAMES = games;
    const number: '17' = games.th17.number;
    const room: typeof PRODUCT_GAMES.th17.multiplayerRuntime = games.th17.multiplayerRuntime;
    const wait: true = games.th11.multiplayer.waitOnInputLoss;
    // @ts-expect-error TH20 has no multiplayer entry.
    games.th20.multiplayerRuntime;
  `);
  execFileSync(resolveBunExecutable(), ['--bun', 'run', 'tsc', '--noEmit', '--strict', '--skipLibCheck',
    '--allowImportingTsExtensions', '--module', 'nodenext', '--target', 'es2022', source],
  {cwd: project, stdio: 'inherit'});
});

test('an invalid site manifest leaves the local catalog available for browsing', async () => {
  const service = fixture(network(host({th03: hostGame('th03', {runtime: ''})})));
  await service.initialize();
  const snapshot = service.getSnapshot();
  assert.ok(snapshot.siteManifestError);
  assert.equal(snapshot.siteManifest, null);
  assert.ok(snapshot.products.includes('th07'));
  service.dispose();
});

test('TH128 room product requires the pinned local preview Host and a loopback Relay', async () => {
  const layout = `sha256-${'b'.repeat(64)}`, lang = 'lang_zh-hans';
  const game = hostGame('th128', {runtime: `runtime/th128/${hash}/th128.html`,
    multiplayerRuntime: `runtime/th128/multiplayer/${hash}/th128.html`,
    gameData: {...hostGame('th128').gameData, path: 'th128.dat', layout},
    languageOptions: [{id: lang, pack: null}], languages: [],
    offlineCompatibility: {schema: 'eagler-touhou/offline-game-pack/1', requiredShared: [],
      runtimeCompatibility: {protocol: 'eagler-touhou/1', dataLayout: layout, versionSource: 'offline-pack'},
      languages: {source: 'offline-pack', baseline: [lang]}}});
  const manifest = {schema: 'eagler-touhou/site-manifest/1', protocol: 'eagler-touhou/1', profile: 'th128-multiplayer-local-preview',
    shared: {resourceMode: 'import', testBuild: true, runtimeManifest: 'runtime-manifest.json', netplayRelay: 'ws://127.0.0.1:49285/'}, games: {th128: game}};
  const own = 'http://127.0.0.1:49284/deploy/';
  for (const [published, baseUrl, expected] of [[manifest, own, true], [manifest, 'https://public.invalid/?test', false],
    [{...manifest, profile: 'web-validation-test'}, own, false],
    [{...manifest, shared: {...manifest.shared, netplayRelay: 'wss://public.invalid/'}}, own, false],
    [{...manifest, shared: {...manifest.shared, netplayRelayFallbacks: ['wss://public.invalid/']}}, own, false],
    [{...manifest, shared: {...manifest.shared, netplayRelay: undefined}}, own, false]]) {
    const service = fixture(network(published), {baseUrl, testBuild: true});
    assert.equal(service.getSnapshot().products.includes('th128mp'), false, 'boot must not advertise the room');
    await service.initialize();
    assert.equal(service.getSnapshot().products.includes('th128mp'), expected);
    service.dispose();
  }
});

test('visibility mode shows test products while metadata and Runtime identities stay on the same publication', async () => {
  const published = host({th06: hostGame('th06'), th075: hostGame('th075', {multiplayerRuntime: 'runtime/th075/mp.html'}),
    th20: hostGame('th20')});
  const snapshots = [];
  for (const testBuild of [false, true]) {
    const net = network(published), service = fixture(net, {testBuild});
    await service.initialize();
    snapshots.push(service.getSnapshot());
    assert.deepEqual(net.calls.map(call => new URL(call.url).pathname).sort(), [
      '/deploy/release-catalog.json', '/deploy/site-manifest.json',
    ]);
    assert.ok(net.calls.every(call => !new URL(call.url).pathname.includes('/beta/')));
    assert.equal(service.getSnapshot().releaseCatalog.games.th06.descriptor, 'th06.package.json');
    assert.equal(service.getSnapshot().siteManifest.games.th06.runtime, 'runtime/th06/th06.html');
    assert.equal(service.getSnapshot().products.includes('th20'), testBuild);
    assert.ok(service.getSnapshot().products.includes('th075mp'));
    service.dispose();
  }
  assert.deepEqual(snapshots[0].siteManifest, snapshots[1].siteManifest);
  assert.deepEqual(snapshots[0].releaseCatalog, snapshots[1].releaseCatalog);
});

test('metadata: original language overlays and music context use current package hints', async () => {
  const idb = readonlyIdb(); idb.generation = generation();
  const published = host({th06: hostGame('th06', {
    languageOptions: [{id: 'ja', pack: null}, {id: 'lang_en', pack}], languages: [{id: 'lang_en', pack}],
    music: {midi: {files: [], supported: false}, wav: {files: ['one.wav']}},
  })});
  const offline = [{id: 'lang_zh-hans', pack: {...pack, url: 'cached-zh.zip'}}];
  const storage = {getItem(key) {return key === 'eagler-touhou-th06-offline-language-index-v1' ? JSON.stringify(offline) : null;}};
  const service = fixture(network(published), {indexedDBFactory: idb, storage, webAudioAvailable: false, webMidiAvailable: true, mobile: true});
  await service.initialize(); await service.refreshInstalled('th06'); const context = service.settingsContext('th06mp', 'en');
  assert.deepEqual(context.languages.map(entry => entry.id), ['ja', 'lang_zh-hans', 'lang_zh-hant', 'lang_en']);
  assert.equal(context.languages.find(entry => entry.id === 'lang_zh-hant').packageObjectId, 'obj-zh');
  assert.equal(context.languages.find(entry => entry.id === 'lang_en').title, 'en:gameLanguage.en');
  assert.deepEqual(context.musicAvailability, {audio: false, midiAvailable: false, importServer: false, embeddedOgg: false,
    publishedOggCapable: true, remoteOggAdvertised: false, remoteRevision: 'published-r1',
    installed: {revision: 'installed-r1', oggFileIds: ['ogg-1'], files: idb.generation.files}});
  assert.equal(context.productId, 'th06mp'); assert.equal(context.webMidiAvailable, true); assert.equal(context.mobile, true); service.dispose();
});
