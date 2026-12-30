import {test} from 'node:test';
import {resolve} from 'node:path';
import {runNativeCpp} from '../../launcher/tests/support/native-cpp.mjs';

const includes = ['fullscreen', '../../common/include'].map(path => resolve(import.meta.dirname, path));

test('a borderless window restores the client and its frame, including a failed transition', async () => {
  await runNativeCpp(`
#include <cassert>
#include <optional>
#ifndef _WIN32
#define _WIN32
#endif
#include <eagler/presentation/SdlFullscreen.hpp>
using eagler::presentation::SdlFullscreen;
using Change = SdlFullscreen::Change;

int main() {
    SdlFullscreen mode;
    SDL_Window w;
    constexpr auto decorated = WS_VISIBLE | WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU;
    w.style = decorated;
    w.handle = false;
    assert(mode.Toggle(&w) == Change::Failed && !mode.IsFullscreen(&w));
    w.handle = true;
    mode.Remember(&w);
    w.style = WS_POPUP | WS_VISIBLE;
    mode.Remember(&w);
    assert(mode.Toggle(&w) == Change::Entered && mode.IsFullscreen(&w));
    assert(w.style == (WS_POPUP | WS_VISIBLE) && w.w == 2560 && w.h == 1440);
    assert(w.outer.x == -2560 && w.outer.y == -1600);
    mode.Remember(&w);
    assert(mode.Toggle(&w) == Change::Restored && !mode.IsFullscreen(&w));
    assert(w.style == decorated && w.w == 640 && w.h == 480);
    assert(w.outer.x == -656 && w.outer.y == -519 && w.outer.w == 656 && w.outer.h == 519);

    // Some hosts only remember the initial placement. Move and resize
    // between toggles without dispatching a separate placement update.
    w.w = 800;
    w.h = 600;
    w.outer = {70, 80, 816, 639};
    assert(mode.Toggle(&w) == Change::Entered);
    assert(mode.Toggle(&w) == Change::Restored);
    assert(w.style == decorated && w.w == 800 && w.h == 600);
    assert(w.outer.x == 70 && w.outer.y == 80 && w.outer.w == 816 && w.outer.h == 639);

    w.w = 960;
    w.h = 720;
    w.outer = {125, 120, 984, 779};
    mode.Remember(&w);
    monitor = {0, 0, 1920, 1080};
    desktop = {};
    assert(mode.Toggle(&w) == Change::Entered && w.w == 1920 && w.h == 1080);
    w.rejectPin = true;
    assert(mode.Toggle(&w) == Change::Failed && !mode.IsFullscreen(&w));
    mode.Remember(&w);
    w.rejectPin = false;
    assert(mode.Toggle(&w) == Change::Restored);
    assert(w.style == decorated && w.w == 960 && w.h == 720);
    assert(w.outer.x == 125 && w.outer.y == 120 && w.outer.w == 984 && w.outer.h == 779);

    haveBounds = false;
    assert(mode.Toggle(&w) == Change::Failed && w.style == decorated);
    haveBounds = true;
    w.rejectPosition = true;
    assert(mode.Toggle(&w) == Change::Failed && !mode.IsFullscreen(&w));
    assert(w.style == decorated && w.w == 960 && w.h == 720);
    assert(w.outer.w == 984 && w.outer.h == 779);
    assert(mode.Toggle(&w) == Change::Entered);
}
`, {includes});
});

test('SDL owns the fullscreen state outside Windows', async () => {
  await runNativeCpp(`
#include <cassert>
#undef _WIN32
#include <eagler/presentation/SdlFullscreen.hpp>
using eagler::presentation::SdlFullscreen;
using Change = SdlFullscreen::Change;

int main() {
    SdlFullscreen mode;
    SDL_Window w;
    w.rejectMode = true;
    assert(mode.Toggle(&w) == Change::Failed && !mode.IsFullscreen(&w));
    w.rejectMode = false;
    assert(mode.Toggle(&w) == Change::Entered && mode.IsFullscreen(&w));
    w.flags = 0;
    assert(mode.Toggle(&w) == Change::Entered && mode.IsFullscreen(&w));
    assert(mode.Toggle(&w) == Change::Restored && !mode.IsFullscreen(&w));

    // A fixed X11 window can keep the monitor's size hints after the
    // window manager clears fullscreen. Preserve its actual client size.
    w.w = 800;
    w.h = 600;
    assert(mode.Toggle(&w) == Change::Entered);
    w.w = 1280;
    w.h = 960;
    assert(mode.Toggle(&w) == Change::Restored && w.w == 800 && w.h == 600);
    w.flags = SDL_WINDOW_FULLSCREEN;
    w.w = 960;
    assert(mode.Toggle(&w) == Change::Restored && w.w == 960);
    assert(mode.Toggle(&w) == Change::Entered);
    SDL_Window next;
    next.id = 2;
    next.flags = SDL_WINDOW_FULLSCREEN;
    assert(mode.Toggle(&next) == Change::Restored && next.w == 640 && next.h == 480);
    assert(mode.Toggle(&w) == Change::Restored);

    w.flags = SDL_WINDOW_RESIZABLE;
    assert(mode.Toggle(&w) == Change::Entered);
    w.w = 1024;
    assert(mode.Toggle(&w) == Change::Restored && w.w == 1024);
    w.flags = 0;
    driver = "wayland";
    assert(mode.Toggle(&w) == Change::Entered);
    w.w = 900;
    assert(mode.Toggle(&w) == Change::Restored && w.w == 900);
}
`, {includes});
});
