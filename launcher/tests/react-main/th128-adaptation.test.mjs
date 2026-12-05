import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'vitest';
import {createGameSettingsModel} from '../../app/models/game-settings.ts';
import {createMetadataService} from '../../app/services/metadata.ts';
import {createGameInstallation} from '../../app/services/game-installation.ts';
import {liveRuntimeEntryAuthorized} from '../../app/services/runtime-entry-authority.ts';
import {HOST_PROTOCOL, productEnabledForBuild, productRequiresImport} from '../../src/contracts/product-catalog.mts';
import {RELEASE_CATALOG_SCHEMA} from '../../src/contracts/release-catalog.mts';
import {SITE_MANIFEST_SCHEMA, validateSiteManifest} from '../../src/contracts/site-manifest.mts';
import {createManagedRuntimeGenerationLease} from '../../src/launcher/runtime-generation-lease.mts';
import {gamePreferenceStorageKey} from '../../src/launcher/game-preferences.mts';
import {th128InstalledConfigure} from '../../src/launcher/th128-installed-config.mts';
import {ensureOggStartup} from '../../app/services/game-resources';
import {installedGamePlayable} from '../../app/services/metadata';
import {prepareTh128CloudLanguage} from '../../app/services/th128-cloud-language.ts';
import {provideTh128ManagedPackage, th128BasePackage, th128MountedLanguage} from '../../src/launcher/th128-managed-package.mts';
import {addPublishedTh128Languages, createImportOnlyGameEntry} from '../../lib/publication-host-seed.mjs';
import {publishedLanguageSelection} from '../../package/package-launcher.mjs';

// The DATA layout is a public format identifier. Bodies and installation
// references below are synthetic; no DAT, OGG, ZIP, service or browser is used.
const layout = 'sha256-58cd45fe7cac9af281d9de993a527ccfbbe6f27b89bcd0ca98a7031333fce200';
const hostOrigin = 'https://launcher.example.invalid/';
const entry = '/fixtures/th128/th128.html';
const language = {id: 'lang_zh-hans', title: '简体中文', pack: null};

function packageFixture() {
  const generation = {id: 'install-1', game: 'th128', files: {}, descriptor: {
    schema: 'eagler-touhou/package/1', game: 'th128', revision: 'fixture', files: {},
    runtimeRequirement: {protocol: HOST_PROTOCOL, target: 'th128', dataFile: 'game-data', dataLayout: layout},
    base: {files: ['game-data']},
    components: {ogg: {type: 'ogg', files: []}, language: {type: 'language', entries: [{id: language.id, file: 'language-zh'}]}},
  }};
  const objects = new Map();
  const add = (id, target, value) => {
    const body = Uint8Array.of(value, 0);
    const sha256 = createHash('sha256').update(body).digest('hex');
    generation.descriptor.files[id] = {source: `fixture/${id}`, target, bytes: body.length, sha256, revision: sha256.slice(0, 16)};
    generation.files[id] = {objectId: `fixture-${id}`, revision: sha256.slice(0, 16)};
    objects.set(id, body);
  };
  add('game-data', '/th128.dat', 1);
  add('language-zh', '/__eagler/language/lang_zh-hans.zip', 2);
  for (const [index, track] of ['00', '01', '02', '05', '06', '07', '08', '09', '10', '11'].entries()) {
    const id = `music-${track}`;
    add(id, `/music/th128_${track}.ogg`, index + 3);
    generation.descriptor.components.ogg.files.push(id);
  }
  const lease = createManagedRuntimeGenerationLease();
  lease.bind('th128', generation);
  const reads = [];
  const read = (selected, id) => {
    assert.equal(selected, generation);
    reads.push(id);
    const body = objects.get(id);
    return {fileId: id, path: generation.descriptor.files[id].target, bytes: body.length, buffer: body.slice().buffer};
  };
  return {lease, generation, reads, ports: {
    generation, epoch: 4,
    checkCurrent() {assert.equal(lease.resolve({game: 'th128', generation: generation.id}), generation);},
    async readData(selected) {return read(selected, 'game-data');},
    async readResource(selected, id) {return read(selected, id);},
  }};
}

