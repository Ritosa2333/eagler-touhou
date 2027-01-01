import {test} from 'node:test';
import assert from 'node:assert/strict';
import {globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {nativeLaunchProfiles} from '../../../common/contracts/native-launch.mjs';
import {PRODUCT_GAMES} from '../../../common/contracts/product-catalog.mjs';

const root = new URL('../../../', import.meta.url);
const read = path => readFileSync(new URL(path,root),'utf8');

test('native games use the common room dependencies and allow disabling WebRTC', () => {
  const files = globSync('ports/*/CMakeLists.txt',{cwd:root});
  assert.ok(files.length);
  for (const path of files) {
    const code = read(path.replaceAll('\\','/'));
    assert.doesNotMatch(code,/set\(EAGLER_COMMON_NATIVE_WEBRTC\s+ON|add_subdirectory\([^)]*LIBDATACHANNEL_SOURCE[^)]*libdatachannel/i,path);
  }
});

test('native launch profiles have one owner per mode and match the selected release', () => {
  for (const game of Object.keys(PRODUCT_GAMES)) {
    const {nativeLaunch, desktopLaunch} = nativeLaunchProfiles(game, true);
    const offline = nativeLaunchProfiles(game, false);
    for (const [key, profile] of Object.entries({nativeLaunch, desktopLaunch})) {
      assert.equal(offline[key]?.multiplayer, undefined, game + ' without the room product');
      assert.deepEqual(offline[key]?.single, profile?.single, game + ' keeps single-player identity');
    }
    for (const mode of ['single', 'multiplayer']) {
      assert.ok(!(nativeLaunch?.[mode] && desktopLaunch?.[mode]), game + ' ' + mode);
    }
  }
  for (const {id, multiplayer, settings} of JSON.parse(read('native/assets/game_catalog.json'))) {
    const profiles = nativeLaunchProfiles(id, multiplayer);
    for (const key of ['nativeLaunch', 'desktopLaunch'])
      assert.deepEqual(settings[key], profiles[key], id + ' ' + key);
  }
});

function launchCheckout(t) {
  const directory = mkdtempSync(join(tmpdir(), 'native-launch-'));
  t.after(() => rmSync(directory, {recursive:true, force:true}));
  function write(path, value) {
    const file = join(directory, path);
    mkdirSync(dirname(file), {recursive:true});
    writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
  }
  const tool = 'native/tools/generate-catalog.mjs';
  const catalog = 'native/assets/game_catalog.json';
  const android = 'common/android/assets/android-runtimes.json';
  for (const path of [tool, 'common/contracts/product-catalog.mjs', 'common/contracts/native-launch.mjs'])
    write(path, read(path));
  const run = flag => execFileSync(process.execPath, [tool, flag], {cwd:directory, windowsHide:true, stdio:'pipe'});
  const result = path => JSON.parse(readFileSync(join(directory, path), 'utf8'));
  return {write, run, result, catalog, android};
}

test('desktop launch refresh needs only native contracts and the selected release', t => {
  const {write, run, result, catalog, android} = launchCheckout(t);
  const games = JSON.parse(read(catalog));
  const selected = games.find(game => game.id === 'th11');
  assert.equal(selected.multiplayer, true);
  const source = structuredClone(games);
  const row = source.find(game => game.id === selected.id);
  delete row.settings.nativeLaunch;
  row.settings.desktopLaunch = {single:{target:'obsolete'}};
  const manifest = JSON.parse(read(android));
  const partial = structuredClone(manifest);
  delete partial.runtimes.th11;
  delete partial.runtimes.th11mp;
  for (const registration of [undefined, partial, manifest]) {
    if (registration) write(android, registration);
    write(catalog, source);
    run('--refresh-launch');
    assert.deepEqual(result(catalog), games);
    if (registration) assert.deepEqual(result(android), registration);
  }
  row.multiplayer = false;
  write(catalog, [row]);
  run('--refresh-launch');
  const [offline] = result(catalog);
  assert.deepEqual(offline.settings.nativeLaunch, {single:selected.settings.nativeLaunch.single});
  assert.equal(offline.settings.desktopLaunch, undefined);
});

test('Android projects launch capabilities onto its registered libraries only', t => {
  const {write, run, result, android} = launchCheckout(t);
  for (const partial of [false, true]) {
    const manifest = JSON.parse(read(android));
    if (partial) delete manifest.runtimes.th11mp;
    const input = structuredClone(manifest);
    for (const runtime of Object.values(input.runtimes)) delete runtime.launch;
    write(android, input);
    run('--refresh-android');
    assert.deepEqual(result(android), manifest);
  }
  const invalid = JSON.parse(read(android));
  invalid.runtimes.th11.target = 'th11-mp';
  write(android, invalid);
  assert.throws(() => run('--refresh-android'), /Invalid Android program/);
  assert.deepEqual(result(android), invalid);
});

test('both PC-98 disk modes use the same launch capabilities on Android and desktop', () => {
  const single = {product:'th04', target:'th04', flags:['vsync','pc98Disks'], supportsReplay:false};
  const multiplayer = {product:'th04mp', target:'th04-mp', flags:['vsync','pc98Disks'], supportsReplay:false};
  assert.deepEqual(nativeLaunchProfiles('th04', true), {nativeLaunch:{single, multiplayer}});
  assert.deepEqual(nativeLaunchProfiles('th04', false), {nativeLaunch:{single}});
});

test('desktop-only programs keep the selected product and never create an APK entry', () => {
  assert.deepEqual(nativeLaunchProfiles('th128', true), {desktopLaunch:{
    single:{product:'th128', target:'th128', flags:['vsync','desktopTouch'], supportsReplay:false},
  }});
  assert.deepEqual(nativeLaunchProfiles('th14', true), {desktopLaunch:{
    single:{product:'th14', target:'th14', flags:['resourceComponents'], replayTiming:'paced'},
    multiplayer:{product:'th14mp', target:'th14-mp', flags:['resourceComponents'], replayTiming:'paced'},
  }});
  const {nativeLaunch} = nativeLaunchProfiles('th09', true);
  assert.equal(nativeLaunch.single.product, 'th09mp');
  assert.deepEqual(nativeLaunch.single, nativeLaunch.multiplayer);
});

test('native imports follow declared retail names and separate archive identities', () => {
  const catalog = JSON.parse(read('native/assets/game_catalog.json'));
  for (const {id, data} of catalog) {
    const policy = PRODUCT_GAMES[id].package;
    const aliases = (policy.rawDataImport?.fileNames ?? []).filter(
      name => name.toLowerCase() !== data.name.toLowerCase());
    const {aliases: imported = [], prepared, ...identity} = data;
    assert.deepEqual(prepared, policy.nativePreparedArchive, id + ' prepared archive');
    assert.deepEqual(imported, aliases, id);
    const archive = policy.nativeArchive;
    if (!archive) continue;
    assert.deepEqual(identity, {
      name: archive.path.split('/').at(-1),
      bytes: archive.bytes,
      sha256: archive.sha256,
    }, id);
  }
});

test('native catalog exports exactly the declared Web function keys', () => {
  const catalog = JSON.parse(read('native/assets/touch_layout_catalog.json'));
  const expected = {};
  for (const [id, game] of Object.entries(PRODUCT_GAMES)) {
    const action = game.touchFunction;
    if (action) expected[id] = {keyCode:action.key.keyCode, label:action.label, hold:action.mode === 'hold'};
  }
  assert.deepEqual(catalog.functionKeys, expected);
});
