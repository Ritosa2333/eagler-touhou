import {authoredSourcesPlugin} from './authored-sources.mjs';
/** Main-derived preparation adapter fixtures. The real adapter, Runtime owner,
 * descriptor parser and settings model are bundled below. Native messages,
 * Package Store transactions and network are synthetic explicit ports: this is
 * NOT a browser, engine, hardware MIDI or durable IndexedDB validation.
 * Authorities: main src/launcher/app.mts 3980–4110 (imports), 4114–4288 (order),
 * 5634–5983 (local-first/update/OGG/preload), 6137–6228 (language), 6263–6280
 * (file-only); original test-package-{descriptor,zip}, test-music-availability,
 * test-language-fallback-browser and test-legacy-package-app-runtime-browser.
 * Those original files/assertions remain unchanged. No candidate tests reused.
 */
import {test, beforeAll as before, afterAll as after, afterEach} from 'vitest';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, mkdtemp, rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {zipSync, strToU8} from 'fflate';

const project = fileURLToPath(new URL('../../', import.meta.url));
const baseUrl = 'https://launcher.invalid/deploy/', origin = new URL(baseUrl).origin;
const bytes = new Uint8Array([1, 2, 3]), hash = createHash('sha256').update(bytes).digest('hex');
let work, api; const runtimeOwners = [];
const abortAnyDescriptor=Object.getOwnPropertyDescriptor(AbortSignal,'any');
before(async () => {
  Object.defineProperty(AbortSignal,'any',{configurable:true,value:undefined});
  await mkdir(resolve(project, '.cache'), {recursive: true});
  work = await mkdtemp(resolve(project, '.cache/react-main-preparation-'));
  const outfile = resolve(work, 'actual-owners.mjs');
  await build({absWorkingDir: project, stdin: {resolveDir: project, loader: 'ts', contents: `
    export {createPackageAcquisition} from './app/services/package-acquisition.ts';
    export {prepareGame, prepareGameCheck, prepareFilePlan, prepareRoomResourcePlan, gameRuntimeOptions} from './app/services/game-preparation.ts';
    export {packageResourceIds, ensureOggStartup, ensureRequiredSharedResources, sharedResources} from './app/services/game-resources.ts';
    export {validatePackageDescriptor} from './package/package-descriptor.mjs';
    export {createRuntimeService} from './app/services/runtime.ts';
    export {createGameSettingsModel} from './app/models/game-settings.ts';
    export {readManagedRuntimeData, readManagedRuntimeResource} from './src/launcher/runtime-preparation.mts';
    export {validateSiteManifest} from './src/contracts/site-manifest.mts';
    export {PRODUCT_GAMES} from './src/contracts/product-catalog.mts';
    export {PRODUCT_CONTENT} from './lib/content-definition.mjs';
    export {oggStartup} from './app/services/game-music-selection.ts';
    export {translate} from './app/i18n.tsx';
  `}, outfile, bundle: true, platform: 'node', format: 'esm', packages: 'external', logLevel: 'silent',
    plugins: [authoredSourcesPlugin(project)],
  });
  api = await import(pathToFileURL(outfile).href);
});
afterEach(async () => {for (const runtime of runtimeOwners.splice(0)) {await runtime.close({discardUnsaved: true}); runtime.dispose();}});
after(async () => {if(abortAnyDescriptor)Object.defineProperty(AbortSignal,'any',abortAnyDescriptor);else delete AbortSignal.any;if (work) await rm(work, {recursive: true, force: true});});
const t = (key, params) => api.translate('zh-CN', key, params);
const flush = async () => {for (let index = 0; index < 30; index++) await Promise.resolve();};

test('th03 normal, multiplayer and replay use the personal flashing preference', () => {
  for (const productId of ['th03', 'th03mp']) {
    const {snapshot} = settingsFixture({productId});
    for (const value of [true, false]) {
      const settings = {...snapshot, options: {...snapshot.options, th03ReducedFlash: value}};
      for (const multiplayer of productId === 'th03mp' ? [{kind: 'replay'}] : [undefined]) {
        assert.equal(api.gameRuntimeOptions({productId, settings, multiplayer}, 'ja', 'none', null).th03ReducedFlash, value);
      }
    }
  }
  const {snapshot} = settingsFixture({productId: 'th075'});
  assert.equal(api.gameRuntimeOptions({productId: 'th075', settings: snapshot}, 'ja', 'none', null).th03ReducedFlash, undefined);
});

test('TH03 sends the launcher language for local multiplayer pause labels, separate from the game language', () => {
  const {snapshot} = settingsFixture({productId:'th03mp'});
  for (const uiLocale of ['zh-CN','en','ja']) {
    const settings = {...snapshot, context: {...snapshot.context, uiLocale}};
    const options = api.gameRuntimeOptions({productId:'th03mp',settings,multiplayer:{kind:'replay'}},'ja','none',null);
    assert.equal(options.th03PauseLocale,uiLocale);
  }
  const solo = settingsFixture({productId:'th03'}).snapshot;
  assert.equal(api.gameRuntimeOptions({productId:'th03',settings:solo},'ja','none',null).th03PauseLocale,undefined);
});

test('TH15 and TH17 multiplayer replay notices follow the launcher independently of the game', () => {
  for (const productId of ['th15mp', 'th17mp']) {
    const {snapshot} = settingsFixture({productId});
    for (const uiLocale of ['zh-CN', 'en', 'ja']) {
      const settings = {...snapshot, context: {...snapshot.context, uiLocale}};
      const language = uiLocale === 'ja' ? 'lang_zh-hans' : 'ja';
      for (const multiplayer of [{kind: 'room-preload'}, {kind: 'room', options: {}}, {kind: 'replay'}]) {
        const options = api.gameRuntimeOptions({productId, settings, multiplayer}, language, 'none', null);
        assert.equal(options.roomReplayLocale, uiLocale);
        assert.equal(options.thpracLocale, undefined);
      }
    }
  }
  for (const productId of ['th15', 'th17', 'th11mp']) {
    const {snapshot: settings} = settingsFixture({productId});
    const multiplayer = productId.endsWith('mp') ? {kind: 'room-preload'} : undefined;
    const options = api.gameRuntimeOptions({productId, settings, multiplayer}, 'ja', 'none', null);
    assert.equal(Object.hasOwn(options, 'roomReplayLocale'), false);
  }
});

test('TH05 uses one runtime for vanilla/thprac and carries the album and language selection', () => {
  const state=settingsFixture({productId:'th05'}), model=state.model;
  model.setMusic('ogg-akyu');
  assert.equal(model.getSnapshot().music,'ogg-akyu');
  for(const enabled of [false,true,false]){
    model.setOption('thpracEnabled',enabled);
    const options=api.gameRuntimeOptions({productId:'th05',settings:model.getSnapshot()},'lang_zh-hans','ogg-akyu',null);
    assert.equal(options.thpracEnabled,enabled);assert.equal(options.thpracLocale,'zh-CN');
    assert.equal(options.musicSource,'akyu');assert.equal(options.oggDecodeMode,'stream');
  }
  const original=api.gameRuntimeOptions({productId:'th05',settings:model.getSnapshot()},'ja','ogg-full',null);
  assert.equal(original.musicSource,'original');assert.equal(original.oggDecodeMode,'full');
  const other=settingsFixture({productId:'th06'}).model;other.setMusic('ogg-akyu');assert.notEqual(other.getSnapshot().music,'ogg-akyu');
});

test('TH05 development install acquires both PR soundtrack entries for the album preference', async () => {
 const declared=host().games.th06;
 const development=api.validateSiteManifest({...host(),profile:'web-development',shared:{...host().shared,testBuild:true},games:{th05:{...declared,runtime:api.PRODUCT_GAMES.th05.runtime,
  gameData:{...declared.gameData,path:'th05.data',source:'development/th05.data'},music:{midi:{files:[],supported:false},ogg:{base:'music/',mount:'/music',files:['op.ogg','akyu-01.ogg'],sizes:[bytes.length,bytes.length],sha256:[hash,hash],version:'sha256-'+hash}}}}});
 let current=null;const downloaded=[];
 const acquisition=api.createPackageAcquisition({baseUrl,translate:t,indexedDBAvailable:()=>true,metadata:{getSnapshot:()=>({siteManifest:development,releaseCatalog:null}),initialize:async()=>{}},
  fetchImpl:async url=>{downloaded.push(new URL(url).pathname);return new Response(bytes);},dependencies:{readCurrent:async()=>({generation:current,installation:null}),
   repairInstalled:async installed=>installed.generation,installAcquired:async options=>{
   assert.deepEqual(options.desiredFileIds,['game-data','ogg:op.ogg','ogg:akyu-01.ogg']);
   for(const id of options.desiredFileIds)await options.acquire(id,options.descriptor.files[id]);
   current={id:'dev-th05',game:'th05',descriptor:options.descriptor,files:Object.fromEntries(options.desiredFileIds.map(id=>[id,ref(id)]))};return {generation:current};
  }}});
 const result=await acquisition.acquire({productId:'th05',music:'ogg-akyu',language:'ja'});
 assert.equal(result.generation,current);assert.deepEqual(downloaded,['/deploy/development/th05.data','/deploy/music/op.ogg','/deploy/music/akyu-01.ogg']);
});
const deferred = () => {let resolve, reject; const promise = new Promise((yes, no) => {resolve = yes; reject = no;}); return {promise, resolve, reject};};
function snapshotWhen(runtime, predicate) {
  return new Promise((resolve, reject) => {
    let unsubscribe = () => {};
    const timer = setTimeout(() => {unsubscribe(); reject(new Error(`Synthetic native endpoint did not reach expected phase: ${runtime.getSnapshot().phase}`));}, 1000);
    const changed = () => {if (predicate(runtime.getSnapshot())) {clearTimeout(timer); unsubscribe(); resolve(runtime.getSnapshot());}};
    unsubscribe = runtime.subscribe(changed); changed();
  });
}
const ref = id => ({objectId: `object-${id}`, revision: `${id}-r1`});
function generation({ogg = [], id = 'installed-1', revision = 'package-r1'} = {}) {
  const files = {
    'game-data': {source: 'th06.data', target: '/th06.data', revision: 'game-data-r1', bytes: bytes.length, sha256: hash},
    font: {source: 'msgothic.ttc', target: '/msgothic.ttc', revision: 'font-r1', bytes: bytes.length, sha256: hash},
    unicode: {source: 'unifont.otf', target: '/unifont.otf', revision: 'unicode-r1', bytes: bytes.length, sha256: hash},
  };
  const ids = ['track-1', 'track-2', 'track-3', 'track-4'];
  for (const id of ids) files[id] = {source: `ogg/${id}.ogg`, target: `/bgm/${id}.ogg`, revision: `${id}-r1`, bytes: bytes.length, sha256: hash};
  return {id, game: 'th06', descriptor: {schema: 'eagler-touhou/package/1', game: 'th06', revision,
    runtimeRequirement: {protocol: 'eagler-touhou/1', target: 'th06', dataFile: 'game-data'},
    files, base: {files: ['game-data', 'font', 'unicode']}, components: {ogg: {type: 'ogg', files: ids}}},
    files: Object.fromEntries(['game-data', 'font', 'unicode', ...ogg].map(id => [id, ref(id)]))};
}
function added(source, ids, id = `${source.id}-optional`) {
  return {...source, id, files: {...source.files, ...Object.fromEntries(ids.map(id => [id, ref(id)]))}};
}
function host(extra = {}, legacy = false) {
  return api.validateSiteManifest({schema: 'eagler-touhou/site-manifest/1', protocol: 'eagler-touhou/1', profile: 'web-validation-test',
    shared: {resourceMode: 'hosted', vanillaFont: 'msgothic.ttc', unicodeFont: 'unifont.otf'},
    games: {th06: {runtime: './runtime/th06/th06.html', gameData: {path: legacy ? 'th06.data' : '紅魔郷CM.DAT', bytes: legacy ? 8064942 : bytes.length, sha256: hash,
      version: `sha256-${hash}`, layout: legacy ? 'sha256-76aa8caba0fe81153fb27d4f46ab2bbb37288526fc3507b98702687c949d6e00' : `sha256-${'b'.repeat(64)}`}, music: {midi: {files: []}}, ...extra}}});
}
function catalog(revision = 'package-r1') {return {schema: 'eagler-touhou/release-catalog/1', games: {th06: {revision, descriptor: 'games/th06/package.json'}}};}
test('cached DATA with an incompatible layout upgrades before it is pinned for launch', async () => {
 const old=generation(),next=generation({id:'compatible',revision:'new'}),required=host().games.th06.gameData.layout;
 old.descriptor.runtimeRequirement.dataLayout='sha256-'+'c'.repeat(64);
 next.descriptor.runtimeRequirement.dataLayout=required;
 const activity=[];let installs=0;
 const f=acquisitionFixture({current:old,hostValue:host(),catalogValue:catalog('new'),dependencies:{installPublished:async(game,options)=>{
  installs++;assert.equal(game,'th06');assert.equal(options.expectedGenerationId,old.id);assert.equal(options.preserveLocalSource,true);
  assert.deepEqual(options.addComponents,[]);return {generation:next};
 }}});
 const result=await f.acquisition.acquire({productId:'th06',music:'none',language:'ja',onAcquisitionActivity:v=>activity.push(v),decideUpdate:async()=>{throw Error('incompatible DATA is not an optional update');}});
 assert.equal(result.generation,next);assert.equal(installs,1);assert.deepEqual(activity,[true,false]);assert.ok(f.calls.includes('refresh:th06'));
});
for (const stamp of ['legacy','native','missing']) test(`TH03 legacy disk package refreshes cold metadata and installs native DATA before preparing disks (stamp: ${stamp})`, async () => {
 const old=generation(),next=generation({id:'th03-native',revision:'native'}),legacy='sha256-967f66a7de83b3e5580afa2bc0db41aac8b8c41ec90eb4b6767286570d76a579',native='sha256-03621c9e4f8978c2763875c137938265dc3bc93b2457d6274028af95e72a7d3e';
 for(const g of [old,next]){g.game=g.descriptor.game='th03';g.descriptor.runtimeRequirement.target='th03';}
 old.descriptor.runtimeRequirement.dataLayout=stamp==='native'?native:stamp==='legacy'?legacy:undefined;old.descriptor.components['pc98-manifest']={type:'pc98-manifest',files:[]};
 next.descriptor.runtimeRequirement.dataLayout=native;
 const site={...host(),games:{th03:{...host().games.th06,gameData:{...host().games.th06.gameData,layout:native}}}},catalogValue={...catalog('native'),games:{th03:{revision:'native',descriptor:'th03-pr232.package.json'}}};
 let f;f=acquisitionFixture({current:old,testBuild:true,initialize:async()=>{f.metadata.siteManifest=site;f.metadata.releaseCatalog=catalogValue;},dependencies:{repairInstalled:async()=>{throw Error('old disk must not be repaired');},installPublished:async(game,options)=>{assert.equal(game,'th03');assert.equal(options.expectedGenerationId,old.id);return {generation:next};}}});
 const result=await f.acquisition.acquire({productId:'th03mp',music:'none',language:'ja'});
 assert.equal(result.generation,next);assert.ok(f.calls.includes('metadata'));assert.equal(result.generation.descriptor.components['pc98-manifest'],undefined);
});
test('TH03 new runtime reuses an installed native DATA generation with the same package revision', async () => {
 const revision='th03-native-package',layout='sha256-03621c9e4f8978c2763875c137938265dc3bc93b2457d6274028af95e72a7d3e';
 const current=generation({revision});
 current.game=current.descriptor.game=current.descriptor.runtimeRequirement.target='th03';
 current.descriptor.runtimeRequirement.dataLayout=layout;
 const site=host();
 const runtime='runtime/th03/'+ 'b'.repeat(64)+'/th03.html?hosted=1';
 const f=acquisitionFixture({current,testBuild:true,
  hostValue:{...site,games:{th03:{...site.games.th06,runtime,gameData:{...site.games.th06.gameData,layout}}}},
  catalogValue:{...catalog(revision),games:{th03:{revision,descriptor:'th03-pr232.package.json'}}},
  dependencies:{installPublished:async()=>{throw Error('A runtime-only update must not reinstall native DATA');}}});
 const result=await f.acquisition.acquire({productId:'th03',music:'none',language:'ja'});
 assert.equal(result.generation,current);
 assert.equal(result.deferredUpdate,null);
});
test('TH03 legacy disk package is not used when new metadata is unavailable', async () => {
 const old=generation();old.game=old.descriptor.game=old.descriptor.runtimeRequirement.target='th03';
 old.descriptor.runtimeRequirement.dataLayout='sha256-967f66a7de83b3e5580afa2bc0db41aac8b8c41ec90eb4b6767286570d76a579';
 for (const locale of ['zh-CN', 'en', 'ja']) {
  const translate = (key, params) => api.translate(locale, key, params);
  const f = acquisitionFixture({current: old, testBuild: true, translate});
  await assert.rejects(() => f.acquisition.acquire({productId:'th03mp',music:'none',language:'ja'}),
   error => error.gameDataAcquisition === true && error.message === translate('package.incompatibleUpdateUnavailable'));
  assert.ok(f.calls.includes('metadata'));
 }
});
for(const failure of ['network','still-incompatible'])test(`incompatible DATA cannot launch after a failed migration: ${failure}`,async()=>{
 const old=generation();old.descriptor.runtimeRequirement.dataLayout='sha256-'+'c'.repeat(64);
 const f=acquisitionFixture({current:old,hostValue:host(),catalogValue:catalog('new'),dependencies:{installPublished:async()=>{
  if(failure==='network')throw Error('unavailable');return {generation:old};
 }}});
 await assert.rejects(()=>f.acquisition.acquire({productId:'th06',music:'none',language:'ja'}),error=>error.gameDataAcquisition===true);
});
for (const phase of ['migration', 'first install', 'confirmed update', 'background update']) {
  test(`incompatible publication is rejected before committing a ${phase}`, async () => {
    const old = phase === 'first install' ? null : generation();
    const next = generation({revision: 'new', id: 'new'});
    if (old) old.descriptor.runtimeRequirement.dataLayout = phase === 'migration'
      ? 'sha256-' + 'c'.repeat(64) : host().games.th06.gameData.layout;
    next.descriptor.runtimeRequirement.dataLayout = 'sha256-' + 'd'.repeat(64);
    const f = acquisitionFixture({current: old, source: 'remote', hostValue: host(), catalogValue: catalog('new'), dependencies: {
      installPublished: async (_game, options) => {
        options.validatePublication?.(next.descriptor);
        f.setCurrent(next);
        return {generation: next};
      },
    }});
    const request = {productId: 'th06', music: 'none', language: 'ja'};
    const attempt = phase === 'background update'
      ? f.acquisition.startBackgroundUpdate({generation: old, installation: {source: 'remote'}}, request)
      : f.acquisition.acquire({...request, updateBeforePrepare: true, decideUpdate: async () => 'confirm'});
    await assert.rejects(attempt, error => error.gameDataAcquisition === true);
    assert.equal(f.current, old);
    assert.equal(f.calls.includes('refresh:th06'), false);
  });
}

