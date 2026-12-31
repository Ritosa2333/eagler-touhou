/** Supplemental source-derived policy tests. Original browser scenarios remain
 * primary acceptance; this does not exercise native Runtime or saved files.
 * Main app.mts4880–4904,6587–6617,8680–8705,8737–8739,8914–8943,8531–8538. */
import {test, beforeAll as before, afterAll as after} from 'vitest';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {mkdir, mkdtemp, rm} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {build} from 'esbuild';

const project = fileURLToPath(new URL('../../', import.meta.url));
let work, api;
before(async () => {
  await mkdir(resolve(project, '.cache'), {recursive: true});
  work = await mkdtemp(resolve(process.env.EAGLER_TEST_OUTPUT_DIR || project, '.cache/react-main-settings-policy-'));
  const outfile = resolve(work, 'model.mjs');
  await build({absWorkingDir: project, entryPoints: ['app/models/game-settings.ts'], outfile,
    bundle: true, platform: 'node', format: 'esm', logLevel: 'silent',
    plugins: [{name: 'main-authored-mts', setup(context) {
      context.onResolve({filter: /^\.\.?\/.*\.mjs$/}, args => {
        const source = resolve(dirname(args.importer), args.path), authored = source.slice(0, -4) + '.mts';
        return source.replaceAll('\\', '/').startsWith(resolve(project, 'src').replaceAll('\\', '/') + '/') && existsSync(authored) ? {path: authored} : undefined;
      });
    }}],
  });
  api = await import(pathToFileURL(outfile).href);
});
after(async () => {if (work) await rm(work, {recursive: true, force: true});});

function fixture(productId = 'th06', storage = null) {
  const changes = [], context = {productId, uiLocale: 'en', mobile: false,
    webMidiAvailable: true, languages: [{id: 'ja', pack: null}, {id: 'lang_en', pack: null}],
    musicAvailability: {audio: true, midiAvailable: true, importServer: false, remoteOggAdvertised: true}};
  const model = api.createGameSettingsModel({storage, onChange: change => changes.push(change)});
  model.hydrate(context);
  return {model, context, changes, reset: () => api.settingsChangeResetsRuntime(changes.at(-1))};
}

test('th03 flashing preference applies live and persists locally across reopening', () => {
  const values = new Map(), changes = [];
  const storage = {getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value)};
  const context = fixture('th03mp').context;
  const model = api.createGameSettingsModel({storage, onChange: change => changes.push(change)});
  model.hydrate(context);
  assert.equal(model.getSnapshot().options.th03ReducedFlash, true);
  model.setOption('th03ReducedFlash', false);
  assert.equal(api.settingsChangeResetsRuntime(changes.at(-1)), false);
  const reopened = api.createGameSettingsModel({storage});
  reopened.hydrate(context);
  assert.equal(reopened.getSnapshot().options.th03ReducedFlash, false);
  const otherBrowser = api.createGameSettingsModel({storage: null});
  otherBrowser.hydrate(context);
  assert.equal(otherBrowser.getSnapshot().options.th03ReducedFlash, true);
});

test('recommended OGG can request preparation before tracks arrive and still needs WebAudio',()=>{
  const {model,context}=fixture();
  model.hydrate({...context,musicAvailability:{audio:true,midiAvailable:false,importServer:true,remoteOggAdvertised:false}});
  model.setMusic('none');model.setMusic('ogg-stream');
  assert.equal(model.getSnapshot().musicPreference,'none');
  model.setMusic('ogg-stream',{prepare:true});
  assert.equal(model.getSnapshot().musicPreference,'ogg-stream');
  assert.equal(model.getSnapshot().musicPreferenceExplicit,true);
  model.hydrate({...context,musicAvailability:{audio:false,midiAvailable:false,importServer:true,remoteOggAdvertised:false}});
  model.setMusic('none');model.setMusic('ogg-stream',{prepare:true});
  assert.equal(model.getSnapshot().musicPreference,'none');
});

test('game volume previews are live and committed levels follow the selected profile', () => {
  const values = new Map(), changes = [];
  const storage = {getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value)};
  const model = api.createGameSettingsModel({storage, onChange: change => changes.push(change)});
  const {context} = fixture('th06mp');
  model.hydrate(context);
  const before = new Map(values);
  model.previewOption('bgmVolume', 35);
  model.previewOption('sfxVolume', 65);
  assert.deepEqual(values, before);
  assert.equal(api.settingsChangeResetsRuntime(changes.at(-1)), false);
  model.commitPreview('bgmVolume');
  model.commitPreview('sfxVolume');
  model.hydrate({...context, productId: 'th07'});
  assert.equal(model.getSnapshot().options.bgmVolume, 35);
  model.setUseGlobalSettings(false);
  model.setOption('bgmVolume', 82);
  assert.equal(model.getSnapshot().options.bgmVolume, 82);
  model.hydrate({...context, productId: 'th06'});
  assert.equal(model.getSnapshot().options.bgmVolume, 35);
  assert.equal(model.getSnapshot().options.sfxVolume, 65);
  model.setOption('bgmVolume', 20);
  assert.equal(api.settingsChangeResetsRuntime(changes.at(-1)), false);
});

