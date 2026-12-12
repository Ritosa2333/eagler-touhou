import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, globSync, readFileSync} from 'node:fs';
import {initialStockSettings, validInitialStock} from '../contracts/initial-stock.mjs';
import {PRODUCT_GAMES} from '../contracts/product-catalog.mjs';
import {transportHeader} from '../tools/transport-profiles.mjs';

const common = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, common), 'utf8');

test('shared implementation has no product dispatch or reverse port imports', () => {
  const files = globSync(['{src,core,platform,transport}/**/*.{cpp,hpp,inc}', 'include/eagler/**/*.{hpp,h}'], {cwd:common});
  assert.ok(files.length > 0);
  for (const path of [...files, 'CMakeLists.txt']) {
    const code = read(path.replaceAll('\\','/')).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,'');
    assert.doesNotMatch(code, /(?:^|[^a-z0-9])th\d{2,3}(?:mp)?(?!\d)|(?:\.\.\/)+ports\//i, path);
  }
  for (const path of globSync(['browser/*.mjs', 'platform/web/netplay/*.mjs'],{cwd:common})) {
    if (path.endsWith('.test.mjs')) continue;
    const code = read(path.replaceAll('\\','/')).replace(/\/\/[^\n]*/g,'');
    assert.doesNotMatch(code, /['"\x60]th\d{2,3}(?:mp)?\b|\bgame\s*[!=]==?\s*['"]0\d['"]/,path);
  }
  const bridge = read('platform/web/netplay/BrowserPeerTransport.cpp');
  assert.doesNotMatch(bridge, /\b(?:EM_JS|document|WebSocket)\b/);
  assert.doesNotMatch(read('include/eagler/netplay/NativeRoomTransport.hpp'), /nlohmann|rtc\/|MatchReplay/);
  assert.doesNotMatch(read('platform/native/netplay/NativeRoomTransport.cpp'), /replay-upload|replay-saved|ranked|rating/i);
});

test('PC-98 guest code delegates disk layout and MAIN offsets to the owning port', () => {
  const files = globSync('families/pc98/*.{inc,py}', {cwd:common});
  assert.ok(files.length);
  for (const path of files) {
    const code = read(path.replaceAll('\\','/')).replace(/;[^\n]*/g,'');
    assert.doesNotMatch(code, /%if[^\n]*\bGAME\b|(?:^|_)TH\d{2}\b|ports\//im, path);
  }
});

test('room signaling and the connection worker can be built independently of WebRTC', () => {
  for (const source of ['NativeRoomSession.hpp','NativeRoomTransport.cpp','NativeStagePeerTransport.cpp']) {
    assert.doesNotMatch(read('platform/native/netplay/'+source),
      /rtc::|NativeAdaptiveRoute|DesktopSwarmTurn|NativePeerTransport|#include <rtc\//,source);
  }
  for (const path of globSync('ports/*/CMakeLists.txt',{cwd:new URL('../',common)})) {
    const code = read('../'+path.replaceAll('\\','/'));
    assert.doesNotMatch(code,/set\(EAGLER_COMMON_NATIVE_WEBRTC\s+ON|add_subdirectory\([^)]*LIBDATACHANNEL_SOURCE[^)]*libdatachannel/i,path);
  }
  assert.doesNotMatch(read('cmake/NativeRoomDependencies.cmake'),/set\(EAGLER_COMMON_NATIVE_WEBRTC\s+ON/);
});

test('a new transport can use independent tags, recording prefix and room capabilities', () => {
  const multiplayer = {peerTransportGlobal:'__novaPeerTransport'};
  const mock = {multiplayer, replay:{prefix:'nova'}};
  assert.match(transportHeader('nova',mock), /Tag, "nova", "nova",\s*\{false, false\}/);
  Object.assign(multiplayer, {nativeTag:'nova2', spectatorReplayPrefix:'archive', nativeUdp:true});
  assert.match(transportHeader('nova',mock), /Tag, "nova2", "archive",\s*\{true, false\}/);
  multiplayer.manualRouteConfirmation = true;
  assert.match(transportHeader('nova',mock), /\{true, true\}/);
  multiplayer.nativeUdp = 'false';
  assert.throws(() => transportHeader('nova',mock), /Invalid transport flag/);
});

test('stage identities are distinct and touch actions are representable on both hosts', () => {
  const markers = new Set();
  for (const [id, game] of Object.entries(PRODUCT_GAMES)) {
    const stage = game.multiplayer?.spectatorStage;
    if (stage) {
      assert.match(stage.marker, /^[A-Z0-9]$/);
      assert.ok(!markers.has(stage.marker),id);
      markers.add(stage.marker);
      if (stage.roots) assert.ok(stage.schema && stage.retainRun && stage.roots.length, id);
    }
    const action = game.touchFunction;
    if (!action) continue;
    assert.ok(['tap','hold'].includes(action.mode) && action.label, id);
    assert.ok(Number.isInteger(action.key.keyCode) && action.key.keyCode > 0 && action.key.keyCode < 256, id);
  }
});

test('native catalog exports exactly the declared Web function keys', {
  skip: !existsSync(new URL('../native/assets/touch_layout_catalog.json',common)),
}, () => {
  const catalog = JSON.parse(read('../native/assets/touch_layout_catalog.json'));
  const expected = {};
  for (const [id, game] of Object.entries(PRODUCT_GAMES)) {
    const action = game.touchFunction;
    if (action) expected[id] = {keyCode:action.key.keyCode, label:action.label, hold:action.mode === 'hold'};
  }
  assert.deepEqual(catalog.functionKeys, expected);
});

test('initial stock policy handles arbitrary ranges, partial settings and legacy rooms', () => {
  const stock = {spares:1, bombs:3, maxSpares:7, maxBombs:4};
  const previous = {initialSpares:6, initialBombs:2};
  assert.deepEqual(initialStockSettings(stock), {initialSpares:1, initialBombs:3});
  assert.deepEqual(initialStockSettings(stock, {initialBombs:0}, previous), {initialSpares:6, initialBombs:0});
  assert.ok(validInitialStock(stock, {initialSpares:7, initialBombs:4}));
  assert.ok(!validInitialStock(stock, {initialBombs:5}));
  assert.ok(!validInitialStock(undefined, {initialBombs:0}));
  assert.deepEqual(initialStockSettings(undefined, previous), {});
});

test('the portable core builds independently of host and transport bindings', () => {
  const sources = globSync('core/netplay/*.cpp', {cwd:common});
  assert.ok(sources.some(path => path.endsWith('NetplaySession.cpp')));
  for (const path of sources) {
    assert.doesNotMatch(read(path.replaceAll('\\','/')), /#include\s*[<"](?:emscripten|SDL3|rtc|enet|windows\.h|android|jni\.h|eagler\/netplay\/(?:Browser|Native|WebSocket))/i, path);
  }
  assert.equal(existsSync(new URL('src/netplay/BrowserPeerTransport.cpp', common)),false);
  assert.doesNotMatch(read('CMakeLists.txt').match(/eagler_netplay_library\(netplay_core[^)]*\)/)[0], /[Tt]ransport|platform/);
});
