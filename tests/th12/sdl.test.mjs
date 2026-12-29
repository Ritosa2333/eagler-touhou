import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';
import test, {after} from 'node:test';
import {verifySdlMixer} from './sdl-audio.mjs';
import {checkouts} from './checkouts.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const outputs = ['touhou12.mjs', 'touhou12.wasm'];
const shared = '../../common/include/eagler/Shared.hpp';
const archive = '../../common/src/io/Tha1Archive.cpp';
const netplay = '../../common/core/netplay/NetplayCore.cpp';
const chat = '../../common/browser/multiplayer-quick-chat-model.mts';

const common = process.env.EAGLER_COMMON_ROOT;
delete process.env.EAGLER_COMMON_ROOT;
after(() => {
  if (common !== undefined) process.env.EAGLER_COMMON_ROOT = common;
});

for (const {directory, entry} of checkouts) {
  const port = basename(directory);
  const {sdlBuildInputs, verifySdlBuild, practiceEnabled = false} =
    await import(new URL('scripts/sdl-build-inputs.mjs', entry));

  test(`${port} SDL mixer recovers paused music without muting effects`, t => verifySdlMixer(t, port));

  function fixture(t) {
    const checkout = mkdtempSync(join(tmpdir(), 'th12-sdl-'));
    t.after(() => rmSync(checkout, {recursive: true, force: true}));
    const root = join(checkout, 'ports', port);
    function put(path, bytes = 'source') {
      const file = resolve(root, path);
      mkdirSync(dirname(file), {recursive: true});
      writeFileSync(file, bytes);
    }
    for (const path of ['portable/sdl/Application.cpp', 'src/game/Main.cpp', 'src/wasm/PracticeUi.cpp', 'CMakeLists.txt',
      'third_party/stb_vorbis/stb_vorbis.h', 'portable/sdl/scripts/gen-cp932.py',
      'scripts/build-sdl.mjs', 'scripts/sdl-build-inputs.mjs', 'scripts/toolchain.mjs',
      '../../common/browser/peer.mjs', '../../common/contracts/shared.mjs', shared,
      archive, '../../common/src/Shared.cpp', '../../common/third_party/imgui/imgui.cpp']) put(path);
    if (port === 'th12-mp') {
      for (const path of [netplay, chat, '../../common/platform/web/netplay/BrowserPeerTransport.cpp',
        '../../common/platform/JournalMemory.hpp', '../../common/CMakeLists.txt',
        '../../common/tools/generate-native-quick-chat.mjs', '../../common/browser/room-hud-bridge.mjs',
        '../../common/contracts/multiplayer-quick-chat.mjs', '../../common/contracts/competition.mjs']) put(path);
    }
    const artifacts = {};
    for (const name of outputs) {
      const bytes = Buffer.from('compiled ' + name);
      put('site/runtime/sdl/' + name, bytes);
      artifacts[name] = {bytes: bytes.length, sha256: digest(bytes)};
    }
    const sources = sdlBuildInputs(root);
    const build = {schema: 'th12-sdl-build/1', platform: 'web', features: {thprac: practiceEnabled, languages: true},
      sources, sourceSha256: digest(JSON.stringify(sources)), artifacts};
    const verify = () => verifySdlBuild(root, build);
    verify();
    return {root, put, verify, build};
  }

  if (port === 'th12') {
    test('th12 packaging rejects missing or inconsistent practice settings', t => {
      const {verify, build} = fixture(t);
      const saved = build.features;
      build.features = {};
      assert.throws(verify, /构建记录无效/);
      build.features = {...saved, thprac: !saved.thprac};
      assert.throws(verify, /编译输入已改变/);
      build.features = saved;
      verify();
    });
  }

  for (const path of port === 'th12-mp' ? [shared, archive, netplay, chat] : [shared, archive]) {
    test(`${port} SDL packaging rejects changes to ${path}`, t => {
      const {put, verify} = fixture(t);
      put(path, 'edited');
      assert.throws(verify, /编译输入已改变/);
      put(path);
      verify();
    });
  }

  test(`${port} SDL packaging detects newly added translation units`, t => {
    const {root, put, verify} = fixture(t);
    const added = 'portable/sdl/NewScene.cpp';
    put(added);
    assert.throws(verify, /编译输入已改变/);
    rmSync(join(root, added));
    verify();
  });

  for (const name of outputs) {
    test(`${port} SDL packaging rejects a same-size replacement of ${name}`, t => {
      const {put, verify} = fixture(t);
      const path = 'site/runtime/sdl/' + name;
      put(path, 'replaced ' + name);
      assert.throws(verify, /编译产物身份不符/);
      put(path, 'compiled ' + name);
      verify();
    });
  }
}