for (const global of [true, false]) test(`two pages can edit different preferences (global=${global})`, () => {
  const {context} = fixture();
  const values = new Map();
  const storage = {getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value)};
  const open = () => {
    const page = api.createGameSettingsModel({storage});
    page.hydrate(context);
    return page;
  };
  const first = open();
  if (!global) first.setUseGlobalSettings(false);
  const second = open();
  first.setLanguage('ja');
  first.setMusic('midi');
  first.setOption('pixelPerfectEnabled', true);
  first.setOption('bgmVolume', 99);
  second.setOption('sfxVolume', 90);
  const reopened = open().getSnapshot();
  assert.deepEqual([reopened.options.bgmVolume, reopened.options.sfxVolume], [99, 90]);
  assert.equal(reopened.options.pixelPerfectEnabled, true);
  assert.equal(reopened.language, 'ja');
  assert.equal(reopened.musicPreference, 'midi');
});

for (const selector of [null, '0', '1']) test(`volume retry resolves a previously unreadable profile (selector=${selector})`, () => {
  const key = 'eagler-touhou-use-global-v1-th06', local = 'eagler-touhou-game-options-v1-th06';
  const global = 'eagler-touhou-game-options-v1-global';
  const values = new Map([[local, JSON.stringify({options: {bgmVolume: 12, sfxVolume: 31}})],
    [global, JSON.stringify({options: {bgmVolume: 64, sfxVolume: 88}})]]);
  if (selector !== null) values.set(key, selector);
  let denied = selector === null ? local : key;
  const storage = {
    getItem(k) {
      if (k === denied) throw new Error('profile temporarily unavailable');
      return values.get(k) ?? null;
    },
    setItem(k, value) {values.set(k, value);},
  };
  const page = fixture('th06mp', storage).model;
  const before = new Map(values);
  page.setOption('sfxVolume', 49);
  assert.deepEqual(values, before, 'a readable fallback is not a confirmed destination');
  assert.equal(page.getSnapshot().options.sfxVolume, 88);
  denied = null;
  page.setOption('sfxVolume', 49);
  const target = selector === '1' ? global : local;
  const updated = JSON.parse(before.get(target));
  updated.options.sfxVolume = 49;
  before.set(target, JSON.stringify(updated));
  assert.deepEqual(values, before);
  assert.equal(page.getSnapshot().useGlobalSettings, selector === '1');
  assert.equal(fixture('th06', storage).model.getSnapshot().options.sfxVolume, 49);
});

test('TH11 volume retry does not mark an unread legacy refresh preference as migrated', () => {
  const key = 'eagler-touhou-game-options-v1-th11';
  const values = new Map([[key, JSON.stringify({options: {frameLimit60Enabled: false, sfxVolume: 31}})]]);
  let blocked = true;
  const storage = {
    getItem(k) {
      if (blocked) throw new Error('profile temporarily unavailable');
      return values.get(k) ?? null;
    },
    setItem(k, value) {values.set(k, value);},
  };
  const page = fixture('th11mp', storage).model;
  page.setOption('bgmVolume', 49);
  blocked = false;
  page.setOption('bgmVolume', 49);
  assert.deepEqual(JSON.parse(values.get(key)), {options: {frameLimit60Enabled: false, sfxVolume: 31, bgmVolume: 49}});
  const {frameLimit60Enabled, sfxVolume, bgmVolume} = fixture('th11', storage).model.getSnapshot().options;
  assert.deepEqual([frameLimit60Enabled, sfxVolume, bgmVolume], [true, 31, 49]);
});

test('a profile chosen successfully at startup stays selected for a pending volume edit', () => {
  const key = 'eagler-touhou-game-options-v1-th06', selector = 'eagler-touhou-use-global-v1-th06';
  const values = new Map([[selector, '0']]);
  const storage = {getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v)};
  const page = fixture('th06', storage).model;
  page.previewOption('bgmVolume', 49);
  values.set(selector, '1');
  page.commitPreview('bgmVolume');
  assert.equal(JSON.parse(values.get(key)).options.bgmVolume, 49);
  assert.equal(values.has('eagler-touhou-game-options-v1-global'), false);
  assert.equal(values.get(selector), '1');
});