for (const compatible of [true, false]) test(`a legacy publication is checked against its converted layout: ${compatible}`, async () => {
  const old = generation(), next = generation({id: 'legacy', revision: 'new'});
  const required = compatible ? api.PRODUCT_CONTENT.th06.dataLayout : host().games.th06.gameData.layout;
  const site = host({gameData: {...host().games.th06.gameData, layout: required}});
  old.descriptor.runtimeRequirement.dataLayout = required;
  next.descriptor.runtimeRequirement.dataLayout = host({}, true).games.th06.gameData.layout;
  const f = acquisitionFixture({current: old, hostValue: site, catalogValue: catalog('new'), dependencies: {
    installPublished: async (_game, options) => {
      options.validatePublication?.(next.descriptor);
      f.setCurrent(next);
      return {generation: next};
    },
  }});
  const attempt = f.acquisition.startBackgroundUpdate({generation: old}, {productId: 'th06', language: 'ja'});
  if (compatible) await attempt;
  else await assert.rejects(attempt, error => error.gameDataAcquisition === true);
  assert.equal(f.current, compatible ? next : old);
});

test('an incompatible cached preload stays intact while acquiring a compatible replacement', async () => {
  const old = generation(), next = generation({id: 'next', revision: 'new'});
  old.descriptor.runtimeRequirement.dataLayout = host({}, true).games.th06.gameData.layout;
  next.descriptor.runtimeRequirement.dataLayout = host().games.th06.gameData.layout;
  const f = acquisitionFixture({current: old, hostValue: host(), catalogValue: catalog('new'), dependencies: {
    installPublished: async (_game, options) => {
      assert.equal(f.current, old);
      options.validatePublication(next.descriptor);
      f.setCurrent(next);
      return {generation: next};
    },
  }});
  const result = await f.acquisition.acquire({productId: 'th06', music: 'none', language: 'ja'});
  assert.equal(result.generation, next);
});

test('an older revision with the same layout still launches from cache without a foreground update',async()=>{
 const old=generation();old.descriptor.runtimeRequirement.dataLayout=host().games.th06.gameData.layout;
 const f=acquisitionFixture({current:old,hostValue:host(),catalogValue:catalog('new')});
 const result=await f.acquisition.acquire({productId:'th06',music:'none',language:'ja'});
 assert.equal(result.generation,old);assert.ok(result.deferredUpdate);assert.deepEqual(f.calls,['current:th06']);
});
test('TH14 with a legacy hosted DATA package gets shared fonts without replacing DATA', async () => {
  const current = generation();
  current.game = current.descriptor.game = current.descriptor.runtimeRequirement.target = 'th14';
  current.descriptor.files = {'game-data': {...current.descriptor.files['game-data'], source: 'th14.data', target: '/th14.dat'}};
  current.descriptor.base.files = ['game-data'];
  current.descriptor.components = {};
  current.files = {'game-data': current.files['game-data']};
  const site = host();
  const catalogUrl = new URL('release-catalog.json', baseUrl).href;
  const acquisition = {
    getPublication: async () => ({catalogUrl, catalog: {...catalog(), games: {th14: {revision: current.descriptor.revision, descriptor: 'th14.package.json'}}}}),
    getMetadata: () => ({siteManifest: site}),
    fetchImpl: async () => Response.json(current.descriptor),
  };
  const reusable = await api.ensureRequiredSharedResources(current, acquisition);
  assert.equal(reusable, current);
  assert.deepEqual((await api.sharedResources({game: 'th14', generation: reusable, host: site,
    language: 'ja', thprac: false, baseUrl, translate: t})).map(resource => resource.path),
    ['/msgothic.ttc', '/unifont.otf']);
});

function acquisitionFixture({current = generation(), hostValue = null, catalogValue = null, dependencies = {}, fetchImpl, network,
  initialize = async () => {}, testBuild = false, translate = t, source = 'local'} = {}) {
  const calls = [], metadata = {siteManifest: hostValue, releaseCatalog: catalogValue};
  const installation = () => ({generation: current, installation: current ? {game: 'th06', currentGeneration: current.id,
    pendingGeneration: null, source} : null});
  const acquisition = api.createPackageAcquisition({baseUrl, translate, indexedDBAvailable: () => true, testBuild,
    network,
    fetchImpl: fetchImpl ?? (async () => {throw new Error('Unexpected real network path');}),
    metadata: {getSnapshot: () => metadata, initialize: async () => {calls.push('metadata'); await initialize();},
      refreshInstalled: async game => {calls.push(`refresh:${game}`);}},
    dependencies: {readCurrent: async game => {calls.push(`current:${game}`); return installation();},
      repairInstalled: async installed => installed.generation,
      installPublished: async () => {throw new Error('Unexpected published installation');}, ...dependencies},
  });
  return {acquisition, calls, metadata, get current() {return current;}, setCurrent(value) {current = value;}};
}
function settingsFixture({productId = 'th06', music = 'none', language = 'ja', languages = [{id: 'ja', pack: null}]} = {}) {
  const storage = new Map();
  const model = api.createGameSettingsModel({storage: {getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key)}});
  model.hydrate({productId, uiLocale: 'zh-CN', languages, mobile: false, webMidiAvailable: false,
    musicAvailability: {audio: true, midiAvailable: true, importServer: false, remoteOggAdvertised: true}});
  model.setMusic(music); model.setLanguage(language);
  return {model, storage, snapshot: model.getSnapshot()};
}
/** Actual Runtime owner. Only its native endpoint/FS and canonical store reads
 * are substituted. ACK/ready fixtures are not evidence of a running engine. */
function runtimeFixture(order = [], overrides = {}) {
  const listeners = new Set(), outbound = [], writes = [], dataReads = [], retained = [], navigations = [];
  let service;
  const emit = data => {for (const listener of listeners) listener({origin, source: native, data});};
  const native = {document: {}, FS: {mkdirTree() {}, writeFile(path) {writes.push(path);}}, Module: {},
    location: {href: 'about:blank', replace(url) {
      navigations.push(url); native.location.href = url; native.document = {};
      if (url !== 'about:blank') queueMicrotask(() => {order.push('native-ready'); emit({protocol: 'eagler-touhou/1',
        game: service.getSnapshot().game, epoch: service.getSnapshot().epoch, event: 'ready'});});
    }},
    postMessage(message) {outbound.push(message); order.push(message.command);
      if (message.request) queueMicrotask(() => emit({protocol: message.protocol, game: message.game, epoch: message.epoch,
        request: message.request, ok: true, ...(message.command === 'prepare-room' ? {presented:true} : {})}));},
  };
  service = api.createRuntimeService({translate: t, baseUrl,
    frame: {contentWindow: native, isConnected: true, addEventListener() {}, removeEventListener() {},
      setAttribute(name, value) {assert.equal(name, 'src'); native.location.replace(value);},
      removeAttribute(name) {assert.equal(name, 'src'); native.location.replace('about:blank');}},
    hostWindow: {location: {href: baseUrl, origin}, addEventListener(_type, fn) {listeners.add(fn);}, removeEventListener(_type, fn) {listeners.delete(fn);}},
    fetchImpl: async () => {throw new Error('Unexpected Runtime network');},
    onLocalResourceProgress: overrides.onLocalResourceProgress,
    dependencies: {
      prepareCode: overrides.prepareCode ?? (async entry => ({url:new URL(entry,baseUrl).href,generation:'a'.repeat(64),cached:true})),
      readData: async value => {dataReads.push(value); return api.readManagedRuntimeData(value, {readObject: async () => ({data: bytes.buffer})});},
      readResource: overrides.readResource ?? (async (value, id) => api.readManagedRuntimeResource(value, id, {readObject: async () => ({data: bytes.buffer})})),
      retainGeneration: async (game, id) => {retained.push({game, id});}, releaseGeneration: async () => {},
    }});
  runtimeOwners.push(service);
  return {service, native, outbound, writes, dataReads, retained, navigations,
    firstFrame() {emit({protocol: 'eagler-touhou/1', game: service.getSnapshot().game, epoch: service.getSnapshot().epoch, event: 'first-frame'});}};
}
function gameInput(fixture, state = settingsFixture(), extra = {}) {
  return {productId: 'th06', settings: state.snapshot, acquisition: fixture.acquisition, baseUrl, translate: t,
    touchLayout: null, prepareMidi: async () => {}, ...extra};
}

test('TH05 album preference survives settings restore and maps to its configure music source', () => {
  const state = settingsFixture({productId: 'th05', music: 'ogg-akyu'});
  assert.equal(state.model.getSnapshot().musicPreference, 'ogg-akyu');
  const restored = api.createGameSettingsModel({storage: {
    getItem: key => state.storage.get(key) ?? null,
    setItem: (key, value) => state.storage.set(key, value),
    removeItem: key => state.storage.delete(key),
  }});
  restored.hydrate(state.snapshot.context);
  assert.equal(restored.getSnapshot().musicPreference, 'ogg-akyu');
  assert.equal(restored.getSnapshot().music, 'ogg-akyu');
  const album = api.gameRuntimeOptions({productId: 'th05', settings: restored.getSnapshot()}, 'ja', 'ogg-akyu', null);
  assert.equal(album.musicSource, 'akyu');
  assert.equal(album.oggDecodeMode, 'stream');
  const original = api.gameRuntimeOptions({productId: 'th05', settings: restored.getSnapshot()}, 'ja', 'ogg-full', null);
  assert.equal(original.musicSource, 'original');
  assert.equal(original.oggDecodeMode, 'full');

  const ordinary = settingsFixture({productId: 'th06'});
  ordinary.model.setMusic('ogg-akyu');
  assert.notEqual(ordinary.model.getSnapshot().musicPreference, 'ogg-akyu');
});

