import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import test from 'node:test';
import {runInputCase} from '../input/portable-cpp.mjs';
import {definition} from './host-input.mjs';

// SDL pumps the new window's keys before the host dispatches queued events.
for (const port of ['th08', 'th08-mp']) {
  test(port + ' keeps fresh keys in another window and after a quick return', async t => {
    const root = resolve(import.meta.dirname, '../..');
    const host = readFileSync(resolve(root, 'ports', port, 'web/cpp/sdl/GameHost.cpp'), 'utf8');
    // Keep the native event handlers and the following sample together. The
    // first frame alone can pass on a tap even if the physical key was reset.
    const poll = definition(host, 'poll');
    const events = poll.slice(poll.indexOf('#ifndef __EMSCRIPTEN__'), poll.indexOf('ThpracUi::process_event'));
    const sample = poll.slice(poll.indexOf('auto* keys=runtime->keyboard_state()'), poll.indexOf('const int mappedPad'));
    const out = mkdtempSync(join(tmpdir(), 'th08-focus-'));
    t.after(() => rmSync(out, {recursive: true, force: true}));
    mkdirSync(join(out, 'SDL3'));
    writeFileSync(join(out, 'SDL3/SDL.h'), `
#pragma once
#include <cstring>
using SDL_Scancode = int;
using SDL_WindowID = int;
enum { SDL_SCANCODE_UNKNOWN, SDL_SCANCODE_RETURN = 40,
       SDL_SCANCODE_F7 = 64, SDL_SCANCODE_F8, SDL_SCANCODE_F9,
       SDL_SCANCODE_F10, SDL_SCANCODE_F11, SDL_SCANCODE_F12,
       SDL_SCANCODE_KP_ENTER = 88, SDL_SCANCODE_LALT = 226, SDL_SCANCODE_RALT = 230,
       SDL_SCANCODE_COUNT = 256 };
enum { SDL_KMOD_LALT = 0x0100, SDL_KMOD_RALT = 0x0200, SDL_KMOD_ALT = SDL_KMOD_LALT | SDL_KMOD_RALT };
enum { SDL_EVENT_QUIT, SDL_EVENT_WINDOW_FIRST, SDL_EVENT_WINDOW_CLOSE_REQUESTED,
       SDL_EVENT_WINDOW_FOCUS_LOST, SDL_EVENT_WINDOW_FOCUS_GAINED, SDL_EVENT_WINDOW_LAST,
       SDL_EVENT_WILL_ENTER_BACKGROUND, SDL_EVENT_KEY_DOWN, SDL_EVENT_KEY_UP, SDL_EVENT_TEXT_INPUT,
       SDL_EVENT_TEXT_EDITING, SDL_EVENT_MOUSE_MOTION, SDL_EVENT_MOUSE_BUTTON_DOWN, SDL_EVENT_MOUSE_BUTTON_UP,
       SDL_EVENT_MOUSE_WHEEL, SDL_EVENT_FINGER_DOWN, SDL_EVENT_FINGER_UP, SDL_EVENT_FINGER_CANCELED,
       SDL_EVENT_FINGER_MOTION, SDL_INIT_VIDEO };
struct SDL_Event {
    int type;
    struct { int scancode; bool repeat; int mod, windowID; } key;
    struct { int windowID; } window, text, edit, motion, button, wheel, tfinger;
};
bool physical[256]{};
int windows[3]{}, focus;
bool SDL_WasInit(int) { return true; }
int* SDL_GetKeyboardFocus() { return focus ? &windows[focus] : nullptr; }
int* SDL_GL_GetCurrentWindow() { return &windows[1]; }
int SDL_GetWindowID(int* window) { return window - windows; }
void SDL_ResetKeyboard() { std::memset(physical, 0, sizeof physical); }
const bool* SDL_GetKeyboardState(int*) { return physical; }
`);
    const source = join(out, 'reset.cpp');
    writeFileSync(source, `
#include <cassert>
#include <eagler/input/LauncherKeyboard.hpp>
namespace desktop { void request_stop() {} }
namespace eagler::input {
struct Pads { bool Enabled() { return false; } void Handle(SDL_Event) {} };
Pads& Gamepads() { static Pads pads; return pads; }
}
struct Reset { void reset() {} } touch;
constexpr int Right = 39;
struct Key { int vk, native; bool hosted, pressed; } keyboard_map[] = {{'Z','Z'}, {Right,Right}};
struct Runtime {
    unsigned char keys[256]{};
    unsigned char* keyboard_state() { return keys; }
    struct { struct { struct { Reset input; } practice; } session; } app;
} instance, *runtime = &instance;
void th08_reset_browser_keyboard() {}
bool th08_browser_keyboard() { return false; }
void cancel_touch() {}
${definition(host, 'sdl_keys_clear')}
void frame(std::initializer_list<SDL_Event> queue = {}) {
    for (auto event : queue) {
${events}
    }
    ${sample}
}
int main() {
    for (focus = 0; focus < 3; ++focus) {
        keyboard_map[0].hosted = physical['Z'] = true;
        runtime->keys['Z'] = 128;
        sdl_keys_clear();
        assert(!keyboard_map[0].hosted && !runtime->keys['Z']);
        assert(physical['Z'] == (focus == 2));
    }
    focus = 2;
    frame({{SDL_EVENT_WINDOW_FOCUS_LOST}});
    assert(physical['Z'] && !runtime->keys['Z']);
    focus = 0;
    frame({{SDL_EVENT_WINDOW_FOCUS_LOST}});
    assert(!physical['Z'] && !runtime->keys['Z']);

    focus = 1;
    physical[Right] = true;
    frame({{SDL_EVENT_KEY_DOWN, {'Z'}}, {SDL_EVENT_KEY_UP, {'Z'}},
           {SDL_EVENT_WINDOW_FOCUS_LOST}, {SDL_EVENT_WINDOW_FOCUS_GAINED},
           {SDL_EVENT_KEY_DOWN, {Right}}});
    assert(runtime->keys[Right] && !runtime->keys['Z']);
    frame();
    assert(runtime->keys[Right] && !runtime->keys['Z']);
    sdl_keys_clear();
    assert(!physical[Right] && !runtime->keys[Right]);
}
`);
    await runInputCase(port, source, ['-I' + out]);
  });
}