test('TH128 publishes three choices and mounts only the installed edition', async () => {
  const {generation, ports} = packageFixture();
  const {descriptor} = generation;
  descriptor.components.language.entries.unshift({id: 'ja', file: 'language-ja'});
  descriptor.files['language-ja'] = {...descriptor.files['language-zh'],
    source: 'fixture/language-ja', target: '/__eagler/language/lang_ja.zip'};
  descriptor.components.language.entries.push({id: 'lang_en', file: 'language-en'});
  descriptor.files['language-en'] = {...descriptor.files['language-zh'],
    source: 'fixture/language-en', target: '/__eagler/language/lang_en.zip'};
  assert.deepEqual(publishedLanguageSelection(descriptor, 'ja'), {language: ['ja']});
  assert.deepEqual(publishedLanguageSelection(descriptor, 'lang_zh-hans'), {language: ['lang_zh-hans']});
  assert.deepEqual(publishedLanguageSelection(descriptor, 'lang_en'), {language: ['lang_en']});
  assert.equal(th128InstalledConfigure('lang_en', 'ogg-full', {}, 'lang_en').configure.language, 'en');
  assert.equal(th128MountedLanguage(generation), 'lang_zh-hans');
  const {managedPackage} = await provideTh128ManagedPackage(ports);
  const mounted = JSON.parse(new TextDecoder().decode(managedPackage.descriptor));
  assert.deepEqual(mounted.components.language.entries, [{id: 'lang_zh-hans', file: 'language-zh'}]);
  assert.ok(!Object.hasOwn(mounted.files, 'language-ja'));
  assert.ok(!Object.hasOwn(mounted.files, 'language-en'));
  await assert.rejects(managedPackage.readFile('language-ja'), /not declared/);
});

function hostFixture() {
  const {bytes, sha256} = packageFixture().generation.descriptor.files['game-data'];
  return {schema: SITE_MANIFEST_SCHEMA, protocol: HOST_PROTOCOL, profile: 'test-local-adapter',
    shared: {resourceMode: 'import', testBuild: true},
    games: {th128: {runtime: entry, gameData: {path: 'th128.dat', bytes, sha256, version: `sha256-${sha256}`, layout},
      music: {midi: {files: [], supported: false}, ogg: null}, features: {thprac: true},
      languages: [], languageOptions: [language], offlineCompatibility: {
        schema: 'eagler-touhou/offline-game-pack/1',
        runtimeCompatibility: {protocol: HOST_PROTOCOL, dataLayout: layout, versionSource: 'offline-pack'},
        requiredShared: [], languages: {source: 'offline-pack', baseline: [language.id]},
      },
    }},
  };
}

test('TH128 lists shared fonts for old installations and declares them in new manifests', async () => {
  const fonts = ['/msgothic.ttc', '/unifont.otf'];
  const host = hostFixture();
  host.shared.resourceMode = 'external';
  const legacy = validateSiteManifest(host);
  const fresh = createImportOnlyGameEntry('th128', entry, {thprac: true});
  assert.deepEqual(fresh.offlineCompatibility.requiredShared, fonts);
  const {generation} = packageFixture();
  const service = createGameInstallation({
    baseUrl: hostOrigin,
    translate: key => key,
    acquisition: {
      readCurrent: async () => ({generation}),
      getMetadata: () => ({siteManifest: legacy}),
      getPublication: async () => ({catalog: null}),
      readSharedFont: async target => target === fonts[0] ? new Blob(['ttcf']) : null,
    },
  });
  const plan = await service.plan('th128', 'original');
  assert.deepEqual(plan.required.slice(1).map(({id, ready, downloadable}) => ({id, ready, downloadable})), [
    {id: fonts[0], ready: true, downloadable: true},
    {id: fonts[1], ready: false, downloadable: true},
  ]);
});