for (const global of [true, false]) test(`a failed volume merge read preserves the existing profile (global=${global})`, () => {
  const values = new Map();
  let blocked = false;
  const storage = {
    getItem(key) {
      if (blocked) throw new Error('Synthetic storage read failure');
      return values.get(key) ?? null;
    },
    setItem(key, value) {values.set(key, value);},
  };
  const open = () => fixture('th11', storage).model;
  const page = open();
  if (!global) page.setUseGlobalSettings(false);
  page.setOption('bgmVolume', 49);
  page.setOption('pixelPerfectEnabled', true);
  const before = new Map(values);
  blocked = true;
  page.setOption('sfxVolume', 31);
  blocked = false;
  assert.deepEqual(values, before);
  assert.equal(page.getSnapshot().options.sfxVolume, 100);
  page.setOption('sfxVolume', 31);
  const {bgmVolume, sfxVolume, pixelPerfectEnabled} = open().getSnapshot().options;
  assert.deepEqual([bgmVolume, sfxVolume, pixelPerfectEnabled], [49, 31, true]);
});

for (const productId of ['th11', 'th11mp']) test(`${productId} starts high refresh disabled when opening legacy settings and remembers a later opt-in`, () => {
  for (const shared of [true, false]) {
    const saved = new Map([
      ['eagler-touhou-game-options-v1-th11', JSON.stringify({options: {frameLimit60Enabled: false, alwaysHitbox: true}})],
      ['eagler-touhou-game-options-v1-th11mp', JSON.stringify({options: {frameLimit60Enabled: false, alwaysHitbox: true}})],
      ['eagler-touhou-th11mp-share-singleplayer-settings-v1', String(shared)],
    ]);
    const storage = {getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value)};
    const context = fixture(productId).context;
    const model = api.createGameSettingsModel({storage});
    model.hydrate(context);
    assert.equal(model.getSnapshot().options.frameLimit60Enabled, true);
    assert.equal(model.getSnapshot().options.alwaysHitbox, true);
    model.setOption('frameLimit60Enabled', false);
    const reopened = api.createGameSettingsModel({storage});
    reopened.hydrate(context);
    assert.equal(reopened.getSnapshot().options.frameLimit60Enabled, false);
    reopened.setOption('frameLimit60Enabled', true);
    reopened.hydrate(context);
    assert.equal(reopened.getSnapshot().options.frameLimit60Enabled, true);
  }
});

test('room settings restore is atomic and keeps current drawer and metadata context', () => {
  const f = fixture('th06mp'), saved = f.model.getSnapshot();
  f.model.setLanguage('ja'); f.model.setMusic('none');
  f.model.setOption('alwaysHitbox', !saved.options.alwaysHitbox);
  f.model.setDisclosure('advanced', true);
  const count = f.changes.length;
  f.model.restoreRoomSettings(saved);
  assert.equal(f.changes.length, count + 1);
  assert.deepEqual(f.model.getSnapshot().options, saved.options);
  assert.equal(f.model.getSnapshot().language, saved.language);
  assert.equal(f.model.getSnapshot().music, saved.music);
  assert.equal(f.model.getSnapshot().disclosure.advanced, true);
  assert.equal(f.reset(), false, 'restoring must not create a second pending settings edit');
});

test('main ordinary setOption resets; live sensitivity and opacity do not', () => {
  const f = fixture();
  f.model.setOption('touchEnabled', !f.model.getSnapshot().options.touchEnabled); assert.equal(f.reset(), true);
  f.model.setOption('touchMovementMode', 'joystick'); assert.equal(f.reset(), true);
  f.model.setOption('touchSensitivity', 175); assert.equal(f.reset(), false);
  f.model.previewOption('touchSensitivity', 205); assert.equal(f.reset(), false);
  f.model.setOption('touchControlOpacity', 45); assert.equal(f.reset(), false);
  f.model.setOption('frameLimit60Enabled', !f.model.getSnapshot().options.frameLimit60Enabled); assert.equal(f.reset(), true);
  f.model.setOption('externalMidiDeviceId', 'selected-output'); assert.equal(f.reset(), true, 'main4483 uses setOption for a selected output');
});

test('main library language/music change only; unchanged selection is not invalidation', () => {
  const f = fixture();
  f.model.setLanguage('ja'); assert.equal(f.reset(), true);
  f.model.setLanguage('ja'); assert.equal(f.reset(), false);
  f.model.setMusic('none'); assert.equal(f.reset(), true);
  f.model.setMusic('none'); assert.equal(f.reset(), false);
  const current = f.model.getSnapshot();
  assert.equal(api.settingsChangeResetsRuntime({previous: {...current, musicPreferenceExplicit: false}, current, reason: 'music'}), true,
    'selecting the same effective mode can make a previously implicit preference explicit');
});

