import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {test} from 'node:test';
import {root, targets} from '../../tools/ports/inputs.mjs';

function inspect(variant, options) {
  const [target] = targets({game: 'th12', variant});
  const env = {...process.env};
  delete env.TH_ENABLE_THPRAC;
  delete env.TH12_THPRAC;
  return JSON.parse(execFileSync(process.execPath, [...target.recipe.build, '--print-inputs'], {
    cwd: resolve(root, target.directory), env: {...env, ...options}, encoding: 'utf8', windowsHide: true,
  }));
}

const enabled = {TH_ENABLE_THPRAC: '1', TH12_THPRAC: '1'};
for (const [name, options, expected] of [
  ['default', {}, true],
  ['explicitly enabled', enabled, true],
  ['disabled globally', {...enabled, TH_ENABLE_THPRAC: '0'}, false],
  ['disabled for this game', {...enabled, TH12_THPRAC: '0'}, false],
]) {
  test('th12 ordinary Web build reports practice ' + name, () => {
    const {compilerFlags, translationUnits, inputs} = inspect('normal', options);
    assert.equal(compilerFlags.includes('-DTH12_ENABLE_THPRAC=1'), expected);
    assert.equal(compilerFlags.includes('-DIMGUI_DISABLE_WIN32_FUNCTIONS'), expected);
    assert.equal(translationUnits.includes('src/wasm/PracticeUi.cpp'), expected);
    assert.equal(Object.hasOwn(inputs, 'src/wasm/PracticeUi.cpp'), expected);
    assert.equal(translationUnits.some(file => file.includes('/imgui/')), expected);
    assert.ok(translationUnits.includes('portable/sdl/PracticeOverlay.cpp'));
    assert.equal(Object.keys(inputs).some(name => name.endsWith('/imgui/imgui_user.inl')), expected);
  });
}

test('th12 multiplayer keeps the room HUD without enabling practice', () => {
  const {compilerFlags, translationUnits, inputs} = inspect('multiplayer', enabled);
  assert.ok(!compilerFlags.includes('-DTH12_ENABLE_THPRAC=1'));
  assert.ok(!translationUnits.includes('src/wasm/PracticeUi.cpp'));
  assert.ok(translationUnits.some(file => file.endsWith('/WebRoomHud.cpp')));
  for (const files of [translationUnits, Object.keys(inputs)]) {
    assert.ok(files.some(file => file.endsWith('/core/netplay/InputReplay.cpp')));
    assert.ok(!files.some(file => file.endsWith('/core/netplay/NetplayInput.cpp')));
    assert.ok(!files.some(file => file.endsWith('/transport/websocket/WebSocketTransport.cpp')));
  }
  assert.ok(translationUnits.some(file => file.endsWith('/imgui.cpp')));
  assert.ok(Object.keys(inputs).some(name => name.endsWith('/imgui/imgui_user.inl')));
});
