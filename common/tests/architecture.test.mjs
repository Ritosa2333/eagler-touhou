import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, globSync, readFileSync} from 'node:fs';
import {PRODUCT_GAMES} from '../contracts/product-catalog.mjs';
import {transportHeader} from '../tools/transport-profiles.mjs';

const common = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, common), 'utf8');

test('shared implementation has no product dispatch or reverse port imports', () => {
  const files = globSync(['src/**/*.{cpp,hpp,inc}', 'include/eagler/**/*.{hpp,h}'], {cwd:common});
  assert.ok(files.length > 0);
  for (const path of [...files, 'CMakeLists.txt']) {
    const code = read(path.replaceAll('\\','/')).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,'');
    assert.doesNotMatch(code, /(?:^|[^a-z0-9])th\d{2,3}(?:mp)?(?!\d)|(?:\.\.\/)+ports\//i, path);
  }
  for (const path of globSync('browser/*.mjs',{cwd:common})) {
    if (path.endsWith('.test.mjs')) continue;
    const code = read(path.replaceAll('\\','/')).replace(/\/\/[^\n]*/g,'');
    assert.doesNotMatch(code, /['"\x60]th\d{2,3}(?:mp)?\b|\bgame\s*[!=]==?\s*['"]0\d['"]/,path);
  }
  const bridge = read('src/netplay/BrowserPeerTransport.cpp');
  assert.doesNotMatch(bridge, /\b(?:EM_JS|document|WebSocket)\b/);
  assert.doesNotMatch(read('include/eagler/netplay/NativeRoomTransport.hpp'), /nlohmann|rtc\/|MatchReplay/);
  assert.doesNotMatch(read('src/netplay/NativeRoomTransport.cpp'), /replay-upload|replay-saved|ranked|rating/i);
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