test('main lobby language/music/frame limit persist without reset; ordinary options and sharing reset', () => {
  const f = fixture('th06mp');
  f.model.setLanguage('ja'); assert.equal(f.reset(), false);
  f.model.setMusic('none'); assert.equal(f.reset(), false);
  f.model.setOption('frameLimit60Enabled', !f.model.getSnapshot().options.frameLimit60Enabled); assert.equal(f.reset(), false);
  f.model.setOption('alwaysHitbox', !f.model.getSnapshot().options.alwaysHitbox); assert.equal(f.reset(), true);
  f.model.setOption('externalMidiDeviceId', 'selected-output'); assert.equal(f.reset(), true);
  const revision = f.model.getSnapshot().revision;
  f.model.setShareSingleplayerSettings(false); assert.equal(f.model.getSnapshot().revision, revision);
  assert.equal(f.model.getSnapshot().shareSingleplayerSettings, true);
});

test('main actual product change resets; initial/same-product hydrate and context/presentation do not', () => {
  const f = fixture(); assert.equal(f.reset(), false);
  f.model.hydrate(f.context); assert.equal(f.reset(), false);
  f.model.setDisclosure('advanced', true); assert.equal(f.reset(), false);
  f.model.refreshContext({...f.context, mobile: true}); assert.equal(f.reset(), false);
  f.model.hydrate({...f.context, productId: 'th07'}); assert.equal(f.reset(), true);
});

test('main552–554: room-rule changes preserve session language/music when storage rejects writes', () => {
  const original = fixture('th06mp'), changes = [];
  const model = api.createGameSettingsModel({storage: {getItem() {return null;},
    setItem() {throw new Error('blocked storage');}, removeItem() {throw new Error('blocked storage');}},
    onChange: change => changes.push(change)});
  model.hydrate(original.context); model.setLanguage('ja'); model.setMusic('none');
  const before = model.getSnapshot();
  model.setMovementRestriction(true);
  const after = model.getSnapshot();
  assert.equal(after.language, 'ja'); assert.equal(after.music, 'none');
  assert.deepEqual(after.options, before.options);
  assert.equal(after.context.forbidUnlimitedMovement, true);
  assert.equal(changes.at(-1).reason, 'context');
  assert.equal(api.settingsChangeResetsRuntime(changes.at(-1)), false);
  const revision = after.revision; model.setMovementRestriction(true);
  assert.equal(model.getSnapshot().revision, revision, 'unchanged restriction does not publish');
});

test('main4881: the current room restriction rejects unlimited synchronously before persistence', () => {
  const f = fixture('th06mp');
  f.model.setMovementRestriction(true);
  const before = f.model.getSnapshot();
  assert.throws(() => f.model.setOption('touchMovementMode', 'touch-unlimited'), /room\.movementRequired/);
  assert.equal(f.model.getSnapshot(), before, 'refusal changes neither options nor snapshot');
  f.model.setMovementRestriction(false);
  f.model.setOption('touchMovementMode', 'touch-unlimited');
  assert.equal(f.model.getSnapshot().options.touchMovementMode, 'touch-unlimited');
});

test('main9742/1519: boot preview is a temporary option write overwritten by first Host defaults', () => {
  const f = fixture(), before = f.model.getSnapshot();
  assert.equal(before.options.touchEnabled, false);
  f.model.applyBootTouchPreview(); const preview = f.model.getSnapshot();
  assert.equal(preview.options.touchEnabled, true); assert.equal(f.changes.at(-1).reason, 'preview');
  assert.equal(f.reset(), false);
  assert.deepEqual({...preview, options: before.options, revision: before.revision}, before,
    'preview changes only touchEnabled and publication revision');
  const revision = preview.revision; f.model.applyBootTouchPreview();
  assert.equal(f.model.getSnapshot().revision, revision, 'already-enabled preview needs no new publication');
  f.model.restoreHostPreferences(f.context);
  assert.equal(f.model.getSnapshot().options.touchEnabled, false);
  assert.equal(f.changes.at(-1).reason, 'host-restore'); assert.equal(f.reset(), false);
  f.model.refreshContext({...f.context, mobile: true});
  assert.equal(f.model.getSnapshot().options.touchEnabled, false, 'metadata refresh does not reapply a sticky preview override');
});

test('main9744: boot preview does not persist; first Host rereads the stored disabled preference', () => {
  const context = fixture().context, values = new Map(), writes = [], changes = [];
  const model = api.createGameSettingsModel({storage: {getItem: key => values.get(key) ?? null,
    setItem(key, value) {writes.push([key, value]); values.set(key, value);}, removeItem: key => values.delete(key)},
    onChange: change => changes.push(change)});
  model.hydrate(context); model.setOption('touchEnabled', true); model.setOption('touchEnabled', false);
  const saved = [...values], count = writes.length;
  model.applyBootTouchPreview();
  assert.equal(model.getSnapshot().options.touchEnabled, true);
  assert.equal(writes.length, count); assert.deepEqual([...values], saved);
  model.restoreHostPreferences(context);
  assert.equal(model.getSnapshot().options.touchEnabled, false);
  assert.equal(api.settingsChangeResetsRuntime(changes.at(-1)), false);
});