test('the production Host publishes Fairy Wars only in the beta library', async () => {
  const runtime = 'runtime/th128/' + 'a'.repeat(64) + '/th128.html';
  const multiplayer = 'runtime/th128/multiplayer/' + 'c'.repeat(64) + '/th128.html?hosted=1';
  const game = createImportOnlyGameEntry('th128', runtime, {thprac: true}, multiplayer);
  const host = validateSiteManifest({schema: SITE_MANIFEST_SCHEMA, protocol: HOST_PROTOCOL, profile: 'web-release',
    shared: {resourceMode: 'external', testBuild: false, runtimeManifest: 'runtime-manifest.json', netplayRelay: 'wss://relay.example.org/play/'}, games: {th128: game}});
  for (const testBuild of [false, true]) {
    const service = createMetadataService({baseUrl: hostOrigin, storage: null, testBuild, mobile: false,
      webAudioAvailable: true, webMidiAvailable: false, translate: (_locale, key) => key,
      fetchImpl: async url => Response.json(new URL(url).pathname === '/site-manifest.json'
        ? host : {schema: RELEASE_CATALOG_SCHEMA, games: {}})});
    try {
      await service.initialize();
      assert.equal(service.getSnapshot().siteManifestError, null);
      assert.deepEqual(service.getSnapshot().products, testBuild ? ['th128','th128mp'] : []);
      assert.equal(service.getSnapshot().siteManifest.games.th128.runtime, runtime);
    } finally {service.dispose();}
  }
});

test('TH128 preview authorizes only the declared same-origin single-player entry', () => {
  const host = validateSiteManifest(hostFixture());
  const plan = {game: 'th128', runtimeVariant: 'normal', entry, runtimeHost: host};
  assert.equal(productRequiresImport('th128'), true);
  assert.equal(productEnabledForBuild('th128', false), false);
  assert.equal(productEnabledForBuild('th128', host.shared.testBuild), true);
  assert.equal(liveRuntimeEntryAuthorized(plan, hostOrigin), true);
  for (const changed of [{entry: entry + '?other=1'}, {entry: entry + '#other'}, {runtimeVariant: 'multiplayer'}]) {
    assert.equal(liveRuntimeEntryAuthorized({...plan, ...changed}, hostOrigin), false);
  }
  const foreign = structuredClone(host);
  foreign.games.th128.runtime = 'https://other.example.invalid/th128.html';
  assert.equal(liveRuntimeEntryAuthorized({...plan, entry: foreign.games.th128.runtime, runtimeHost: foreign}, hostOrigin), false);
});

test('offline language baseline is a property of the published product', () => {
  const missingChinese = structuredClone(hostFixture());
  missingChinese.games.th128.offlineCompatibility.languages.baseline = ['ja'];
  assert.throws(() => validateSiteManifest(missingChinese), /invalid Site Manifest games/);
  const downloadHost = structuredClone(hostFixture());
  downloadHost.games.th128.gameData.source = '/th128.dat';
  assert.throws(() => validateSiteManifest(downloadHost), /invalid Site Manifest games/);

  const {games: {th128: other}, ...host} = structuredClone(hostFixture());
  other.gameData.path = 'th06.data';
  other.runtime = '/fixtures/th06/th06.html';
  other.languageOptions = [{id: 'ja', pack: null}];
  other.offlineCompatibility.languages.baseline = ['ja'];
  other.offlineCompatibility.requiredShared = ['/msgothic.ttc', '/unifont.otf'];
  const japaneseHost = {...host, games: {th06: other}};
  assert.doesNotThrow(() => validateSiteManifest(japaneseHost));
  other.offlineCompatibility.languages.baseline = [language.id];
  assert.throws(() => validateSiteManifest(japaneseHost), /invalid Site Manifest games/);
});

test('the real Launcher offers only the installed game language even in its Japanese interface', async () => {
  const installed = packageFixture().generation;
  const metadata = createMetadataService({
    baseUrl: hostOrigin, storage: null, mobile: false, webAudioAvailable: true, webMidiAvailable: false,
    translate: (_locale, key) => key,
    indexedDBFactory: {open() {throw new Error('This test does not open an installation database');}},
    async fetchImpl(request) {
      const path = new URL(request).pathname;
      if (path === '/site-manifest.json') return Response.json(hostFixture());
      if (path === '/release-catalog.json') return Response.json({schema: RELEASE_CATALOG_SCHEMA, games: {}});
      throw new Error(`Unexpected fixture metadata request: ${path}`);
    },
  });
  try {
    await metadata.initialize();
    assert.equal(metadata.getSnapshot().siteManifestError, null);
    assert.deepEqual(metadata.getSnapshot().products, ['th128']);
    metadata.acceptInstalledHint('th128', installed);
    const options = metadata.settingsContext('th128', 'ja');
    assert.deepEqual(options.musicAvailability.installed.oggFileIds.slice(0,2), ['music-07','music-00']);
    assert.deepEqual(options.languages.map(({id}) => id), [language.id]);
    const model = createGameSettingsModel({storage: null});
    model.hydrate(options);
    assert.equal(model.getSnapshot().language, language.id);
    model.setLanguage('ja');
    assert.equal(model.getSnapshot().language, language.id);
    assert.equal(model.getSnapshot().context.uiLocale, 'ja');
    assert.deepEqual(metadata.settingsContext('th06', 'ja').languages.map(({id}) => id), ['ja']);
  } finally {metadata.dispose();}
});