test('thsss practice copy follows the Chinese built-in script', () => {
  const state = settingsFixture({productId: 'thsss'});
  state.model.setOption('thpracEnabled', true);
  const options = api.gameRuntimeOptions({productId: 'thsss', settings: state.model.getSnapshot()}, 'ja', 'ogg', null);
  assert.equal(options.thpracEnabled, true);
  assert.equal(options.thpracLocale, 'zh-CN');
});

test('TH05 native thprac preference reaches configure without a Windows session payload', () => {
  const state = settingsFixture({productId: 'th05'});
  state.model.setOption('thpracEnabled', true);
  const options = api.gameRuntimeOptions({productId: 'th05', settings: state.model.getSnapshot()}, 'ja', 'none', null);
  assert.equal(options.thpracEnabled, true);
  assert.equal(options.thpracLocale, 'ja-JP');
  assert.equal('thpracSession' in options, false);
});

test('TH03 solo owns gameplay options in the game, not Runtime configure',()=>{
  const productId='th03',state=settingsFixture({productId});
  const options=api.gameRuntimeOptions({productId,settings:state.model.getSnapshot()},'ja','none',null);
  assert.equal('th03RapidFire' in options,false);
  assert.equal('th03FocusEnabled' in options,false);
});

test('TH03 multiplayer saves and applies its local rapid-fire preference',()=>{
  const productId='th03mp';
  const state=settingsFixture({productId});
  const multiplayer={kind:'room',options:{netplayMode:'lan',netplayUrl:'wss://relay.invalid/?room=th03mp-1234',netplayPlayer:0,netplayPlayerCount:2,netplaySeed:1,netplayDifficulty:3}};
  const configure=model=>api.gameRuntimeOptions({productId,settings:model.getSnapshot(),multiplayer},'ja','none',null);
  assert.equal(configure(state.model).th03RapidFire,true);
  state.model.setOption('th03RapidFire',false);assert.equal(configure(state.model).th03RapidFire,false);
  const restored=api.createGameSettingsModel({storage:{getItem:key=>state.storage.get(key)??null,setItem:(key,value)=>state.storage.set(key,value),removeItem:key=>state.storage.delete(key)}});
  restored.hydrate(state.snapshot.context);assert.equal(configure(restored).th03RapidFire,false);
});

test('TH05 album preparation sends the source to Runtime and reads its declared OGG targets', async () => {
  const current = generation({ogg: ['track-1', 'track-2']});
  current.game = current.descriptor.game = 'th05';
  current.descriptor.runtimeRequirement.target = 'th05';
  current.descriptor.files['game-data'].source = 'th05.data';
  current.descriptor.files['game-data'].target = '/th05.data';
  for (const id of current.descriptor.components.ogg.files) {
    current.descriptor.files[id].source = `music/${id}.ogg`;
    current.descriptor.files[id].target = `/music/${id}.ogg`;
  }
  const f = acquisitionFixture({current}), r = runtimeFixture();
  const result = await api.prepareGame(gameInput(f, settingsFixture({productId: 'th05', music: 'ogg-akyu'}),
    {productId: 'th05', runtime: r.service}));
  assert.equal(result.music, 'ogg-akyu');
  assert.equal(result.plan.configure.music, 'ogg');
  assert.equal(result.plan.configure.options.musicSource, 'akyu');
  assert.deepEqual(result.plan.localOgg.fileIds, ['track-1', 'track-2']);
  const delivered = r.outbound.filter(message => message.command === 'resources')
    .flatMap(message => message.resources.map(resource => resource.path)).filter(path => path.endsWith('.ogg'));
  assert.deepEqual(delivered, ['/music/track-1.ogg', '/music/track-2.ogg']);
});

for (const kind of ['solo', 'replay', 'room-preload']) test(`TH05 ${kind} downloads and mounts only its playable soundtrack`, async () => {
  const multiplayer = kind !== 'solo', productId = multiplayer ? 'th05mp' : 'th05';
  const current = generation({ogg: ['track-2', 'track-3']});
  current.game = current.descriptor.game = current.descriptor.runtimeRequirement.target = 'th05';
  current.descriptor.files['game-data'].target = '/th05.data';
  const names = ['op.ogg', 'room-r_00.ogg', 'akyu-01.ogg', 'room-s_01.ogg'];
  const ids = current.descriptor.components.ogg.files;
  for (const [index, id] of ids.entries()) {
    current.descriptor.files[id].source = `music/${names[index]}`;
    current.descriptor.files[id].target = `/music/${names[index]}`;
  }
  const published = {...catalog(), games: {th05: {revision: current.descriptor.revision, descriptor: 'games/th05/package.json'}}};
  const downloads = [];
  const f = acquisitionFixture({current, catalogValue: published, testBuild: true, dependencies: {
    installPublished: async (_game, {addFileIds}) => {
      downloads.push(addFileIds);
      const next = added(f.current, addFileIds);
      f.setCurrent(next);
      return {generation: next};
    },
  }});
  const r = runtimeFixture();
  const prepared = await api.prepareGame(gameInput(f, settingsFixture({productId, music: 'ogg-akyu'}), {
    productId, runtime: r.service, ...(multiplayer ? {multiplayer: {kind}} : {}),
  }));
  if (kind === 'room-preload') await r.service.configurePreparedRoom(prepared.runtimeSnapshot.epoch, {
    netplayMode: 'lan', netplayUrl: 'wss://relay.invalid/?room=th05mp-1234',
  });
  await r.service.launch();
  await prepared.startBackground();
  assert.deepEqual(downloads, multiplayer ? [['track-1', 'track-3']] : [['track-1', 'track-2'], ['track-4']]);
  const delivered = r.outbound.filter(message => message.command === 'resources')
    .flatMap(message => message.resources.map(resource => resource.path)).filter(path => path.endsWith('.ogg')).sort();
  assert.deepEqual(delivered, (multiplayer ? [names[0], names[2]] : names).map(name => `/music/${name}`).sort());
  assert.ok(f.current.files['track-2'], 'the shared cache keeps the previously installed track');
});

test('TH05 album acquisition includes its declared soundtrack files', async () => {
  const base = host(), declared = base.games.th06;
  const development = api.validateSiteManifest({...base, profile: 'web-development',
    shared: {...base.shared, testBuild: true},
    games: {th05: {...declared, runtime: api.PRODUCT_GAMES.th05.runtime,
      gameData: {...declared.gameData, path: 'th05.data', source: 'development/th05.data'},
      music: {midi: {files: [], supported: false}, ogg: {base: 'music/', mount: '/music',
        files: ['op.ogg', 'akyu-01.ogg'], sizes: [bytes.length, bytes.length], sha256: [hash, hash], version: `sha256-${hash}`}}}}});
  let current = null;
  const downloaded = [];
  const acquisition = api.createPackageAcquisition({baseUrl, translate: t, indexedDBAvailable: () => true,
    metadata: {getSnapshot: () => ({siteManifest: development, releaseCatalog: null}), initialize: async () => {}},
    fetchImpl: async url => {downloaded.push(new URL(url).pathname); return new Response(bytes);},
    dependencies: {readCurrent: async () => ({generation: current, installation: null}),
      repairInstalled: async installed => installed.generation,
      installAcquired: async options => {
        assert.deepEqual(options.desiredFileIds, ['game-data', 'ogg:op.ogg', 'ogg:akyu-01.ogg']);
        for (const id of options.desiredFileIds) await options.acquire(id, options.descriptor.files[id]);
        current = {id: 'dev-th05', game: 'th05', descriptor: options.descriptor,
          files: Object.fromEntries(options.desiredFileIds.map(id => [id, ref(id)]))};
        return {generation: current};
      }}});
  const result = await acquisition.acquire({productId: 'th05', music: 'ogg-akyu', language: 'ja'});
  assert.equal(result.generation, current);
  assert.deepEqual(downloaded, ['/deploy/development/th05.data', '/deploy/music/op.ogg', '/deploy/music/akyu-01.ogg']);
});



test('TH02 loads both runtime fonts even in Japanese so in-game language changes work',async()=>{
 for(const language of ['ja','lang_en','lang_zh-hans','lang_zh-hant']){
  const resources=await api.sharedResources({game:'th02',generation:null,host:host(),language,thprac:false,baseUrl,translate:t});
  assert.deepEqual(resources.map(resource=>resource.path),['/msgothic.ttc','/unifont.otf']);
 }
});

for(const game of ['th01','th02','th03','th04']) test(`${game} original mode never attaches cached album or downloads it in background`,async()=>{
  const current=generation({ogg:['track-1','track-2','track-3','track-4']});
  current.game=current.descriptor.game=game;current.descriptor.runtimeRequirement.target=game;
  if(game==='th03')current.descriptor.runtimeRequirement.dataLayout='sha256-03621c9e4f8978c2763875c137938265dc3bc93b2457d6274028af95e72a7d3e';
  if(game==='th02')current.descriptor.runtimeRequirement.dataLayout=api.PRODUCT_GAMES.th02.dataLayout;
  current.descriptor.files['game-data'].target=`/${game}.data`;
  const f=acquisitionFixture({current,testBuild:true}),r=runtimeFixture();
  const state=settingsFixture({productId:game,music:'ogg-stream'});
  const prepared=await api.prepareGame(gameInput(f,state,{productId:game,runtime:r.service}));
  assert.equal(prepared.plan.localOgg,undefined);
  assert.equal(prepared.plan.configure.options.musicSource,'original');
  assert.equal(r.outbound.filter(m=>m.command==='resources').flatMap(m=>m.resources).filter(x=>x.path.includes('track-')).length,0);
  assert.equal(f.calls.some(call=>call.startsWith('install')),false);
});

test('background update follows the generation committed during ready preparation', async () => {
  const initial=generation(), newer=added(initial,['track-1'],'ready-resources');let seen;
  const fixture=acquisitionFixture({current:initial});
  const acquisition={...fixture.acquisition,acquire:async()=>({kind:'managed',generation:initial,
    deferredUpdate:{generation:initial,installation:{source:'remote'}}}),
    startBackgroundUpdate:async value=>{seen=value;}};
  const runtime={getSnapshot:()=>({epoch:1,launched:true,game:'th06',music:'none'}),
    prepareWithReady:async(plan,onReady)=>{await onReady(1);return {epoch:1};}};
  const input=gameInput({...fixture,acquisition},settingsFixture({music:'none'}),{runtime});
  const prepared=await api.prepareGame(input);
  prepared.plan.resourceGeneration=newer;
  await prepared.startBackground();
  assert.equal(seen.generation.id,'ready-resources');
});

for (const game of ['th01','th02','th03','th04']) test(`${game} album files are acquired only when selected`,async()=>{
  const declared=host().games.th06;
  const development=api.validateSiteManifest({...host(),profile:'web-development',shared:{...host().shared,testBuild:true},games:{[game]:{
    ...declared,runtime:api.PRODUCT_GAMES[game].runtime,gameData:{...declared.gameData,path:`${game}.data`,source:`development/${game}.data`,...(['th02','th03'].includes(game)?{layout:api.PRODUCT_GAMES[game].dataLayout}:{})},
    music:{midi:{files:[],supported:false},ogg:{base:'music/',mount:'/bgm/akyu',files:['01.ogg'],sizes:[bytes.length],sha256:[hash],version:`sha256-${hash}`}}
  }}});
  for(const music of ['ogg-stream','none','ogg-akyu']){
    let current=null;const downloaded=[];
    const acquisition=api.createPackageAcquisition({baseUrl,translate:t,indexedDBAvailable:()=>true,
      metadata:{getSnapshot:()=>({siteManifest:development,releaseCatalog:null}),initialize:async()=>{}},
      fetchImpl:async url=>{downloaded.push(new URL(url).pathname);return new Response(bytes);},
      dependencies:{readCurrent:async()=>({generation:current,installation:null}),repairInstalled:async value=>value.generation,
        installAcquired:async options=>{for(const id of options.desiredFileIds)await options.acquire(id,options.descriptor.files[id]);
          current={id:'dev',game,descriptor:options.descriptor,files:Object.fromEntries(options.desiredFileIds.map(id=>[id,ref(id)]))};return {generation:current};}}});
    await acquisition.acquire({productId:game,music,language:'ja'});
    const eagerAlbum=music==='ogg-akyu'&&!api.PRODUCT_GAMES[game].musicRuntime.onDemandOgg;
    assert.deepEqual(downloaded,eagerAlbum?[`/deploy/development/${game}.data`,'/deploy/music/01.ogg']:[`/deploy/development/${game}.data`]);
    const opts=api.gameRuntimeOptions({productId:game,settings:settingsFixture({productId:game,music}).snapshot},'ja',music,null);
    assert.equal(opts.musicSource,music==='ogg-akyu'?'akyu':'original');
  }
});

for (const productId of ['th11', 'th11mp']) test(`${productId} high refresh setting reaches Runtime without changing room options`, () => {
  const state = settingsFixture({productId});
  const multiplayer = productId.endsWith('mp') ? {kind: 'room', options: {
    netplayMode: 'lan', netplayUrl: 'wss://relay.invalid/?room=th11mp-1234', netplayPlayer: 1,
    netplayPlayerCount: 2, netplaySeed: 42, netplayDifficulty: 1,
  }} : undefined;
  const configure = () => api.gameRuntimeOptions({productId, settings: state.model.getSnapshot(), multiplayer}, 'ja', 'none', null);
  state.model.setOption('frameLimit60Enabled', false);
  const unlimited = configure();
  assert.equal(unlimited.limitPresentationTo60, false);
  state.model.setOption('frameLimit60Enabled', true);
  assert.deepEqual(configure(), {...unlimited, limitPresentationTo60: true});
});