test('main1500–1521: Host subset fallback rereads another product without signaling Runtime invalidation', () => {
  const f = fixture(); f.model.setOption('touchEnabled', true);
  f.model.restoreHostPreferences({...f.context, productId: 'th07'});
  assert.equal(f.model.getSnapshot().context.productId, 'th07');
  assert.equal(f.model.getSnapshot().gameId, 'th07');
  assert.equal(f.changes.at(-1).reason, 'host-restore'); assert.equal(f.reset(), false);
  f.model.hydrate({...f.context, productId: 'th08'});
  assert.equal(f.reset(), true, 'a later actual user product selection retains its original invalidation policy');
});

test('main9755–9771: pointer-priority changes preserve blocked-storage session choices and disclosures', () => {
  const context = fixture().context, changes = []; let writes = 0;
  const model = api.createGameSettingsModel({storage: {getItem() {return null;},
    setItem() {writes++; throw new Error('blocked storage');}, removeItem() {writes++; throw new Error('blocked storage');}},
    onChange: change => changes.push(change)});
  model.hydrate(context); model.setLanguage('ja'); model.setMusic('none');
  model.setDisclosure('touch', false); model.setDisclosure('advanced', true);
  const before = model.getSnapshot(), count = writes;
  model.setTouchSettingsPriority(true); const after = model.getSnapshot();
  assert.equal(after.context.mobile, true);
  assert.equal(after.language, 'ja'); assert.equal(after.music, 'none');
  assert.deepEqual(after.options, before.options); assert.deepEqual(after.disclosure, before.disclosure);
  assert.equal(writes, count); assert.equal(changes.at(-1).reason, 'context');
  assert.equal(api.settingsChangeResetsRuntime(changes.at(-1)), false);
  const revision = after.revision; model.setTouchSettingsPriority(true);
  assert.equal(model.getSnapshot().revision, revision, 'unchanged priority does not publish');
  model.setTouchSettingsPriority(false);
  assert.deepEqual(model.getSnapshot().disclosure, before.disclosure);
  assert.equal(model.getSnapshot().language, 'ja'); assert.equal(writes, count);
});

test('main4697–4702: metadata/hint refresh preserves blocked-storage language/options while updating effective music', () => {
  const context = fixture().context, changes = []; let reads = 0, writes = 0;
  const model = api.createGameSettingsModel({storage: {getItem() {reads++; return null;},
    setItem() {writes++; throw new Error('blocked storage');}, removeItem() {writes++; throw new Error('blocked storage');}},
    onChange: change => changes.push(change)});
  model.hydrate(context); model.setLanguage('lang_en'); model.setMusic('ogg-stream');
  model.setOption('touchEnabled', true); model.setOption('externalMidiDeviceId', 'disconnected-output');
  model.setOption('thpracEnabled', true); model.setDisclosure('advanced', true);
  const before = model.getSnapshot(), readCount = reads, writeCount = writes;
  const updated = {...context, webMidiAvailable: false, languages: [{id: 'ja', pack: null}],
    musicAvailability: {...context.musicAvailability, audio: false}};
  model.refreshContext(updated); const after = model.getSnapshot();
  assert.equal(after.language, 'lang_en', 'catalog rendering does not overwrite a missing selected language');
  assert.deepEqual(after.options, before.options); assert.deepEqual(after.disclosure, before.disclosure);
  assert.equal(after.music, 'none'); assert.equal(after.musicPreference, 'ogg-stream');
  assert.equal(after.context, updated); assert.equal(reads, readCount); assert.equal(writes, writeCount);
  assert.equal(api.settingsChangeResetsRuntime(changes.at(-1)), false);
});

test('main4750–4751: metadata retains only the original unavailable-thprac render normalization', () => {
  const f = fixture(); f.model.setOption('thpracEnabled', true); f.model.setOption('externalMidiDeviceId', 'keep-output');
  f.model.refreshContext({...f.context, hostFeatures: {thprac: false}, webMidiAvailable: false});
  assert.equal(f.model.getSnapshot().options.thpracEnabled, false);
  assert.equal(f.model.getSnapshot().options.externalMidiDeviceId, 'keep-output'); assert.equal(f.reset(), false);
});