test('the parent requires the base while optional tracks may arrive after native ready', async () => {
  const missing = packageFixture();
  delete missing.generation.files['music-11'];
  await provideTh128ManagedPackage(missing.ports);
  assert.deepEqual(missing.reads, ['game-data']);
  delete missing.generation.files['language-zh'];
  await assert.rejects(provideTh128ManagedPackage(missing.ports), /prepared language index/);

  const complete = packageFixture();
  const {buffer, managedPackage} = await provideTh128ManagedPackage(complete.ports);
  assert.deepEqual([...new Uint8Array(buffer)], [1, 0]);
  assert.equal(managedPackage.version, 'th128-dat-ogg/1');
  assert.equal(managedPackage.generation, 'install-1');
  assert.equal(managedPackage.epoch, 4);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(managedPackage.descriptor)), complete.generation.descriptor);
  await assert.rejects(managedPackage.readFile('toString'), /not declared/);
  await assert.rejects(managedPackage.readFile('game-data'), /not declared/);
  const track = await managedPackage.readFile('music-05');
  assert.equal(track.path, '/music/th128_05.ogg');
  assert.deepEqual([...new Uint8Array(track.buffer)], [6, 0]);
  assert.deepEqual(complete.reads, ['game-data', 'music-05']);
});

test('a deferred read cannot escape after leaving one installation and reopening another', async () => {
  const fixture = packageFixture();
  let resume;
  const hold = new Promise(resolve => {resume = resolve;});
  const {managedPackage} = await provideTh128ManagedPackage({...fixture.ports,
    async readResource(...args) {const receipt = await fixture.ports.readResource(...args); await hold; return receipt;},
  });
  const rejected = assert.rejects(managedPackage.readFile('music-11'), /inactive game generation/);
  try {
    assert.deepEqual(fixture.reads, ['game-data', 'music-11']);
    fixture.lease.clear();
    fixture.lease.bind('th128', {...fixture.generation, id: 'install-2'});
  } finally {resume();}
  await rejected;
  await assert.rejects(managedPackage.readFile('language-zh'), /inactive game generation/);
  assert.deepEqual(fixture.reads, ['game-data', 'music-11']);
});

test('direct touch remains the TH128 default without overwriting another game and OGG is a full track', () => {
  const values = new Map();
  const storage = {getItem: key => values.get(key) ?? null, setItem: (key, value) => {values.set(key, value);}};
  const model = createGameSettingsModel({storage});
  const {generation} = packageFixture();
  const context = {uiLocale: 'ja', mobile: false, webMidiAvailable: false,
    musicAvailability: {audio: true, midiAvailable: false, importServer: true, remoteOggAdvertised: false},
  };
  const other = {...context, productId: 'th06', languages: [{id: 'ja', pack: null}]};
  const th128 = {...context, productId: 'th128', languages: [language]};
  th128.musicAvailability = {...context.musicAvailability, installed: {files: generation.files, oggFileIds: generation.descriptor.components.ogg.files}};
  model.hydrate(other);
  model.setOption('touchMovementMode', 'touch-unlimited');
  model.hydrate(th128);
  assert.equal(model.getSnapshot().options.touchMovementMode, 'touch');
  assert.equal(model.getSnapshot().music, 'ogg-full');
  assert.equal(model.getSnapshot().language, language.id);
  model.setMusic('none');
  model.hydrate(other);
  assert.equal(model.getSnapshot().options.touchMovementMode, 'touch-unlimited');
  model.hydrate(th128);
  assert.equal(model.getSnapshot().options.touchMovementMode, 'touch');
  assert.equal(model.getSnapshot().music, 'none');

  const options = {thpracEnabled: true, thpracLocale: 'ja', limitPresentationTo60: false, touchEnabled: true, touchMovementMode: 'touch'};
  const config = th128InstalledConfigure(language.id, 'ogg-full', options).configure;
  assert.deepEqual(config, {language: 'zh', music: 'ogg', runtimePack: null, options: {...options, oggDecodeMode: 'full'}});
  assert.equal(th128InstalledConfigure(language.id, 'none', options).configure.music, 'none');
});