for (const productId of ['th17', 'th17mp']) test(`${productId} forwards both render scales through runtime configure`, () => {
  const {model} = settingsFixture({productId});
  const multiplayer = productId === 'th17mp' ? {kind: 'room-preload'} : undefined;
  const configure = () => api.gameRuntimeOptions({productId, settings: model.getSnapshot(), multiplayer}, 'ja', 'none', null);
  assert.equal(configure().renderScale, undefined);
  model.setOption('renderScale', 1);
  assert.equal(configure().renderScale, 1);
  model.setOption('renderScale', 2);
  assert.equal(configure().renderScale, 2);
});

for (const kind of ['room', 'room-preload']) test(`${kind} program version policy reaches code preparation before native ready and configure`, async () => {
  const calls=[],f=acquisitionFixture(),state=settingsFixture({productId:'th06mp'});
  const r=runtimeFixture([],{prepareCode:async(entry,options)=>{calls.push(options);return {url:new URL(entry,baseUrl).href,generation:hash,cached:true};}});
  const multiplayer = kind === 'room-preload' ? {kind, runtimeGeneration:hash} : {kind,options:{netplayMode:'lan',netplayUrl:'wss://relay.invalid/?runtimeGeneration='+hash,netplayPlayer:0,netplayPlayerCount:2,netplaySeed:1,netplayDifficulty:0}};
  const prepared=await api.prepareGame(gameInput(f,state,{productId:'th06mp',runtime:r.service,multiplayer}));
  assert.equal(calls.length,1);assert.equal(calls[0].requireCurrent,true);assert.equal(calls[0].expectedGeneration,hash);
  assert.deepEqual(prepared.plan.multiplayerProgram,{generation:hash});
});

for (const kind of ['room', 'room-preload']) test(`${kind} binds a retained program only to the matching room agreement`, async () => {
  const calls=[],f=acquisitionFixture(),state=settingsFixture({productId:'th06mp'});
  const r=runtimeFixture([],{prepareCode:async(entry,options)=>{calls.push(options);return {url:new URL(entry,baseUrl).href,generation:hash,cached:true};}});
  const multiplayer=kind==='room-preload'?{kind,runtimeGeneration:hash}:{kind,options:{
    netplayMode:'lan',netplayUrl:'wss://relay.invalid/?runtimeGeneration='+hash,netplayPlayer:0,netplayPlayerCount:2,netplaySeed:1,netplayDifficulty:0,
  }};
  const prepare=agreedGeneration=>api.prepareGame(gameInput(f,state,{productId:'th06mp',runtime:r.service,multiplayer:{...multiplayer,agreedGeneration}}));
  await assert.rejects(prepare('b'.repeat(64)),{message:t('multiplayer.runtimeVersionMismatch')});
  assert.equal(calls.length,0);
  const prepared=await prepare(hash);
  assert.deepEqual(prepared.plan.multiplayerProgram,{generation:hash,agreed:true});
  assert.equal(calls[0].expectedGeneration,hash);
  assert.equal(calls[0].agreedRoom,true);
});

for(const resourceMode of ['hosted','external'])for(const kind of ['room-preload','room'])test(`th075 ${resourceMode} ${kind} uses the managed Package and ignores the old direct asset URL`,async()=>{
  const base=host(),sample=base.games.th06,initial=generation();
  initial.game=initial.descriptor.game=initial.descriptor.runtimeRequirement.target='th075';
  initial.descriptor.runtimeRequirement.th075Resources=1;
  initial.descriptor.revision=hash.slice(0,16);
  initial.descriptor.files['game-data'].target='/th075.resources.json';
  const hostValue=api.validateSiteManifest({...base,shared:resourceMode==='hosted'?{...base.shared,resourceMode}:{resourceMode},games:{th075:{
    ...sample,runtime:'./runtime/th075/th075.html',multiplayerRuntime:'./runtime/th075mp/th075.html',
    gameData:{...sample.gameData,path:'th075.resources.json'},
    package:{revision:initial.descriptor.revision,descriptor:'th075.package.json'},
    th075MultiplayerAssets:{path:'assets/th075mp/'+hash+'.json',sha256:hash},
  }}});
  const f=acquisitionFixture({hostValue,current:initial}),r=runtimeFixture();
  const multiplayer=kind==='room-preload'?{kind}:{kind,options:{netplayMode:'lan',netplayUrl:'wss://relay.invalid/',netplayPlayer:0,netplayPlayerCount:2,netplaySeed:1,netplayDifficulty:0}};
  const prepared=await api.prepareGame(gameInput(f,settingsFixture({productId:'th075mp'}),{
    productId:'th075mp',runtime:r.service,multiplayer,
  }));
  const native=new URL(r.navigations[0]);
  assert.equal(native.searchParams.get('managedData'),'1');
  assert(!native.searchParams.has('th075Assets'));
  assert(!native.searchParams.has('th075AssetsHash'));
  assert.equal(prepared.plan.generation,initial);
  assert.equal(prepared.plan.th075ResourcesRemote,true);
  assert.deepEqual(r.retained,[{game:'th075',id:initial.id}]);
});

test('TH075 native resolution is opt-in and scoped to multiplayer', () => {
  const state = settingsFixture({productId: 'th075mp'});
  const optionsFor = (settings, multiplayer) =>
    api.gameRuntimeOptions({productId: settings.context.productId, settings, multiplayer}, 'ja', 'none', null);
  const room = {kind: 'room-preload'};
  assert.equal(optionsFor(state.snapshot, room).renderScale, undefined);
  state.model.setOption('th075NativeResolution', true);
  state.model.hydrate(state.snapshot.context);
  assert.equal(optionsFor(state.model.getSnapshot(), room).renderScale, 1);
  state.model.hydrate({...state.snapshot.context, productId: 'th075'});
  assert.equal(optionsFor(state.model.getSnapshot()).renderScale, undefined);
});

test('main 5890: local current is chosen without initializing or waiting for remote metadata', async () => {
  const f = acquisitionFixture({initialize: async () => {throw new Error('Must not be reached');}});
  const result = await f.acquisition.acquire({productId: 'th06', music: 'none', language: 'ja'});
  assert.equal(result.kind, 'managed'); assert.equal(result.generation, f.current);
  assert.deepEqual(f.calls, ['current:th06']);
});

test('main 490 and built-in manifest: a known Catalog can supply missing resource components while Host metadata is unavailable', async () => {
  const current = generation();
  current.descriptor.files.resource = {source: 'resources/bgm.dat', target: '/game/bgm.dat', revision: 'resource-r1', bytes: 3};
  current.descriptor.components.resource = {type: 'resource', files: ['resource']};
  const f = acquisitionFixture({current, catalogValue: catalog()}), r = runtimeFixture();
  const result = await api.prepareGame(gameInput(f, settingsFixture(), {runtime: r.service}));
  assert.equal(result.plan.localCatalogRuntime, true);
  assert.deepEqual(result.plan.configure.runtimeResources, [{url: `${baseUrl}games/th06/resources/bgm.dat`, path: '/game/bgm.dat', size: 3}]);
  assert.equal(f.calls.includes('metadata'), false);
});

test('main 458–483: a declared non-DATA resource with a .data suffix remains a valid native FS resource', async () => {
  const current = generation();
  current.descriptor.files.resource = {source: 'resources/table.data', target: '/game/table.data', revision: 'resource-r1', bytes: bytes.length, sha256: hash};
  current.descriptor.components.resource = {type: 'resource', files: ['resource']}; current.files.resource = {objectId: 'resource-object', revision: 'resource-r1'};
  api.validatePackageDescriptor(current.descriptor);
  const f = acquisitionFixture({current}), r = runtimeFixture();
  const result = await api.prepareGame(gameInput(f, settingsFixture(), {runtime: r.service}));
  assert.ok(result.plan.resourceFileIds.includes('resource')); assert.ok(r.writes.includes('/game/table.data'));
  assert.equal(r.writes.includes('/th06.data'), true, 'original-file runtimes mount their primary archive through the shared FS');
});

test('main 507–532 and descriptor policy: an explicitly empty non-OGG resource may be materialized', async () => {
  const current = generation();
  current.descriptor.files.empty = {source: 'resources/empty.cfg', target: '/game/empty.cfg', revision: 'empty-r1', bytes: 0,
    sha256: createHash('sha256').update(new Uint8Array()).digest('hex')};
  current.descriptor.components.resource = {type: 'resource', files: ['empty']}; current.files.empty = {objectId: 'empty-object', revision: 'empty-r1'};
  api.validatePackageDescriptor(current.descriptor);
  const f = acquisitionFixture({current}), r = runtimeFixture([], {readResource: (value, id) => api.readManagedRuntimeResource(value, id,
    {readObject: async () => ({data: id === 'empty' ? new ArrayBuffer(0) : bytes.buffer})})});
  await api.prepareGame(gameInput(f, settingsFixture(), {runtime: r.service}));
  assert.ok(r.writes.includes('/game/empty.cfg'));
});

for (const productId of ['th10','th10mp','th16','th20']) for (const language of ['ja','lang_zh-hans'])
  test(productId + ' file-only frame opens the ' + language + ' directory without starting gameplay', async () => {
    const state = settingsFixture({productId, language, languages:[{id:'ja',pack:null},{id:'lang_zh-hans',pack:{url:'must-not-fetch.zip',bytes:3,sha256:hash}}]});
    const installed = generation();
    installed.game = installed.descriptor.game = installed.descriptor.runtimeRequirement.target = state.snapshot.gameId;
    const acquisition = {acquire:async()=>({kind:'managed',generation:installed}), getMetadata:()=>({siteManifest:null})};
    const plan = await api.prepareFilePlan(gameInput({acquisition}, state, {productId}));
    const r = runtimeFixture();
    await r.service.prepare(plan);
    const url = new URL(r.navigations.at(-1));
    assert.deepEqual(url.searchParams.getAll('language'), [language]);
    assert.equal(r.service.getSnapshot().saveLanguage, language);
    assert.equal(plan.runtimeVariant, productId === 'th10mp' ? 'multiplayer' : 'normal');
    assert.equal(r.service.getSnapshot().fileOnly, true);
    assert.equal(r.outbound.some(message => ['configure','launch','write'].includes(message.command)), false);
  });

test('main 6263: file-only reaches native ready without configure, MIDI, language or gameplay', async () => {
  const f = acquisitionFixture({catalogValue: catalog('newer')}); let decisions = 0, midi = 0;
  const state = settingsFixture({music: 'ogg-full', language: 'lang_en', languages: [{id: 'ja', pack: null}, {id: 'lang_en', pack: {url: 'must-not-fetch.zip', bytes: 3, sha256: hash}}]});
  const plan = await api.prepareFilePlan(gameInput(f, state, {decideUpdate: async () => {decisions++; return 'confirm';}, prepareMidi: async () => {midi++;}}));
  assert.equal(plan.fileOnly, true); assert.equal(plan.localCatalogRuntime, true); assert.equal(plan.publishedRuntime, false);
  const r = runtimeFixture(); await r.service.prepare(plan);
  assert.equal(r.service.getSnapshot().ready, true); assert.equal(r.service.getSnapshot().launched, false);
  assert.equal(r.outbound.some(message => message.command === 'configure'), false);
  assert.equal(decisions, 0); assert.equal(midi, 0); assert.equal(r.writes.length, 0);
  await assert.rejects(r.service.launch());
  assert.equal(r.outbound.some(message => message.command === 'launch'), false);
});

test('a late cancel refreshes committed raw DATA instead of reporting a rollback', async () => {
  const controller = new AbortController(), game = 'th08';
  const gameData = {...host().games.th06.gameData, path: 'th08.dat'};
  const file = Object.assign(new Blob([bytes]), {name: gameData.path});
  let forwarded, committed;
  const f = acquisitionFixture({hostValue: {games: {[game]: {gameData}}}, dependencies: {
    installAcquired: async ({descriptor, signal}) => {
      forwarded = signal;
      committed = {game, descriptor, id: 'committed'};
      controller.abort();
      return {generation: committed, installation: null};
    },
  }});
  assert.equal(await f.acquisition.importPackage({game, file, signal: controller.signal}), committed);
  assert.equal(forwarded, controller.signal);
  assert.deepEqual(f.calls, ['refresh:th08']);
});

for (const form of ['runtime', 'runtimes']) test(`main 4018 and original package/legacy tests: historical ${form} is accepted, executable files excluded from FS`, async () => {
  const original = generation(), descriptor = structuredClone(original.descriptor);
  descriptor.files.entry = {source: 'runtime/th06.html', target: '/runtime/th06.html', revision: 'html-r1', bytes: 4};
  descriptor.files.script = {source: 'runtime/th06.js', target: '/runtime/th06.js', revision: 'js-r1', bytes: 2};
  descriptor.base.files.push('entry', 'script');
  const declaration = {type: 'html', entry: 'entry', playerProtocol: 'eagler-touhou/player/1', bootstrap: ['entry', 'script', 'game-data']};
  if (form === 'runtime') descriptor.runtime = declaration;
  else {descriptor.defaultRuntime = 'normal'; descriptor.runtimes = {normal: declaration};}
  let parsed;
  const f = acquisitionFixture({dependencies: {installZip: async input => {parsed = input;
    return {generation: {...original, descriptor: input.descriptor, files: {...original.files, entry: ref('entry'), script: ref('script')}}, installation: null};}}});
  const zip = zipSync({'package.json': strToU8(JSON.stringify(descriptor)), 'runtime/th06.html': strToU8('html'), 'runtime/th06.js': strToU8('js')}, {level: 0});
  const installed = await f.acquisition.importPackage({game: 'th06', file: new Blob([zip])});
  assert.ok(parsed.descriptor[form]); assert.deepEqual(api.packageResourceIds(installed), ['font', 'unicode']);
  assert.ok(installed.descriptor[form], 'historical declaration remains import data; it is not silently deleted');
});

