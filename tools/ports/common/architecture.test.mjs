import {test} from 'node:test';
import assert from 'node:assert/strict';
import {globSync, readFileSync} from 'node:fs';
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