test('TH128 can choose full OGG before the local installation hint is ready', () => {
  const stored = new Map();
  const storage = {getItem: key => stored.get(key) ?? null, setItem: (key, value) => {stored.set(key, value);}};
  const settings = createGameSettingsModel({storage});
  const source = {audio: true, midiAvailable: false, importServer: true, remoteOggAdvertised: false};
  const context = {productId: 'th128', uiLocale: 'zh-CN', mobile: false, webMidiAvailable: false,
    languages: [language], musicAvailability: source};
  settings.hydrate(context);
  assert.equal(settings.getSnapshot().music, 'none');
  settings.setMusic('none');
  settings.setMusic('ogg-stream'); // Shared install dialog requests OGG playback.
  assert.equal(settings.getSnapshot().musicPreference, 'ogg-full');
  assert.equal(settings.getSnapshot().musicPreferenceExplicit, true);
  assert.equal(settings.getSnapshot().music, 'none');
  settings.hydrate(context);
  assert.equal(settings.getSnapshot().musicPreference, 'ogg-full');
  const {generation} = packageFixture();
  settings.refreshContext({...context, musicAvailability: {...source, installed: {
    revision: generation.descriptor.revision, oggFileIds: generation.descriptor.components.ogg.files, files: generation.files,
  }}});
  assert.equal(settings.getSnapshot().music, 'ogg-full');
  assert.equal(th128InstalledConfigure(language.id, settings.getSnapshot().music, {}).configure.music, 'ogg');
});

test('an implicit no-resource fallback does not persist TH128 with music off', () => {
  const key = gamePreferenceStorageKey('th128');
  let saved = JSON.stringify({music: 'none', musicPreferenceExplicit: false});
  const storage = {getItem: id => id === key ? saved : null, setItem: (id, value) => {if (id === key) saved = value;}};
  const settings = createGameSettingsModel({storage});
  const context = {productId: 'th128', uiLocale: 'zh-CN', mobile: false, webMidiAvailable: false, languages: [language],
    musicAvailability: {audio: true, midiAvailable: false, importServer: true, remoteOggAdvertised: false}};
  settings.hydrate(context);
  assert.equal(settings.getSnapshot().musicPreference, 'ogg-full');
  settings.commitPreferences();
  assert.equal(JSON.parse(saved).music, 'ogg-full');
  settings.setMusic('none');
  settings.hydrate(context);
  assert.equal(settings.getSnapshot().musicPreference, 'none');
  assert.equal(settings.getSnapshot().musicPreferenceExplicit, true);
});

test('TH128 uses the common silent and first-two-track startup policies', async () => {
  const {generation} = packageFixture();
  for (const id of generation.descriptor.components.ogg.files) if (!['music-07','music-00'].includes(id)) delete generation.files[id];
  const input = {generation, productId:'th128', acquisition:{}, translate:key=>key};
  assert.equal(installedGamePlayable(generation, null), true);
  assert.equal((await ensureOggStartup({...input,music:'ogg-full'})).music, 'ogg-full');
  assert.equal((await ensureOggStartup({...input,music:'none'})).music, 'none');
  for (const id of generation.descriptor.components.ogg.files) delete generation.files[id];
  assert.equal((await ensureOggStartup({...input,music:'none'})).music, 'none');
  assert.equal(installedGamePlayable(generation, null), true);
});