test('main 5948: hosted preload retains validated authority and asset URL without fake Package generation', async () => {
  const f = acquisitionFixture({current: null, hostValue: host({}, true)});
  const plan = await api.prepareFilePlan(gameInput(f));
  assert.equal(plan.generation, null); assert.equal(plan.directPreloadHost, f.metadata.siteManifest);
  const r = runtimeFixture(); await r.service.prepare(plan);
  const source = new URL(r.service.getSnapshot().source);
  assert.equal(source.searchParams.get('asset'), `sha256-${hash}`);
  assert.equal(source.searchParams.get('runtimeVariant'), 'normal'); assert.equal(source.searchParams.has('managedData'), false);
  assert.equal(r.retained.length, 0); assert.equal(r.dataReads.length, 0);
  const invalid = structuredClone(plan); invalid.directPreloadHost.shared.resourceMode = 'external';
  delete invalid.directPreloadHost.shared.vanillaFont; delete invalid.directPreloadHost.shared.unicodeFont;
  invalid.directPreloadHost.games.th06.package = {revision: '0123456789abcdef', descriptor: 'th06.package.json'};
  api.validateSiteManifest(invalid.directPreloadHost);
  const other = runtimeFixture(); await assert.rejects(other.service.prepare(invalid), /preload|hosted/i);
});

test('main 5971: resolved Runtime plan hook precedes native navigation and distinguishes direct DATA from managed Package loading', async () => {
  for (const direct of [false, true]) {
    const order = [], f = acquisitionFixture(direct ? {current: null, hostValue: host({}, true)} : {}), r = runtimeFixture(order);
    let observed;
    const result = await api.prepareGame(gameInput(f, settingsFixture(), {runtime: r.service, onRuntimePlan(plan) {
      assert.equal(r.navigations.length, 0); observed = structuredClone(plan); order.push('resolved-plan');
      plan.entry = 'https://untrusted.invalid/mutation.html';
    }}));
    assert.equal(observed.generation === null, direct); assert.equal(!!observed.directPreloadHost, direct);
    assert.ok(order.indexOf('resolved-plan') < order.indexOf('native-ready'));
    assert.equal(result.plan.entry, './runtime/th06/th06.html', 'observer cannot change Runtime code authority');
  }
});

test('offline-first: cached acquisition never waits for an update decision or download', async () => {
  const f=acquisitionFixture({catalogValue:catalog('newer'),dependencies:{installPublished:async()=>assert.fail('No foreground update')}});
  const request={productId:'th06',music:'none',language:'ja',decideUpdate:async()=>assert.fail('No pre-download prompt')};
  const result=await f.acquisition.acquire(request);
  assert.equal(result.generation,f.current);assert.equal(result.deferredUpdate.generation,f.current);
  const controller=new AbortController();controller.abort();
  await assert.rejects(f.acquisition.acquire({...request,signal:controller.signal}),{name:'AbortError'});
});

test('room entry keeps a valid imported package without offering a remote replacement',async()=>{
  const initial=generation();initial.game=initial.descriptor.game=initial.descriptor.runtimeRequirement.target='th075';
  initial.descriptor.runtimeRequirement.th075Resources=1;
  const f=acquisitionFixture({current:initial,catalogValue:catalog('remote-revision')});
  const result=await f.acquisition.acquire({productId:'th075mp',music:'none',language:'ja',updateBeforePrepare:true,
    decideUpdate:async()=>assert.fail('a local import revision is not a publication update')});
  assert.equal(result.generation,initial);assert.equal(result.deferredUpdate,null);
});

test('a legacy th075 publication cannot replace an existing independent-resource installation',async()=>{
  const initial=generation();initial.game=initial.descriptor.game=initial.descriptor.runtimeRequirement.target='th075';
  initial.descriptor.runtimeRequirement.th075Resources=1;
  initial.descriptor.runtimeRequirement.dataLayout='sha256-cdb08e7492f7454f11e1af075ad1c334f18a5d3e65f1462244c692b9120dd3b9';
  const base=host(),hostValue={...base,games:{th075:{...base.games.th06,gameData:{...base.games.th06.gameData,path:'th075.data',layout:'sha256-31f13ab255731fc7490659c30a8105ce7377a873c26ef64c8c7af1e9e0669759'}}}};
  const f=acquisitionFixture({current:initial,source:'remote',hostValue,catalogValue:{...catalog(),games:{th075:{revision:'legacy',descriptor:'old.package.json'}}},
    dependencies:{installPublished:async()=>assert.fail('a legacy publication must not restore DATA')}});
  const result=await f.acquisition.acquire({productId:'th075',music:'none',language:'ja'});
  assert.equal(result.generation,initial);assert.equal(result.deferredUpdate,null);
  await f.acquisition.startBackgroundUpdate({generation:initial,installation:{source:'remote'}},{productId:'th075',music:'none',language:'ja'});
});

for (const decision of ['confirm', 'cancel']) test(`room entry: ${decision} update decision finishes before native preparation and never defers a match update`, async () => {
  const events = []; const newer = generation({revision: 'newer', id: 'newer'});
  const f = acquisitionFixture({source:'remote', catalogValue: catalog('newer'), dependencies: {installPublished: async (_game, options) => {
    events.push('install'); assert.equal(options.expectedGenerationId, f.current.id);
    f.setCurrent(newer); return {generation: newer};
  }}});
  const result = await f.acquisition.acquire({productId: 'th06mp', music: 'none', language: 'ja', updateBeforePrepare: true,
    decideUpdate: async () => {events.push('decision'); return decision;}});
  assert.deepEqual(events, decision === 'confirm' ? ['decision', 'install'] : ['decision']);
  assert.equal(result.generation.descriptor.revision, decision === 'confirm' ? 'newer' : 'package-r1');
  assert.equal(result.deferredUpdate, null);
});

for (const productId of ['th06', 'th06mp']) test(`${productId}: beauty selection requires a committed local installation`, () => {
  const {model} = settingsFixture({productId});
  model.refreshContext({...model.getSnapshot().context, beautyInstalled: false});
  model.setGameVersion('beauty'); assert.equal(model.getSnapshot().gameVersion, 'original');
  model.refreshContext({...model.getSnapshot().context, beautyInstalled: true});
  model.setGameVersion('beauty'); assert.equal(model.getSnapshot().gameVersion, 'beauty');
  model.setGameVersion('original'); assert.equal(model.getSnapshot().gameVersion, 'original');
});

test('in-game room resource warming does not navigate or configure the running native title', async () => {
  const f = acquisitionFixture(), state = settingsFixture({productId: 'th06mp'});
  let midi = 0;
  const result = await api.prepareRoomResourcePlan(gameInput(f, state, {productId: 'th06mp', multiplayer: {kind: 'room-preload'}, prepareMidi: async () => {midi++;}}));
  assert.equal(result.plan.runtimeVariant, 'multiplayer'); assert.equal(result.plan.generation, f.current);
  assert.equal(result.plan.configure.options.netplayMode, undefined);
  assert.equal(midi, 0, 'no-music resource warming does not require live MIDI ownership');
  await assert.rejects(api.prepareRoomResourcePlan(gameInput(f, state)), /room-entry intent/);
});

test('TH14 late spectator mounts later-stage BGM before native launch', async () => {
  const initial = generation({ogg: ['track-1', 'track-2']});
  initial.game = initial.descriptor.game = initial.descriptor.runtimeRequirement.target = 'th14';
  initial.descriptor.files['game-data'].target = '/th14.dat';
  const published = catalog();
  published.games.th14 = published.games.th06;
  delete published.games.th06;
  const downloads = [];
  const f = acquisitionFixture({current: initial, catalogValue: published, testBuild: true, dependencies: {
    installPublished: async (game, {addFileIds}) => {
      assert.equal(game, 'th14');
      downloads.push(addFileIds);
      return {generation: added(initial, addFileIds)};
    },
  }});
  const r = runtimeFixture();
  const prepared = await api.prepareGame(gameInput(f, settingsFixture({productId: 'th14mp', music: 'ogg-stream'}), {
    productId: 'th14mp', runtime: r.service,
    multiplayer: {kind: 'room', options: {netplayMode: 'lan', netplayUrl: 'wss://relay.invalid/?room=th14mp-1234',
      netplayPlayer: 0, netplayPlayerCount: 3, netplaySeed: 1, netplayDifficulty: 1,
      netplaySpectator: true, netplaySpectatorId: 'spectator-test'}},
  }));
  assert.deepEqual(downloads, [['track-1', 'track-2', 'track-3', 'track-4']]);
  assert.equal(prepared.music, 'ogg-stream');
  const configure = r.outbound.find(message => message.command === 'configure');
  assert.equal(configure.music, 'ogg');
  assert.equal(configure.options.netplaySpectator, true);
});

test('room preparation carries the selected language independently of its one-time pack payload', async () => {
  const manifest = {schema:'eagler-touhou/thcrap-static-pack/1',game:'th06',language:'lang_zh-hans',runtimeVersion:'fixture',
    files:[{path:'/thcrap/th06/msg.bin',bytes:bytes.length}]};
  const archive = zipSync({'manifest.json':strToU8(JSON.stringify(manifest)),'thcrap/th06/msg.bin':bytes});
  const languages = [{id:'ja',pack:null},{id:'lang_zh-hans',pack:{url:'language/zh.zip',bytes:archive.length,
    sha256:createHash('sha256').update(archive).digest('hex'),runtimeVersion:'fixture'}}];
  const f = acquisitionFixture({hostValue:host({multiplayerRuntime:'runtime/th06/multiplayer/th06.html',languageOptions:languages,languages:languages.slice(1)}),fetchImpl:async()=>new Response(archive)});
  for (const language of ['lang_zh-hans','ja']) {
    const state = settingsFixture({productId:'th06mp',language,languages});
    const result = await api.prepareRoomResourcePlan(gameInput(f,state,{productId:'th06mp',multiplayer:{kind:'room-preload'}}));
    assert.equal(result.language,language);
    assert.equal(result.plan.configure.language,language,'run binding and room return omit the already mounted pack');
    assert.equal(result.plan.configure.runtimePack?.language ?? 'ja',language);
  }
});

for (const productId of ['th06', 'th06mp']) test(productId + ': late cancel after download refreshes installation and stops preparation', async () => {
  const controller = new AbortController(), room = productId === 'th06mp';
  const next = generation({id: 'updated', revision: 'newer'});
  const f = acquisitionFixture({current: room ? generation() : null, source: 'remote', hostValue: room ? null : host(),
    catalogValue: catalog('newer'), dependencies: {installPublished: async (_game, options) => {
      assert.equal(options.signal, controller.signal);
      f.setCurrent(next);
      controller.abort();
      return {generation: next};
    }}});
  await assert.rejects(f.acquisition.acquire({productId, music: 'none', language: 'ja', signal: controller.signal,
    updateBeforePrepare: room, decideUpdate: async () => 'confirm'}), {name: 'AbortError'});
  assert.equal(f.current, next);
  assert.equal(f.calls.filter(value => value === 'refresh:th06').length, 1);
});

test('room entry: cancellation during update decision cannot install or replace the current package', async () => {
  const controller = new AbortController(), initial = generation();
  const f = acquisitionFixture({source:'remote', current: initial, catalogValue: catalog('newer'), dependencies: {installPublished: async () => assert.fail('cancelled update must not install')}});
  await assert.rejects(f.acquisition.acquire({productId: 'th06mp', music: 'none', language: 'ja', updateBeforePrepare: true, signal: controller.signal,
    decideUpdate: async () => {controller.abort(); return 'confirm';}}), {name: 'AbortError'});
  assert.equal(f.current, initial);
});

test('offline-first: failed background download keeps current and never announces an update', async () => {
  const warnings = [], f = acquisitionFixture({catalogValue: catalog('newer'), dependencies: {installPublished: async () => {throw new Error('fixture download failed');}}});
  const result = await f.acquisition.acquire({productId: 'th06', music: 'none', language: 'ja', decideUpdate: async () => 'confirm', onWarning: value => warnings.push(value)});
  assert.equal(result.generation, f.current);
  await assert.rejects(f.acquisition.startBackgroundUpdate(result.deferredUpdate,{productId:'th06',music:'none',language:'ja',onWarning:value=>warnings.push(value)}),/fixture download failed/);
  assert.deepEqual(warnings, []);
});

test('offline-first: updates start after launch and notify only after download succeeds', async () => {
  for (const mode of ['success', 'failure', 'cancel']) {
    const activity = [], update = new AbortController(); let f;
    f = acquisitionFixture({catalogValue: catalog('newer'), dependencies: {installPublished: async () => {
      activity.push('install');
      if (mode === 'failure') throw new Error('fixture failed update');
      if (mode === 'cancel') {update.abort(); throw new DOMException('Cancelled', 'AbortError');}
      const next = generation({id: 'updated', revision: 'newer'}); f.setCurrent(next); return {generation: next};
    }}});
    const r = runtimeFixture(),warnings=[],ready=[];
    const prepared=await api.prepareGame(gameInput(f,settingsFixture(),{runtime:r.service,updateSignal:update.signal,
      decideUpdate:async()=>assert.fail('No prompt before complete download'),
      onWarning:message=>warnings.push(message),onUpdateReady:epoch=>ready.push(epoch),onUpdateActivity:active=>activity.push(active)}));
    assert.deepEqual(activity,[]);await r.service.launch();await prepared.startBackground();
    assert.deepEqual(activity,['install']);
    assert.equal(r.service.getSnapshot().generationId,'installed-1','Running DATA remains pinned');
    assert.equal(f.current.id,mode==='success'?'updated':'installed-1');
    assert.deepEqual(warnings,[]);
    assert.deepEqual(ready,mode==='success'?[r.service.getSnapshot().epoch]:[]);
  }
});

test('main 5904: ordinary acquisition cancellation exists only during an actual install and always finishes', async () => {
  for (const mode of ['installed', 'direct', 'success', 'failure', 'cancel']) {
    const activity = [], controller = new AbortController();
    const f = acquisitionFixture({current: mode === 'installed' ? generation() : null,
      hostValue: host(), catalogValue: mode === 'installed' || mode === 'direct' ? null : catalog(),
      dependencies: {installPublished: async () => {
        activity.push('install');
        if (mode === 'failure') throw new Error('fixture failed acquisition');
        if (mode === 'cancel') {controller.abort(); throw new DOMException('Cancelled', 'AbortError');}
        return {generation: generation()};
      }}});
    const pending = api.prepareFilePlan(gameInput(f, settingsFixture(), {signal: controller.signal,
      onAcquisitionActivity: value => activity.push(value)}));
    if (mode === 'failure') await assert.rejects(pending, /fixture failed acquisition/);
    else if (mode === 'cancel') await assert.rejects(pending, {name: 'AbortError'});
    else await pending;
    assert.deepEqual(activity, mode === 'installed' || mode === 'direct' ? [] : [true, 'install', false], mode);
  }
});

