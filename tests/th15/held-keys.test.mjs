import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import test from 'node:test';
import {runInputCase} from '../input/portable-cpp.mjs';

// Compile both adapters' resets with a keyboard that stays down until a
// release or SDL_ResetKeyboard. A stage load has no intervening game tick.
function definition(text, name) {
  const start = text.search(new RegExp('void\\s+' + name + '\\s*\\([^;{}]*\\)\\s*\\{'));
  if (start !== -1) {
    let depth = 1;
    for (let i = text.indexOf('{', start) + 1; i < text.length; ++i) {
      if (text[i] === '{') ++depth;
      if (text[i] === '}' && !--depth) return text.slice(start, i + 1);
    }
  }
  throw Error('Cannot compile the TH15 input adapter ' + name);
}

for (const port of ['th15', 'th15-mp']) {
  test(port + ' samples a released physical battle key once within 150 ms', async t => {
    const cpp = resolve(import.meta.dirname, '../../ports', port, 'web/cpp');
    const runtime = readFileSync(join(cpp, 'sdl/BrowserRuntime.cpp'), 'utf8');
    const out = mkdtempSync(join(tmpdir(), 'th15-taps-'));
    t.after(() => rmSync(out, {recursive: true, force: true}));
    const source = join(out, 'taps.cpp');
    writeFileSync(source, `
#include "game/GameInput.cpp"
#include "game/GameKeyboard.cpp"
#include <eagler/input/BrowserKeyTaps.hpp>
#include <cassert>
#include <cstring>
double now;
double emscripten_get_now() { return now; }
namespace th15::sdl {
bool playing = true;
bool battle_keyboard_active() { return playing; }
eagler::input::BrowserKeyTaps battle_taps;
struct Key { const char* code; const char* sdl; u32 scan, vk; bool hosted; };
#include "KeyboardMap.inc"
}
${definition(runtime, 'th15_browser_key')}
${definition(runtime, 'th15_key')}
${definition(runtime, 'th15_clear_key_taps')}
int main() {
  using namespace th15::sdl;
  auto key = [](const char* code, bool down, bool synthetic = false) {
    for (const auto& k : keyboard_map) if (!std::strcmp(k.code, code))
      return synthetic ? th15_browser_key(k.scan, down, 1) : th15_key(k.scan, down);
    assert(false);
  };
  auto tap = [&](const char* code) { key(code, true); key(code, false); };
  th15::GameInput input;
  auto sample = [&] {
    bool keys[256]{};
    for (const auto& k : keyboard_map) if (k.hosted && k.vk < 256) keys[k.vk] = true;
    input.update(th15::keyboard_keys(keys) | battle_taps.Pending(now));
    battle_taps.Clear();
  };
  key("ArrowRight", true);
  now = 500; // Time held does not use up the release window.
  key("ArrowRight", false);
  tap("ShiftRight"); tap("KeyZ"); tap("KeyX");
  assert(battle_taps.Pending(now) == 0x8b);
  now += 149;
  assert(battle_taps.Pending(now) == 0x8b); // waiting, no capture
  now += 1;
  sample();
  assert(input.pressed == 0x8b);
  sample();
  assert(!input.held && input.released == 0x8b);

  tap("KeyX");
  now += 0.5;
  tap("Numpad7");
  now += 149.75;
  sample();
  assert(input.held == 0x50); // X alone has expired
  key("KeyZ", true);
  sample();
  assert(input.pressed == 1);
  key("KeyZ", true); // auto-repeat of an already sampled hold
  key("KeyZ", false);
  sample();
  assert(!input.held && input.released == 1);

  playing = false;
  key("KeyX", true);
  playing = true;
  key("KeyX", false);
  key("ArrowLeft", true);
  playing = false;
  key("ArrowLeft", false);
  playing = true;
  for (auto code : {"Escape", "Enter", "KeyQ", "KeyR", "KeyC", "ControlLeft"}) tap(code);
  key("KeyZ", true, true); key("KeyZ", false, true);
  key("KeyX", true); key("KeyX", false, true); // forced release
  sample();
  assert(!input.held);
  tap("ArrowDown");
  key("KeyX", true);
  th15_clear_key_taps();
  key("KeyX", false);
  sample();
  assert(!input.held);
}
`);
    await runInputCase(port, source, ['-I' + cpp]);
  });

  test(port + ' keeps keyboard holds and edges through pointer resets and loading', async t => {
    const cpp = resolve(import.meta.dirname, '../../ports', port, 'web/cpp');
    const runtime = readFileSync(join(cpp, 'sdl/BrowserRuntime.cpp'), 'utf8');
    const common = process.env.EAGLER_COMMON_ROOT || resolve(import.meta.dirname, '../../common');
    const windowInput = readFileSync(resolve(common, 'include/eagler/input/SdlWindowInput.hpp'), 'utf8');
    const out = mkdtempSync(join(tmpdir(), 'th15-input-'));
    t.after(() => rmSync(out, {recursive: true, force: true}));
    const source = join(out, 'input.cpp');
    writeFileSync(source, `
#include "game/GameInput.cpp"
#include "game/GameKeyboard.cpp"
#include <cassert>
th15::GameInput controls;
bool keys[256]{}, android_back = false, mp_started = false;
void SDL_ResetKeyboard() { keys['Z'] = false; }
int focus = 1;
int SDL_GetKeyboardFocus() { return focus; }
namespace eagler::input {
struct Queue { void Clear() {} }; Queue Keyboard() { return {}; }
bool GameWindowCanSampleInput() { return focus == 1; }
${definition(windowInput, 'ResetGameKeyboard')}
}
namespace eagler::touch { void Cancel() {} }
namespace ThpracUi { void reset_input() {} void cancel_pointer() {} }
struct Reset { void reset() {} } gestures, practice_pointers;
struct Key { bool hosted; } keyboard_map[1];
struct Player { struct { int touch; } motion; };
struct Scene { struct { Player* player; } battle; };
struct App {
  struct { Reset input; } practice;
  int keyboard_state, touch;
  Scene* scene() { return nullptr; }
} *app = nullptr;
${definition(runtime, 'th15_browser_keyboard_reset')}
${definition(runtime, 'clear_inputs')}

int main() {
  auto tick = [] { controls.update(th15::keyboard_keys(keys)); };
  keys['Z'] = true;
  tick();
  assert(controls.pressed == 1);
  clear_inputs(true);
  clear_inputs(true);
  tick();
  assert(controls.held == 1 && !controls.pressed && !controls.released && controls.duration[0] == 2);
  clear_inputs(true);
  keys['Z'] = false;
  clear_inputs(true);
  tick();
  assert(!controls.held && controls.released == 1);
  keys['Z'] = true;
  tick();
  clear_inputs(false);
  tick();
  assert(!controls.held && !controls.pressed);

  // One SDL pump may deliver our focus loss after another window got Z.
  focus = 2;
  keys['Z'] = true;
  clear_inputs(false);
  assert(keys['Z']);
  focus = 0;
  clear_inputs(false);
  assert(!keys['Z']);
}
`);
    await runInputCase(port, source, ['-I' + cpp, '-DEAGLER_NATIVE_TOUCH',
      '-DTH15_MULTIPLAYER=' + Number(port.endsWith('-mp'))]);
  });
}