test('main4840–4845: explicit unlaunched locale restoration rereads defaults without Runtime invalidation', () => {
  const context = {...fixture().context, languages: [{id: 'ja', pack: null}, {id: 'lang_en', pack: null}, {id: 'lang_zh-hans', pack: null}]};
  const changes = []; let reads = 0;
  const model = api.createGameSettingsModel({storage: {getItem() {reads++; return null;},
    setItem() {throw new Error('blocked storage');}, removeItem() {throw new Error('blocked storage');}},
    onChange: change => changes.push(change)});
  model.hydrate(context); model.setLanguage('ja'); model.setOption('touchEnabled', true);
  model.setOption('externalMidiDeviceId', 'session-output'); model.setDisclosure('advanced', true);
  const readCount = reads;
  model.restoreLocalePreferences({...context, uiLocale: 'zh-CN'}); const after = model.getSnapshot();
  assert.ok(reads > readCount); assert.equal(after.language, 'lang_zh-hans');
  assert.equal(after.options.touchEnabled, false); assert.equal(after.options.externalMidiDeviceId, '');
  assert.equal(after.options.thpracEnabled, true, 'locale default is restored through canonical main preferences');
  assert.equal(after.disclosure.advanced, true); assert.equal(changes.at(-1).reason, 'locale-restore');
  assert.equal(api.settingsChangeResetsRuntime(changes.at(-1)), false);
});


test('game version persists per game across SP/MP while language/options remain shared', () => {
  const values=new Map(), changes=[];
  const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)};
  const model=api.createGameSettingsModel({storage,onChange:c=>changes.push(c)});
  const context=fixture().context;
  model.hydrate(context);model.setLanguage('ja');model.setOption('touchEnabled',true);
  model.setGameVersion('beauty');
  assert.equal(model.getSnapshot().gameVersion,'beauty');
  assert.equal(model.getSnapshot().language,'ja');
  assert.equal(model.getSnapshot().options.touchEnabled,true);
  assert.equal(api.settingsChangeResetsRuntime(changes.at(-1)),true);
  model.hydrate({...context,productId:'th06mp'});
  assert.equal(model.getSnapshot().gameVersion,'beauty');
  model.hydrate({...context,productId:'th07'});
  assert.equal(model.getSnapshot().gameVersion,'original');
  model.hydrate(context);assert.equal(model.getSnapshot().gameVersion,'beauty');
  model.setGameVersion('original');assert.equal(model.getSnapshot().language,'ja');
});

test('library version changes persist as one batch and only reload the selected work', () => {
  const saved = new Map(), changes = [], notifications = [];
  const storage = {getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value)};
  const context = {...fixture().context, beautyInstalled: true};
  const model = api.createGameSettingsModel({storage, onChange: change => changes.push(change)});
  model.hydrate(context);
  model.subscribe(() => notifications.push(model.getGameVersionsRevision()));

  assert.deepEqual(model.setGameVersions(['th07', 'th075', 'th07'], 'beauty'), ['th07']);
  assert.equal(model.getGameVersion('th07'), 'beauty');
  assert.equal(model.getGameVersion('th075'), 'original');
  assert.equal(model.getSnapshot().gameVersion, 'original');
  assert.deepEqual(notifications, [1]);
  assert.equal(changes.length, 1, 'changing an unselected version does not invalidate the current runtime');

  assert.deepEqual(model.setGameVersions(['th06', 'th07', 'th08'], 'beauty'), ['th06', 'th08']);
  assert.deepEqual(notifications, [1, 2]);
  assert.equal(changes.at(-1).reason, 'game-version');
  assert.equal(api.settingsChangeResetsRuntime(changes.at(-1)), true);
  model.hydrate({...context, productId: 'th08'});
  assert.equal(model.getSnapshot().gameVersion, 'beauty');
  assert.equal(model.getGameVersion('th06'), 'beauty');
  assert.deepEqual(model.setGameVersions(['th06', 'th07', 'th08'], 'original'), ['th06', 'th07', 'th08']);
  model.hydrate({...context, productId: 'th07mp'});
  assert.equal(model.getSnapshot().gameVersion, 'original');
});

test('single-player and multiplayer bind common options while keeping practice single-player only', () => {
  const saved = new Map(), storage = {getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value)};
  saved.set('eagler-touhou-th06mp-share-singleplayer-settings-v1', '0');
  const model = api.createGameSettingsModel({storage}), context = fixture().context;
  model.hydrate(context); model.setMusic('none'); model.setLanguage('ja'); model.setOption('thpracEnabled', true);
  model.hydrate({...context, productId: 'th06mp'});
  assert.equal(model.getSnapshot().preferenceId, 'th06');
  assert.equal(model.getSnapshot().music, 'none'); assert.equal(model.getSnapshot().language, 'ja');
  assert.equal(model.getSnapshot().shareSingleplayerSettings, true);
  assert.equal(model.getSnapshot().options.thpracEnabled, false);
  model.setOption('pixelPerfectEnabled', true); model.setMusic('midi');
  model.hydrate(context);
  assert.equal(model.getSnapshot().options.pixelPerfectEnabled, true); assert.equal(model.getSnapshot().music, 'midi');
  assert.equal(model.getSnapshot().options.thpracEnabled, true, 'multiplayer saves retain the single-player practice preference');
});