test('main 3953: development resource acquisition has the same actual-operation cancellation lifetime', async () => {
  for (const mode of ['success', 'failure', 'cancel']) {
    const activity = [], controller = new AbortController(), declared = host().games.th06;
    const development = api.validateSiteManifest({...host(), profile: 'web-development', games: {th08: {
      ...declared, runtime: api.PRODUCT_GAMES.th08.runtime, gameData: {...declared.gameData, path: 'th08.data', source: 'development/th08.dat'},
    }}});
    let current = null;
    const acquisition = api.createPackageAcquisition({baseUrl, translate: t, metadata: {getSnapshot: () => ({siteManifest: development, releaseCatalog: null}),
      initialize: async () => {throw new Error('Development current must already be installed');}},
      fetchImpl: async (url, options) => {
        assert.equal(String(url), `${baseUrl}development/th08.dat`); assert.equal(options.signal, controller.signal); return new Response(bytes);
      }, dependencies: {readCurrent: async () => ({generation: current, installation: null}),
        repairInstalled: async installed => installed.generation, installAcquired: async options => {
        activity.push('install');
        if (mode === 'failure') throw new Error('fixture development failed');
        if (mode === 'cancel') {controller.abort(); throw new DOMException('Cancelled', 'AbortError');}
        assert.deepEqual(new Uint8Array(await options.acquire('game-data', options.descriptor.files['game-data'])), bytes);
        current = {id: 'development', game: 'th08', descriptor: options.descriptor, files: {'game-data': ref('game-data')}};
        return {generation: current};
      }}});
    const pending = acquisition.acquire({productId: 'th08', music: 'none', language: 'ja', signal: controller.signal,
      onAcquisitionActivity: value => activity.push(value)});
    if (mode === 'failure') await assert.rejects(pending, /fixture development failed/);
    else if (mode === 'cancel') await assert.rejects(pending, {name: 'AbortError'});
    else assert.equal((await pending).generation, current);
    assert.deepEqual(activity, [true, 'install', false]);
  }
});

test('main 1392/5744: acquisition reports game downloads and background updates to the same tracker', async () => {
  const called = [];
  const network = {packageFetch: game => async () => {called.push(`foreground:${game}`); return new Response('');},
    backgroundFetch: async () => {called.push('background'); return new Response('');}};
  const dependencies = {installPublished: async (_game, options) => {await options.fetchImpl('https://launcher.invalid/package'); return {generation:generation({revision:options.catalog.games.th06.revision})};}};
  const first = acquisitionFixture({current: null, hostValue: host(), catalogValue: catalog(), network, dependencies});
  await first.acquisition.acquire({productId: 'th06', music: 'none', language: 'ja'});
  const update = acquisitionFixture({hostValue: host(), catalogValue: catalog('newer'), network, dependencies});
  await update.acquisition.acquire({productId: 'th06', music: 'none', language: 'ja', decideUpdate: async () => 'confirm'});
  await update.acquisition.startBackgroundUpdate({generation: update.current, installation: {source: 'local'}}, {productId: 'th06', music: 'none', language: 'ja'});
  assert.deepEqual(called, ['foreground:th06', 'foreground:th06']);
});

test('main 4126 and language-fallback original: native ready precedes optional language; failure uses Japanese for this launch only', async () => {
  const order = [], warnings = [], languageActivity = [], languages = [{id: 'ja', pack: null}, {id: 'lang_en', title: 'English', pack: {url: 'language/en.zip', bytes: 3, sha256: hash, runtimeVersion: 'runtime-r1'}}];
  const f = acquisitionFixture({hostValue: host({languageOptions: languages, languages: languages.slice(1)}), fetchImpl: async () => {order.push('language'); return {ok: false, status: 404};}});
  const state = settingsFixture({language: 'lang_en', languages}), before = JSON.stringify([...state.storage]), r = runtimeFixture(order);
  const result = await api.prepareGame(gameInput(f, state, {runtime: r.service, onWarning: value => warnings.push(value),
    onLanguageDownloadActivity: value => languageActivity.push(value), prepareMidi: async () => {order.push('midi');}}));
  assert.equal(result.language, 'ja'); assert.equal(state.model.getSnapshot().language, 'lang_en'); assert.equal(JSON.stringify([...state.storage]), before);
  assert.ok(order.indexOf('native-ready') < order.indexOf('language')); assert.ok(order.indexOf('language') < order.indexOf('configure'));
  assert.equal(order.includes('midi'), false, 'music:none does not prepare MIDI');
  assert.deepEqual(warnings, [t('language.launchFallback', {language: 'English', reason: '/deploy/language/en.zip: HTTP 404'})]);
  assert.equal(result.plan.configure.runtimePack, null); assert.equal(result.plan.configure.options.thpracLocale, 'ja-JP');
  assert.equal(result.plan.configure.language, 'ja');
  assert.deepEqual(languageActivity, [true, false]);
});

test('main 4126: closing the launch during a language download aborts the session', async () => {
  const order = [], activity = [], warnings = [], controller = new AbortController();
  const languages = [{id: 'ja', pack: null}, {id: 'lang_en', title: 'English', pack: {url: 'language/en.zip', bytes: 3, sha256: hash}}];
  const f = acquisitionFixture({fetchImpl: async () => {order.push('language'); controller.abort(); throw new DOMException('Cancelled', 'AbortError');}});
  const state = settingsFixture({language: 'lang_en', languages}), r = runtimeFixture(order), before = JSON.stringify([...state.storage]);
  await assert.rejects(api.prepareGame(gameInput(f, state, {runtime: r.service, signal: controller.signal,
    onLanguageDownloadActivity: value => activity.push(value), onWarning: value => warnings.push(value)})), {name: 'AbortError'});
  assert.ok(order.indexOf('native-ready') < order.indexOf('language')); assert.equal(order.includes('configure'), false);
  assert.deepEqual(activity, [true, false]); assert.deepEqual(warnings, []); assert.equal(JSON.stringify([...state.storage]), before);
});

test('skipping a language download starts in Japanese and preserves preferences', async () => {
  const order = [], activity = [], warnings = [], controller = new AbortController();
  const languages = [{id: 'ja', pack: null}, {id: 'lang_en', title: 'English', pack: {url: 'language/en.zip', bytes: 3, sha256: hash}}];
  const f = acquisitionFixture({fetchImpl: async () => {order.push('language'); controller.abort(); throw new DOMException('Cancelled', 'AbortError');}});
  const state = settingsFixture({language: 'lang_en', languages}), r = runtimeFixture(order), before = JSON.stringify([...state.storage]);
  const result = await api.prepareGame(gameInput(f, state, {runtime: r.service, optionalDownloadSignal: controller.signal,
    onLanguageDownloadActivity: value => activity.push(value), onWarning: value => warnings.push(value)}));
  assert.equal(result.language, 'ja'); assert.equal(result.music, 'none');
  assert.ok(order.indexOf('native-ready') < order.indexOf('language')); assert.equal(order.includes('configure'), true);
  assert.deepEqual(activity, [true, false]); assert.deepEqual(warnings, []); assert.equal(JSON.stringify([...state.storage]), before);
});

test('OGG startup downloads and keeps a single-file soundtrack enabled', async () => {
  const current = generation();
  current.descriptor.components.ogg.files = ['track-1'];
  const acquisition = {
    getMetadata: () => ({siteManifest: host()}),
    getPublication: async () => ({catalog: catalog(), catalogUrl: new URL('release-catalog.json', baseUrl).href}),
    getPackageFetch: () => fetch,
    installPublished: async (_game, {addFileIds}) => {
      assert.deepEqual(addFileIds, ['track-1']);
      return {generation: added(current, addFileIds)};
    },
    refreshInstalled: async () => {},
  };
  const result = await api.ensureOggStartup({generation: current, music: 'ogg-stream', acquisition, translate: t});
  assert.equal(result.music, 'ogg-stream');
  assert.ok(result.generation.files['track-1']?.objectId);
});

test('complete-set OGG startup waits for every declared file and preserves DATA', async () => {
  const current = generation({ogg: ['track-1', 'track-2']}), gate = deferred(), requests = [];
  let completed = false;
  const acquisition = {
    getMetadata: () => ({siteManifest: host()}),
    getPublication: async () => ({catalog: catalog(), catalogUrl: new URL('release-catalog.json', baseUrl).href}),
    getPackageFetch: () => fetch,
    installPublished: async (_game, options) => {requests.push(options.addFileIds); await gate.promise; return {generation: added(current, options.addFileIds)};},
    refreshInstalled: async () => {},
  };
  const pending = api.ensureOggStartup({generation: current, music: 'ogg-stream', completeSet: true, acquisition, translate: t}).then(result => {completed = true; return result;});
  for (let i = 0; i < 8; i++) await Promise.resolve();
  assert.deepEqual(requests, [['track-1', 'track-2', 'track-3', 'track-4']]);
  assert.equal(completed, false);
  gate.resolve();
  const result = await pending;
  assert.equal(result.music, 'ogg-stream');
  assert.deepEqual(result.generation.files['game-data'], current.files['game-data']);
  for (const id of requests[0]) assert.ok(result.generation.files[id]?.objectId);
});

test('complete OGG startup accepts a single continuous stream and downloads it before launch', async () => {
  const current = generation(), requests = [];
  current.descriptor.components.ogg.files = ['track-1'];
  const acquisition = {
    getMetadata: () => ({siteManifest: host()}),
    getPublication: async () => ({catalog: catalog(), catalogUrl: new URL('release-catalog.json', baseUrl).href}),
    getPackageFetch: () => fetch,
    installPublished: async (_game, options) => {requests.push(options.addFileIds); return {generation: added(current, options.addFileIds)};},
    refreshInstalled: async () => {},
  };
  const result = await api.ensureOggStartup({generation: current, music: 'ogg-stream', completeSet: true, acquisition, translate: t});
  assert.deepEqual(requests, [['track-1']]);
  assert.equal(result.music, 'ogg-stream');
  assert.ok(result.generation.files['track-1'].objectId);
  const cached = await api.ensureOggStartup({generation: result.generation, music: 'ogg-stream', completeSet: true, acquisition, translate: t});
  assert.equal(cached.music, 'ogg-stream');
  assert.equal(requests.length, 1);
  const normal = await api.ensureOggStartup({generation: result.generation, music: 'ogg-stream', acquisition, translate: t});
  assert.equal(normal.music, 'ogg-stream');
  assert.equal(requests.length, 1);
});

test('room title starts after two OGG tracks and keeps downloading across match binding', async () => {
  const initial=generation(),gate=deferred(),third=deferred(),installs=[],order=[];
  const state=settingsFixture({productId:'th06mp',music:'ogg-stream'});
  let f;
  f=acquisitionFixture({current:initial,catalogValue:catalog(),dependencies:{installPublished:async(_game,options)=>{
    installs.push([...options.addFileIds]);await gate.promise;
    const next=added(f.current,options.addFileIds);f.setCurrent(next);return {generation:next,installation:null};
  }}});
  const r=runtimeFixture(order,{readResource:async(value,id)=>{
    if(id==='track-3')await third.promise;
    return api.readManagedRuntimeResource(value,id,{readObject:async()=>({data:bytes.buffer})});
  }});let prepared=false;
  const pending=api.prepareGame(gameInput(f,state,{productId:'th06mp',runtime:r.service,multiplayer:{kind:'room-preload'}})).then(value=>{prepared=true;return value;});
  for(let n=0;n<100&&!installs.length;n++)await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(installs,[['track-1','track-2']]);
  assert.equal(prepared,false,'cannot advertise ready while the music barrier is unresolved');
  gate.resolve();const result=await pending;
  assert.equal(r.service.getSnapshot().phase,'prepared');assert.equal(r.service.getSnapshot().launched,false);
  assert.deepEqual(result.plan.localOgg.fileIds,['track-1','track-2']);
  assert.equal(r.writes.filter(path=>path.endsWith('.ogg')).length,2);
  await r.service.prepareRoomPreview(result.runtimeSnapshot.epoch);
  const background=result.startBackground();await flush();
  assert.equal(r.service.getSnapshot().launched,false);
  assert.deepEqual(installs.at(-1),['track-3']);
  await r.service.configurePreparedRoom(result.runtimeSnapshot.epoch,{netplayMode:'lan',netplayUrl:'wss://relay.invalid/?run=1'});
  await r.service.launch();third.resolve();await background;
  assert.equal(result.startBackground(),background,'one background owner spans title and match');
  assert.deepEqual(installs,[['track-1','track-2'],['track-3'],['track-4']]);
  assert.deepEqual(r.writes.filter(path=>path.endsWith('.ogg')).sort(),['/bgm/track-1.ogg','/bgm/track-2.ogg','/bgm/track-3.ogg','/bgm/track-4.ogg']);
});

test('room titles share the ordinary OGG startup pair across progressive multiplayer products',()=>{
  for(const game of ['th05','th06','th07','th08','th10','th11','th12','th128','th15','th17','th19']){
    const local=generation({ogg:['track-1','track-2']});local.game=local.descriptor.game=game;
    const startup=api.oggStartup(local,{productId:game+'mp',music:'ogg-stream'});
    assert.deepEqual(startup.fileIds,['track-1','track-2'],game);assert.equal(startup.ready,true,game);
  }
});

test('th13 room requires every declared track before startup',()=>{
  const local=generation({ogg:['track-1','track-2']});local.game=local.descriptor.game='th13';
  const startup=api.oggStartup(local,{productId:'th13mp',music:'ogg-stream'});
  assert.deepEqual(startup.fileIds,['track-1','track-2','track-3','track-4']);
  assert.equal(startup.ready,false);
});