test('TH128 installation honors unchecked music just like other games', async () => {
  const {generation}=packageFixture();
  for(const id of generation.descriptor.components.ogg.files)delete generation.files[id];
  for(const name of ['msgothic.ttc','unifont.otf']){
    generation.descriptor.files[name]={...generation.descriptor.files['game-data'],target:'/'+name};
    generation.descriptor.base.files.push(name);generation.files[name]={...generation.files['game-data']};
  }
  const acquisition={getOriginalMusicTask:()=>undefined,readCurrent:async()=>({generation}),
    reuseSharedFonts:async()=>generation,acquire:async()=>({kind:'managed',generation}),refreshInstalled:async()=>{},
    getMetadata:()=>({siteManifest:hostFixture()}),getPublication:async()=>({catalog:null,catalogUrl:hostOrigin+'release-catalog.json'})};
  const installation=createGameInstallation({acquisition,baseUrl:hostOrigin,translate:key=>key});
  const options={signal:new AbortController().signal},fetch=()=>{throw Error('No optional music request expected');};
  await installation.download({game:'th128',version:'original',music:false},options,fetch);
  await assert.rejects(installation.download({game:'th128',version:'original',music:true},options,fetch),/installResources.musicMissing/);
});

test('normal and co-op mount their server edition over the same DAT and OGG installation', async () => {
  const {generation, ports} = packageFixture();
  generation.descriptor = th128BasePackage(generation.descriptor);
  const names = ['ja', 'lang_zh-hans', 'lang_en', 'mp'];
  const normal = {}, resources = new Map(), paths = {};
  const digest = bytes => createHash('sha256').update(bytes).digest('hex');
  for (const [i, key] of names.entries()) {
    const id = key === 'mp' ? 'lang_zh-hans' : key, fileName = (id === 'ja' ? 'lang_ja' : id) + '.zip';
    const chunks = [Uint8Array.of(i, 1), Uint8Array.of(i, 2)];
    const parts = chunks.map(bytes => {
      const sha256 = digest(bytes);
      return {bytes: bytes.length, sha256, source: 'objects/' + sha256.slice(0, 2) + '/' + sha256 + '.bin'};
    });
    const file = {bytes: 4, sha256: digest(Buffer.concat(chunks)), revision: 'fixture',
      source: 'games/th128/language/' + fileName, target: '/__eagler/language/' + fileName, parts};
    const revision = file.sha256.slice(0, 16), path = 'games/th128/languages/' + revision + '/language.package.json';
    resources.set(new URL(path, hostOrigin).href, JSON.stringify({schema: 'eagler-touhou/th128-language/1', game: 'th128', locale: id, revision, file}));
    parts.forEach((part, n) => resources.set(new URL(part.source, new URL(path, hostOrigin)).href, chunks[n]));
    if (key !== 'mp') normal[id] = path;
    paths[key] = path;
  }
  for (const key of names) {
    const requested = [];
    const language = await prepareTh128CloudLanguage({packs: {normal, multiplayer: paths.mp}, multiplayer: key === 'mp',
      language: key, baseUrl: hostOrigin, translate: key => key, fetchImpl: async url => {
        const href = String(url);
        assert.ok(resources.has(href)); requested.push(href);
        return new Response(resources.get(href));
      }});
    assert.equal(requested[0], new URL(paths[key], hostOrigin).href);
    assert.equal(requested.length, 3);
    const handed = await provideTh128ManagedPackage({...ports, cloudLanguage: language});
    const id = 'language:' + language.id;
    const receipt = await handed.managedPackage.readFile(id);
    assert.equal(digest(new Uint8Array(receipt.buffer)), language.declaration.sha256);
    assert.equal(Object.keys(generation.descriptor.files).length, 11);
    assert.equal(generation.descriptor.components.language, undefined);
  }
});

test('TH128 publication keeps configured language versions and accepts a deployment override', () => {
  const path = revision => `games/th128/languages/${revision.repeat(16)}/language.package.json`;
  const current = {normal: {ja: path('a'), 'lang_zh-hans': path('b'), lang_en: path('c')}, multiplayer: path('d')};
  const host = {shared: {resourceMode: 'external'}, games: {th128: {th128LanguagePacks: current}}};
  assert.deepEqual(addPublishedTh128Languages(host).games.th128.th128LanguagePacks, current);
  const replacement = {normal: {ja: path('e'), lang_en: path('f')}, multiplayer: path('a')};
  assert.deepEqual(addPublishedTh128Languages(host, replacement).games.th128.th128LanguagePacks, replacement);
  assert.deepEqual(host.games.th128.th128LanguagePacks, current);
});