test('TH01 touch preferences are independent and shared by its solo and multiplayer modes', () => {
 const values=new Map(),storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
 const model=api.createGameSettingsModel({storage}),context=fixture('th06').context;
 model.hydrate(context);model.setOption('touchSensitivity',225);model.setOption('touchMovementMode','joystick');
 model.hydrate({...context,productId:'th01'});model.setOption('touchSensitivity',135);model.setOption('touchMovementMode','touch');
 model.hydrate({...context,productId:'th01mp'});assert.equal(model.getSnapshot().options.touchSensitivity,135);assert.equal(model.getSnapshot().options.touchMovementMode,'touch');
 model.hydrate({...context,productId:'th07'});assert.equal(model.getSnapshot().options.touchSensitivity,225);assert.equal(model.getSnapshot().options.touchMovementMode,'joystick');
 model.setOption('touchSensitivity',250);model.hydrate({...context,productId:'th01'});assert.equal(model.getSnapshot().options.touchSensitivity,135);
});

test('TH01 defaults to joystick while preserving an existing movement choice', () => {
 const values=new Map(),storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
 const model=api.createGameSettingsModel({storage}),context=fixture('th06').context;
 model.hydrate({...context,productId:'th01'});assert.equal(model.getSnapshot().options.touchMovementMode,'joystick');
 model.setOption('touchMovementMode','touch');model.hydrate({...context,productId:'th01mp'});assert.equal(model.getSnapshot().options.touchMovementMode,'touch');
 const fresh=api.createGameSettingsModel({storage:null});fresh.hydrate({...context,productId:'th01mp'});assert.equal(fresh.getSnapshot().options.touchMovementMode,'joystick');
});

test('TH128 defaults to touch on mobile and respects a saved off switch', () => {
  const key = 'eagler-touhou-game-options-v1-th128';
  const values = new Map(), storage = {getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value)};
  const {context} = fixture('th128');
  const model = api.createGameSettingsModel({storage});
  model.hydrate(context);
  assert.equal(model.getSnapshot().options.touchEnabled, false);
  const mobile = {...context, mobile: true};
  model.hydrate(mobile);
  assert.equal(model.getSnapshot().options.touchEnabled, true);
  values.set(key, JSON.stringify({options: {touchSensitivity: 200}}));
  model.restoreHostPreferences(mobile);
  assert.equal(model.getSnapshot().options.touchEnabled, true);
  model.setOption('touchEnabled', false);
  const reopened = api.createGameSettingsModel({storage});
  reopened.hydrate(mobile);
  assert.equal(reopened.getSnapshot().options.touchEnabled, false);
});

function storedSettings(initial = []) {
  const values = new Map(initial);
  const storage = {getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value)};
  return product => fixture(product, storage).model;
}

test('render scale belongs to the title even when two games edit the global profile', () => {
  const open = storedSettings();
  const read = product => open(product).getSnapshot().options.renderScale;
  const th17 = open('th17mp'), th15 = open('th15');
  const before = th17.getSnapshot();
  th17.setOption('renderScale', 1);
  assert.equal(read('th17'), 1);
  assert.equal(read('th15mp'), null);
  th15.setOption('renderScale', 2);
  assert.equal(read('th15mp'), 2);
  assert.equal(read('th17mp'), 1);
  assert.equal(read('th12'), null);
  th17.restoreRoomSettings(before);
  assert.equal(read('th17'), null);
  assert.equal(read('th15'), 2);
});

test('render scale keeps old choices and snapshots the selected title when switching profiles', () => {
  const open = storedSettings([
    ['eagler-touhou-game-options-v1-global', JSON.stringify({options: {renderScale: 1, bgmVolume: 37}})],
    ['eagler-touhou-game-options-v1-th12', JSON.stringify({options: {renderScale: 2}})],
  ]);
  const read = product => open(product).getSnapshot().options.renderScale;
  assert.equal(read('th17mp'), 1);
  open('th17mp').setOption('renderScale', 2);
  assert.equal(read('th15'), 1);
  assert.equal(read('th12'), 2);
  assert.equal(open('th12').getSnapshot().useGlobalSettings, false);
  const th17 = open('th17');
  assert.equal(th17.setUseGlobalSettings(false), true);
  assert.equal(read('th17mp'), 2);
  assert.equal(th17.getSnapshot().options.bgmVolume, 37);
  th17.setOption('renderScale', 1);
  assert.equal(th17.setUseGlobalSettings(true), true);
  assert.equal(read('th17'), 2);
  th17.setOption('renderScale', null);
  assert.equal(read('th17mp'), null);
  assert.equal(th17.setUseGlobalSettings(false), true);
  assert.equal(read('th17'), 1);
  assert.equal(read('th15mp'), 1);
  assert.equal(read('th12'), 2);
});