for(const game of ['th09','th14'])test(`${game} room preload keeps the full music barrier before role binding`,async()=>{
  const initial=generation(),requests=[];
  initial.game=initial.descriptor.game=initial.descriptor.runtimeRequirement.target=game;
  initial.descriptor.files['game-data'].source=game+'.data';
  initial.descriptor.files['game-data'].target=game==='th14'?'/th14.dat':'/'+game+'.data';
  const publication={schema:'eagler-touhou/release-catalog/1',games:{[game]:{revision:'package-r1',descriptor:`games/${game}/package.json`}}};
  let f;
  f=acquisitionFixture({current:initial,catalogValue:publication,dependencies:{installPublished:async(_,options)=>{
    requests.push([...options.addFileIds]);const next=added(f.current,options.addFileIds);f.setCurrent(next);return {generation:next};
  }}});
  const r=runtimeFixture(),productId=game+'mp';
  const prepared=await api.prepareGame(gameInput(f,settingsFixture({productId,music:'ogg-stream'}),{
    productId,runtime:r.service,multiplayer:{kind:'room-preload'},
  }));
  assert.deepEqual(requests,[['track-1','track-2','track-3','track-4']]);
  assert.equal(prepared.plan.localOgg.fileIds.length,4);
});

test('import-only launch waits for two locally converted tracks instead of falling back to silence',async()=>{
  const initial=generation(),site=host(),gate=deferred(),requests=[];
  initial.descriptor.runtimeRequirement.dataLayout=site.games.th06.gameData.layout;
  site.shared={resourceMode:'import'};
  site.games.th06.offlineCompatibility={schema:'eagler-touhou/offline-game-pack/1',
    runtimeCompatibility:{protocol:'eagler-touhou/1',dataLayout:site.games.th06.gameData.layout,versionSource:'offline-pack'},
    requiredShared:['/msgothic.ttc','/unifont.otf'],languages:{source:'offline-pack',baseline:['ja']}};
  const f=acquisitionFixture({current:initial,hostValue:site}),r=runtimeFixture();
  const task={getSnapshot:()=>({generation:f.current,done:false,completed:0,total:4}),
    waitFor:async ids=>{requests.push(ids);await gate.promise;const next=added(initial,ids);f.setCurrent(next);return next;}};
  const acquisition={...f.acquisition,getOriginalMusicTask:()=>task};
  let settled=false;
  const pending=api.prepareGame(gameInput(f,settingsFixture({music:'ogg-stream'}),{acquisition,runtime:r.service})).then(value=>{settled=true;return value;});
  for(let n=0;n<100&&!requests.length;n++)await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(requests,[['track-1','track-2']]);assert.equal(settled,false);
  gate.resolve();const result=await pending;
  assert.equal(result.music,'ogg-stream');assert.deepEqual(result.plan.localOgg.fileIds,['track-1','track-2']);
  assert.equal(result.plan.generation.files['track-3'],undefined);
});
test('main 5768 and music availability original: exactly two OGG tracks gate startup, DATA stays pinned, remaining tracks start after launch', async () => {
  const initial = generation(), order = [], installs = [], progress = [], third = deferred(), state = settingsFixture({music: 'ogg-full'});
  let f;
  f = acquisitionFixture({current: initial, catalogValue: catalog(), dependencies: {installPublished: async (_game, options) => {
    const ids = [...options.addFileIds]; installs.push(ids); order.push(`download:${ids.join(',')}`);
    if (ids.includes('track-3')) await third.promise;
    const next = added(f.current, ids); f.setCurrent(next); return {generation: next, installation: null};
  }}});
  const r = runtimeFixture(order, {onLocalResourceProgress: value => progress.push(value)}), before = JSON.stringify([...state.storage]);
  const result = await api.prepareGame(gameInput(f, state, {runtime: r.service, prepareMidi: async music => {order.push(`midi:${music}`);}}));
  assert.deepEqual(installs, [['track-1', 'track-2']]);
  assert.ok(order.indexOf('native-ready') < order.indexOf('download:track-1,track-2'));
  assert.ok(order.indexOf('download:track-1,track-2') < order.indexOf('midi:ogg-full'));
  assert.ok(order.indexOf('midi:ogg-full') < order.indexOf('configure'));
  assert.equal(result.plan.generation.id, initial.id); assert.notEqual(result.plan.resourceGeneration.id, initial.id);
  assert.deepEqual(result.plan.localOgg.fileIds, ['track-1', 'track-2']);
  // Main installs these with two Promise.all workers; completion order is unspecified.
  assert.deepEqual(r.writes.filter(path => path.endsWith('.ogg')).sort(), ['/bgm/track-1.ogg', '/bgm/track-2.ogg']);
  const localEvents = progress.length;
  const refreshes = f.calls.filter(value => value === 'refresh:th06').length;
  await r.service.launch(); let complete = false; const background = result.startBackground().then(() => {complete = true;});
  await flush(); assert.equal(complete, false); assert.equal(r.service.getSnapshot().launched, true);
  assert.deepEqual(installs.at(-1), ['track-3']); third.resolve(); await background;
  assert.deepEqual(installs, [['track-1', 'track-2'], ['track-3'], ['track-4']]);
  assert.equal(f.calls.filter(value => value === 'refresh:th06').length, refreshes + 1, 'publish installed metadata once for the background batch');
  assert.equal(JSON.stringify([...state.storage]), before); assert.equal(r.dataReads.length, 0, 'DATA bridge remains native-pulled; no optional task replaces it');
  assert.ok(r.retained.some(value => value.id === initial.id)); assert.ok(r.writes.includes('/bgm/track-4.ogg'));
  assert.ok(localEvents > 0); assert.equal(progress.length, localEvents,
    'main 5858 remote progressive FS attachment never emits local-OGG ready/progress');
});

for (const preview of [false,true]) for (const closeEarly of [false, true]) test(`original conversion attaches committed music to its own instance (preview: ${preview}, close early: ${closeEarly})`, async () => {
  const initial = generation({ogg:['track-1', 'track-2']}), final = added(initial, ['track-3', 'track-4']);
  const gate = deferred(), listeners = new Set(), progress = [], state = settingsFixture({productId:preview?'th06mp':'th06',music:'ogg-stream'});
  let status = {generation:initial, completed:2, total:4, name:'track-3.ogg', done:false, error:null};
  const original = {done:gate.promise, getSnapshot:() => status,
    subscribe(listener) {listeners.add(listener); return () => listeners.delete(listener);},
    waitFor:async () => {await gate.promise; return final;}};
  const f = acquisitionFixture({current:initial, catalogValue:catalog('new-remote-revision')});
  const acquisition = {...f.acquisition, getOriginalMusicTask:() => original};
  const r = runtimeFixture([]);
  const prepared = await api.prepareGame(gameInput(f, state, {acquisition, runtime:r.service, ...(preview?{productId:'th06mp',multiplayer:{kind:'room-preload'}}:{}), onProgress:value => progress.push(value)}));
  if(preview)await r.service.prepareRoomPreview(prepared.runtimeSnapshot.epoch);else await r.service.launch();
  const background = prepared.startBackground(); await flush();
  assert.equal(r.writes.filter(path => path.endsWith('.ogg')).length, 2);
  assert.ok(progress.some(value => value.presentation?.phase === 'converting'));
  if (closeEarly) await r.service.close();
  status = {...status, generation:final, completed:4, done:true}; for (const listener of listeners) listener(); gate.resolve();
  await background;
  assert.equal(r.writes.filter(path => path.endsWith('.ogg')).length, closeEarly ? 2 : 4);
  assert.equal(listeners.size, 0);
  assert.equal(f.calls.includes('background'), false, 'a remote package update must not replace an active original import');
});

test('startup reuses required shared fonts before consulting a remote publication',async()=>{
  const initial=generation();initial.game='th10';initial.descriptor={...initial.descriptor,game:'th10'};
  const required=api.PRODUCT_GAMES.th10.requiredShared;assert.ok(required.length);
  for(const id of initial.descriptor.base.files)if(required.includes(initial.descriptor.files[id].target))delete initial.files[id];
  const ready=structuredClone(initial);
  required.forEach(target=>{const id=Object.keys(ready.descriptor.files).find(id=>ready.descriptor.files[id].target===target);ready.files[id]=ref(id);});
  const acquisition={reuseSharedFonts:async(value,targets)=>{assert.equal(value,initial);assert.deepEqual(targets,required);return ready;},getPublication:async()=>assert.fail('cached fonts must work offline')};
  assert.equal(await api.ensureRequiredSharedResources(initial,acquisition),ready);
});

test('zero-track local import enters preparation and waits only for the startup pair',async()=>{
  const initial=generation(), pair=added(initial,['track-1','track-2']), gate=deferred();
  let requested,finished=false;
  const progress=[];
  const acquisition={getOriginalMusicTask:()=>({getSnapshot:()=>({generation:initial,completed:0,total:4,done:false}),
    waitFor:async ids=>{requested=ids;await gate.promise;return pair;}})};
  const pending=api.ensureOggStartup({generation:initial,productId:'th06',music:'ogg-stream',acquisition,translate:t,onProgress:value=>progress.push(value)})
    .then(value=>{finished=true;return value;});
  await flush();assert.equal(finished,false);assert.deepEqual(requested,['track-1','track-2']);
  assert.ok(progress.some(value=>value.presentation?.phase==='converting' && value.presentation.loaded===0));
  gate.resolve();const result=await pending;assert.equal(result.generation,pair);assert.equal(result.music,'ogg-stream');
  assert.equal(pair.files['track-3'],undefined);
});

test('complete-soundtrack preparation waits for the local converter instead of downloading another package', async () => {
  const initial = generation({ogg:['track-1','track-2']}), final = added(initial, ['track-3','track-4']), gate = deferred();
  let requested, finished = false;
  const acquisition = {getOriginalMusicTask:() => ({getSnapshot:() => ({generation:initial}),
    waitFor:async ids => {requested = ids; await gate.promise; return final;}})};
  const pending = api.ensureOggStartup({generation:initial, productId:'th06',music:'ogg-stream',acquisition,completeSet:true,translate:t})
    .then(result => {finished = true; return result;});
  await flush(); assert.equal(finished, false);
  assert.deepEqual(requested, ['track-1','track-2','track-3','track-4']);
  gate.resolve(); const result = await pending; assert.equal(result.generation, final); assert.equal(result.music, 'ogg-stream');
});

test('main concurrent OGG startup waits for both tracks even when the second finishes first', async () => {
  const order = [], first = deferred(), secondWritten = deferred();
  const f = acquisitionFixture({current: generation({ogg: ['track-1', 'track-2']}), catalogValue: catalog()});
  const r = runtimeFixture(order, {readResource: async (value, id) => {
    if (id === 'track-1') await first.promise;
    return api.readManagedRuntimeResource(value, id, {readObject: async () => ({data: bytes.buffer})});
  }});
  const write = r.native.FS.writeFile;
  r.native.FS.writeFile = path => {write(path); if (path === '/bgm/track-2.ogg') secondWritten.resolve();};
  let prepared = false;
  const pending = api.prepareGame(gameInput(f, settingsFixture({music: 'ogg-full'}), {runtime: r.service}))
    .then(result => {prepared = true; return result;});
  await secondWritten.promise;
  assert.deepEqual(r.writes.filter(path => path.endsWith('.ogg')), ['/bgm/track-2.ogg']);
  assert.equal(prepared, false);
  // Main configures its MIDI sentinel before installing local OGG, then gates launch.
  assert.equal(order.includes('configure'), true);
  assert.equal(order.includes('launch'), false);
  first.resolve(); await pending;
  assert.deepEqual(r.writes.filter(path => path.endsWith('.ogg')), ['/bgm/track-2.ogg', '/bgm/track-1.ogg']);
  assert.equal(prepared, true);
  assert.equal(order.includes('configure'), true);
});

test('main 5807: skipping optional downloads starts without waiting for MIDI without rewriting explicit OGG preference', async () => {
  const optional = new AbortController(), warnings = [], state = settingsFixture({music: 'ogg-full'});
  const f = acquisitionFixture({catalogValue: catalog(), dependencies: {installPublished: async () => {optional.abort(); throw new DOMException('Cancelled', 'AbortError');}}});
  const before = JSON.stringify([...state.storage]), modes = [], r = runtimeFixture();
  const result = await api.prepareGame(gameInput(f, state, {runtime: r.service, optionalDownloadSignal: optional.signal,
    prepareMidi: async mode => modes.push(mode), onWarning: message => warnings.push(message)}));
  assert.equal(result.music, 'none'); assert.equal(result.plan.localOgg, undefined); assert.deepEqual(modes, []);
  assert.deepEqual(warnings, []); assert.equal(state.model.getSnapshot().musicPreference, 'ogg-full'); assert.equal(JSON.stringify([...state.storage]), before);
});

test('main optional startup music operation has a distinct bounded cancellation lifetime and always finishes', async () => {
  for (const mode of ['installed', 'success', 'failure', 'optional-cancel', 'launch-abort']) {
    const activity = [], optional = new AbortController(), launch = new AbortController(); let f;
    f = acquisitionFixture({current: generation({ogg: mode === 'installed' ? ['track-1', 'track-2'] : []}), catalogValue: catalog(),
      dependencies: {installPublished: async () => {
        activity.push('install');
        if (mode === 'failure') throw new Error('fixture optional music failed');
        if (mode === 'optional-cancel') {optional.abort(); throw new DOMException('Cancelled', 'AbortError');}
        if (mode === 'launch-abort') {launch.abort(); throw new DOMException('Cancelled', 'AbortError');}
        const next = added(f.current, ['track-1', 'track-2']); f.setCurrent(next); return {generation: next};
      }}});
    const r = runtimeFixture(), pending = api.prepareGame(gameInput(f, settingsFixture({music: 'ogg-full'}), {runtime: r.service,
      signal: launch.signal, optionalDownloadSignal: optional.signal, onMusicDownloadActivity: value => activity.push(value)}));
    if (mode === 'launch-abort') await assert.rejects(pending, {name: 'AbortError'});
    else assert.equal((await pending).music, mode === 'failure' ? 'midi' : mode === 'optional-cancel' ? 'none' : 'ogg-full');
    assert.deepEqual(activity, mode === 'installed' ? [] : [true, 'install', false], mode);
  }
});

test('loaded Package cannot be replaced by optional resources from another DATA generation', async () => {
  // Strengthens the same-session assertion in main 5780–5804 with the existing
  // canonical generation pin; it does not change import format acceptance.
  const initial = generation(), warnings = [];
  const f = acquisitionFixture({current: initial, catalogValue: catalog(), dependencies: {installPublished: async () => {
    const different = added(initial, ['track-1', 'track-2']); different.files['game-data'] = {...ref('game-data'), objectId: 'other-data'};
    return {generation: different, installation: null};
  }}});
  const r = runtimeFixture(), result = await api.prepareGame(gameInput(f, settingsFixture({music: 'ogg-full'}), {runtime: r.service, onWarning: message => warnings.push(message)}));
  assert.equal(result.music, 'midi'); assert.equal(result.plan.generation.id, initial.id); assert.equal(result.plan.resourceGeneration, undefined);
  assert.deepEqual(warnings, [t('music.initialOggFailed', {reason: t('music.initialOggPersistFailed')})]);
});

