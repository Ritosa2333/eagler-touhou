import {test} from 'node:test';
import assert from 'node:assert/strict';
import {globSync, readFileSync} from 'node:fs';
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