test('a title can return to global defaults and recover its private controls on reopening', () => {
  const values = new Map();
  const storage = {getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value)};
  const model = api.createGameSettingsModel({storage});
  const a = fixture('th09').context, b = fixture('th10').context;
  model.hydrate(a);
  assert.equal(model.getSnapshot().useGlobalSettings, true);
  model.setOption('bgmVolume', 37);
  model.setOption('touchSensitivity', 180);
  model.setOption('pixelPerfectEnabled', true);
  model.setLanguage('ja');
  model.hydrate(b);
  assert.equal(model.getSnapshot().options.bgmVolume, 37);
  assert.equal(model.getSnapshot().options.touchSensitivity, 180);
  assert.equal(model.getSnapshot().options.pixelPerfectEnabled, true);
  assert.equal(model.getSnapshot().language, 'ja');
  assert.equal(model.setUseGlobalSettings(false), true);
  model.setOption('bgmVolume', 73);
  model.setOption('touchSensitivity', 205);
  model.setLanguage('lang_en');
  model.hydrate({...b, productId:'th10mp'});
  assert.equal(model.getSnapshot().useGlobalSettings, false);
  assert.equal(model.getSnapshot().options.bgmVolume, 73);
  model.hydrate(a);
  assert.equal(model.getSnapshot().options.touchSensitivity, 180);
  model.setOption('touchSensitivity', 115);
  model.hydrate(b);
  model.setUseGlobalSettings(true);
  assert.equal(model.getSnapshot().language, 'ja');
  assert.equal(model.getSnapshot().options.touchSensitivity, 115);
  model.setOption('sfxVolume', 12);
  const restored = api.createGameSettingsModel({storage});
  restored.hydrate(b);
  assert.equal(restored.getSnapshot().useGlobalSettings, true);
  restored.setUseGlobalSettings(false);
  assert.equal(restored.getSnapshot().options.bgmVolume, 73);
  assert.equal(restored.getSnapshot().options.touchSensitivity, 205);
  assert.equal(restored.getSnapshot().options.sfxVolume, 100);
  assert.equal(restored.getSnapshot().language, 'lang_en');
  restored.hydrate(a);
  assert.equal(restored.getSnapshot().options.sfxVolume, 12);
});

test('old single-title settings survive profile changes and a failed initial copy never redirects writes', () => {
  const values = new Map([['eagler-touhou-game-options-v1-th09',JSON.stringify({options:{bgmVolume:42}})]]);
  let deny = false;
  const storage = {getItem: key => values.get(key) ?? null, setItem(key, value) {
    if (deny) throw new Error('quota');
    values.set(key, value);
  }};
  const model=api.createGameSettingsModel({storage});
  model.hydrate(fixture('th09mp').context);
  assert.equal(model.getSnapshot().useGlobalSettings,false);
  assert.equal(model.getSnapshot().options.bgmVolume,42);
  model.setUseGlobalSettings(true);
  assert.equal(model.getSnapshot().options.bgmVolume,100);
  model.setUseGlobalSettings(false);
  assert.equal(model.getSnapshot().options.bgmVolume,42);
  model.hydrate(fixture('th10').context);
  deny=true;
  assert.equal(model.setUseGlobalSettings(false),false);
  assert.equal(model.getSnapshot().useGlobalSettings,true);
});

test('a title can retry an interrupted copy without treating partial options as legacy', () => {
  const globalKey = 'eagler-touhou-game-options-v1-global';
  const values = new Map([[globalKey, JSON.stringify({options:{bgmVolume:37}})]]);
  let deny = true;
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem(key, value) {
      if (deny && key === 'eagler-touhou-use-global-v1-th10' && value === '0') throw new Error('quota');
      values.set(key, value);
    },
  };
  const model = api.createGameSettingsModel({storage});
  model.hydrate(fixture('th10').context);
  assert.equal(model.setUseGlobalSettings(false), false);
  assert.equal(JSON.parse(values.get('eagler-touhou-game-options-v1-th10')).options.bgmVolume, 37);
  deny = false;
  values.set(globalKey, JSON.stringify({options:{bgmVolume:51}}));
  const reopened = api.createGameSettingsModel({storage});
  reopened.hydrate(fixture('th10').context);
  assert.equal(reopened.getSnapshot().useGlobalSettings, true);
  assert.equal(reopened.setUseGlobalSettings(false), true);
  assert.equal(reopened.getSnapshot().options.bgmVolume, 51);
});