test('main 5850: in-flight background OGG may persist after close but never writes into a replacement/native-closed document', async () => {
  const third = deferred(), initial = generation({ogg: ['track-1', 'track-2']}); let installedAfterClose = false, f;
  f = acquisitionFixture({current: initial, catalogValue: catalog(), dependencies: {installPublished: async (_game, options) => {
    assert.deepEqual(options.addFileIds, ['track-3']); assert.equal(options.signal, undefined);
    await third.promise; const next = added(initial, ['track-3']); f.setCurrent(next); installedAfterClose = true;
    return {generation: next, installation: null};
  }}});
  const r = runtimeFixture(), result = await api.prepareGame(gameInput(f, settingsFixture({music: 'ogg-stream'}), {runtime: r.service}));
  await r.service.launch(); const background = result.startBackground(); await flush();
  await r.service.close(); third.resolve(); await background;
  assert.equal(installedAfterClose, true); assert.equal(f.current.files['track-3'].objectId, ref('track-3').objectId);
  assert.equal(r.writes.includes('/bgm/track-3.ogg'), false); assert.equal(r.writes.includes('/bgm/track-4.ogg'), false);
});

test('main 1048 and 4114: multiplayer game check uses native-ready continuation, waits for a frame, retires without gameplay transport or save', async () => {
  const order = [], languages = [{id: 'ja', pack: null}, {id: 'lang_en', title: 'English', pack: {url: 'language/en.zip', bytes: 3, sha256: hash}}];
  const f = acquisitionFixture({fetchImpl: async () => {order.push('language'); return {ok: false, status: 404};}});
  const state = settingsFixture({productId: 'th06mp', language: 'lang_en', languages}), r = runtimeFixture(order);
  let done = false;
  const check = api.prepareGameCheck(gameInput(f, state, {productId: 'th06mp', runtime: r.service,
    signal: new AbortController().signal, multiplayer: {kind: 'preflight'}})).then(value => {done = true; return value;});
  void check.catch(() => {});
  await snapshotWhen(r.service, snapshot => snapshot.launched);
  assert.equal(done, false); assert.equal(r.service.getSnapshot().launched, true);
  assert.ok(order.indexOf('native-ready') < order.indexOf('language')); assert.ok(order.indexOf('language') < order.indexOf('configure'));
  const configure = r.outbound.find(message => message.command === 'configure');
  assert.equal(Object.keys(configure.options).some(key => key.startsWith('netplay')), false);
  r.firstFrame(); const prepared = await check;
  assert.equal(prepared.language, 'ja'); assert.equal(done, true); assert.equal(r.service.getSnapshot().ready, false);
  assert.equal(r.outbound.some(message => message.command === 'sync'), false, 'native dry run never creates a save session');
  assert.equal(r.navigations.at(-1), 'about:blank');
});

test('historical OGG: optional size/hash and descriptor-declared target remain accepted like main createLocalMusicInstall', async () => {
  // Original test-package-descriptor explicitly permits missing byte length and
  // custom targets; app 3598–3632 verifies the declared target and optional size.
  const current = generation({ogg: ['track-1', 'track-2']});
  for (const id of ['track-1', 'track-2']) {
    delete current.descriptor.files[id].bytes; delete current.descriptor.files[id].sha256;
    current.descriptor.files[id].target = `/historical-music/${id}.ogg`;
  }
  const f = acquisitionFixture({current}), r = runtimeFixture();
  const result = await api.prepareGame(gameInput(f, settingsFixture({music: 'ogg-stream'}), {runtime: r.service}));
  assert.equal(result.music, 'ogg-stream');
  assert.deepEqual(r.writes.filter(path => path.endsWith('.ogg')), ['/historical-music/track-1.ogg', '/historical-music/track-2.ogg']);
  await r.service.launch(); assert.equal(r.service.getSnapshot().launched, true);
});

test('main 1506/2001: metadata arrival resolves default language from saved choice, not a temporary Japanese-only catalog', () => {
  const values = new Map(), model = api.createGameSettingsModel({storage: {getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key)}});
  const context = {...settingsFixture().snapshot.context, uiLocale: 'zh-CN', languages: [{id: 'ja', pack: null}]};
  model.hydrate(context); assert.equal(model.getSnapshot().language, 'ja');
  const available = {...context, languages: [...context.languages, {id: 'lang_zh-hans', pack: null}]};
  model.restoreHostPreferences(available); assert.equal(model.getSnapshot().language, 'lang_zh-hans');
  model.setLanguage('ja'); model.refreshContext(available);
  assert.equal(model.getSnapshot().language, 'ja', 'an explicit durable Japanese preference still wins');
});

test('main disclosure lifetime: ordinary product changes preserve folds; a fresh lobby options lifetime restores its defaults only', () => {
  const model = api.createGameSettingsModel({storage: null}), context = settingsFixture().snapshot.context;
  model.hydrate({...context, mobile: true}); model.setDisclosure('touch', false); model.setDisclosure('advanced', true);
  model.hydrate({...context, productId: 'th07', mobile: true});
  assert.deepEqual(model.getSnapshot().disclosure, {touch: false, files: true, audio: false, display: true, advanced: true});
  const lobby = {...context, productId: 'th06mp', mobile: true};
  model.hydrate(lobby); model.setDisclosure('files', false); model.setDisclosure('advanced', true);
  model.hydrate(lobby);
  assert.deepEqual(model.getSnapshot().disclosure, {touch: true, files: false, audio: false, display: true, advanced: true});
  model.hydrate(lobby, {resetDisclosure: true});
  assert.deepEqual(model.getSnapshot().disclosure, {touch: true, files: true, audio: false, display: true, advanced: false});
  model.hydrate({...context, mobile: true});
  assert.deepEqual(model.getSnapshot().disclosure, {touch: false, files: true, audio: false, display: true, advanced: true});
});

test('main 3630: initial two OGG reads run together; failure fences a sibling that completes after MIDI fallback', async () => {
  const current = generation({ogg: ['track-1', 'track-2']}), first = deferred(), second = deferred(), both = deferred();
  const reads = [], progress = [], f = acquisitionFixture({current});
  const r = runtimeFixture([], {onLocalResourceProgress: value => progress.push(value), readResource: async (value, id) => {
    if (id === 'track-1' || id === 'track-2') {
      reads.push(id); if (reads.length === 2) both.resolve();
      return id === 'track-1' ? first.promise : second.promise;
    }
    return api.readManagedRuntimeResource(value, id, {readObject: async () => ({data: bytes.buffer})});
  }});
  const pending = api.prepareGame(gameInput(f, settingsFixture({music: 'ogg-stream'}), {runtime: r.service}));
  void pending.catch(() => {}); await both.promise;
  assert.deepEqual(reads, ['track-1', 'track-2'], 'both startup reads are in flight before either settles');
  first.resolve(null); const result = await pending; assert.equal(result.music, 'midi');
  second.resolve({buffer: bytes.buffer, bytes: bytes.length, fileId: 'track-2', path: '/bgm/track-2.ogg'}); await flush();
  assert.equal(r.writes.some(path => path.endsWith('.ogg')), false);
  assert.ok(progress.length > 0); assert.ok(progress.every(value => value.completed === 0 && value.loaded === 0));
  assert.equal(r.native.Module.touhouMusicMode, 'midi', 'late sibling must not restore OGG or revive transfer progress');
});

test('main 3630–3668: remaining local reads use concurrency two and stop sibling writes/progress after failure', async () => {
  const current = generation({ogg: ['track-1', 'track-2', 'track-3', 'track-4']}), third = deferred(), fourth = deferred(), both = deferred();
  const reads = [], progress = [], warnings = [], f = acquisitionFixture({current});
  const r = runtimeFixture([], {onLocalResourceProgress: value => progress.push(value), readResource: async (value, id) => {
    if (id === 'track-3' || id === 'track-4') {
      reads.push(id); if (reads.length === 2) both.resolve(); return id === 'track-3' ? third.promise : fourth.promise;
    }
    return api.readManagedRuntimeResource(value, id, {readObject: async () => ({data: bytes.buffer})});
  }});
  const result = await api.prepareGame(gameInput(f, settingsFixture({music: 'ogg-stream'}), {runtime: r.service, onWarning: message => warnings.push(message)}));
  assert.deepEqual({...progress.at(-1), speed: 0}, {epoch: result.runtimeSnapshot.epoch, game: 'th06', generationId: current.id,
    phase: 'initial', loaded: 6, total: 12, completed: 2, files: 4, speed: 0});
  await r.service.launch(); const background = result.startBackground(); void background.catch(() => {}); await both.promise;
  assert.deepEqual(reads, ['track-3', 'track-4']); third.reject(new Error('fixture remaining read failed')); await background;
  const before = progress.length;
  fourth.resolve({buffer: bytes.buffer, bytes: bytes.length, fileId: 'track-4', path: '/bgm/track-4.ogg'}); await flush();
  assert.deepEqual(warnings, [t('transfer.localOggPartialFailed', {reason: 'fixture remaining read failed'})]);
  assert.equal(r.writes.includes('/bgm/track-3.ogg'), false); assert.equal(r.writes.includes('/bgm/track-4.ogg'), false);
  assert.equal(progress.length, before); assert.equal(progress.at(-1).completed, 2); assert.equal(progress.at(-1).phase, 'remaining');
});

// Exercise the import service's outer-file admission before ZIP parsing.
test('TH075 imports its deployed 333.6 MiB package within a bounded per-game limit', async () => {
  const parsed = Error('reached ZIP parser');
  let calls=0;
  const f=acquisitionFixture({dependencies:{parseZip:async()=>{calls++;throw parsed;}}});
  for(const size of [349820470,512*1024*1024]) {
    const file=new Blob(['fixture']);Object.defineProperty(file,'size',{value:size});
    await assert.rejects(f.acquisition.importPackage({game:'th075',file}),e=>e===parsed);
  }
  assert.equal(calls,2);
  for(const [game,size] of [['th075',0],['th075',512*1024*1024+1],['th06',256*1024*1024+1]]) {
    const file=new Blob(['fixture']);Object.defineProperty(file,'size',{value:size});
    await assert.rejects(f.acquisition.importPackage({game,file}),/游戏数据包大小无效/);
  }
  assert.equal(calls,2,'Rejected files never reach the ZIP parser');
});

for (const productId of ['th09', 'th09mp']) for (const mode of ['ogg-stream', 'ogg-full']) test(`${productId} direct Replay prepares and mounts every OGG before launch (${mode})`, async () => {
  const initial = generation({ogg: ['track-1', 'track-2']}), gate = deferred(), installs = [];
  initial.game = initial.descriptor.game = 'th09';
  initial.descriptor.files['game-data'].source = 'th09.data'; initial.descriptor.files['game-data'].target = '/th09.data';
  for (const id of initial.descriptor.components.ogg.files) initial.descriptor.files[id].target = `/music/${id}.ogg`;
  const releaseCatalog = {schema: 'eagler-touhou/release-catalog/1', games: {th09: {revision: 'package-r1', descriptor: 'games/th09/package.json'}}};
  let f;
  f = acquisitionFixture({current: initial, catalogValue: releaseCatalog, dependencies: {installPublished: async (_game, options) => {
    installs.push([...options.addFileIds]); await gate.promise;
    const next = added(f.current, options.addFileIds); f.setCurrent(next); return {generation: next, installation: null};
  }}});
  const r = runtimeFixture(), state = settingsFixture({productId, music: mode});
  let completed = false;
  const pending = api.prepareGame(gameInput(f, state, {productId, replayPath: 'replay/A vs B/th9_ud0000.rpyx', runtime: r.service,
    ...(productId === 'th09mp' ? {multiplayer: {kind: 'replay'}} : {})})).then(result => {completed = true; return result;});
  await snapshotWhen(r.service, snapshot => snapshot.ready); await flush();
  assert.deepEqual(installs, [['track-1', 'track-2', 'track-3', 'track-4']]);
  assert.equal(completed, false); assert.equal(r.outbound.some(message => message.command === 'configure'), false);
  gate.resolve(); const result = await pending;
  assert.equal(result.music, mode); assert.equal(result.plan.configure.music, 'ogg');
  assert.deepEqual(result.plan.localOgg.fileIds, ['track-1', 'track-2', 'track-3', 'track-4']);
  assert.deepEqual(r.writes.filter(path => path.endsWith('.ogg')).sort(), ['track-1', 'track-2', 'track-3', 'track-4'].map(id => `/music/${id}.ogg`));
  assert.deepEqual(result.plan.generation.files['game-data'], initial.files['game-data']);
});

for (const mode of ['failure','cancel']) test(`background OGG publishes committed partial metadata once on ${mode}`, async () => {
  const initial=generation({ogg:['track-1','track-2']}),warnings=[];let f;
  f=acquisitionFixture({current:initial,catalogValue:catalog(),dependencies:{installPublished:async(_game,options)=>{
    const id=options.addFileIds[0];
    if(id==='track-4')throw mode==='cancel'?new DOMException('cancelled','AbortError'):new Error('fixture failed');
    const next=added(f.current,[id]);f.setCurrent(next);return {generation:next,installation:null};
  }}});
  const r=runtimeFixture(),result=await api.prepareGame(gameInput(f,settingsFixture({music:'ogg-stream'}),{runtime:r.service,onWarning:value=>warnings.push(value)}));
  const before=f.calls.filter(value=>value==='refresh:th06').length;
  await r.service.launch();await result.startBackground();
  assert.equal(f.calls.filter(value=>value==='refresh:th06').length,before+1);
  assert.ok(f.current.files['track-3']?.objectId);assert.equal(f.current.files['track-4'],undefined);
  assert.ok(r.writes.includes('/bgm/track-3.ogg'));assert.equal(r.writes.includes('/bgm/track-4.ogg'),false);
  assert.equal(warnings.length,1);
});
