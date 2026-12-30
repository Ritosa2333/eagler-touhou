#include "platform/Application.hpp"
#include <SDL3/SDL.h>
#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <filesystem>
#include <X11/Xlib.h>
#include <X11/extensions/XTest.h>
#include <X11/keysym.h>

using App = th10::browser::Application;
extern "C" {
App* sdl_game_open(th10::u32, th10::u32);
void sdl_game_close();
void sdl_native_input(App*);
void sdl_keys_clear();
void sdl_music_enabled(th10::u32);
}

static bool checkFocus(App* app) {
    auto* game = SDL_GL_GetCurrentWindow();
    auto* other = SDL_CreateWindow("other", 320, 240, 0);
    auto* display = XOpenDisplay(nullptr);
    assert(display && other && game);
    auto focus = [&](SDL_Window* window) {
        const auto id = SDL_GetNumberProperty(SDL_GetWindowProperties(window), SDL_PROP_WINDOW_X11_WINDOW_NUMBER, 0);
        XSetInputFocus(display, id, RevertToParent, CurrentTime);
        XSync(display, False);
        for (int i = 0; i < 100 && SDL_GetKeyboardFocus() != window; ++i) {
            SDL_Delay(2);
            SDL_PumpEvents();
        }
        assert(SDL_GetKeyboardFocus() == window && SDL_GL_GetCurrentWindow() == game);
    };
    auto key = [&](KeySym symbol, bool down) {
        assert(XTestFakeKeyEvent(display, XKeysymToKeycode(display, symbol), down, 0));
        XSync(display, False);
        SDL_PumpEvents();
    };
    auto sample = [&] {
        sdl_native_input(app);
        return th10::InputDevices{app->input}.keyboard();
    };
    auto lossQueued = [&] {
        SDL_Event pending[8];
        const int n = SDL_PeepEvents(pending, 8, SDL_PEEKEVENT, SDL_EVENT_WINDOW_FOCUS_LOST, SDL_EVENT_WINDOW_FOCUS_LOST);
        assert(n >= 0);
        for (int i = 0; i < n; ++i)
            if (pending[i].window.windowID == SDL_GetWindowID(game)) return true;
        return false;
    };

    bool ok = true;
    for (bool delayed : {false, true}) {
        focus(game);
        assert(!sample());
        key(XK_z, true);
        assert(sample() == 1 && sample() == 1);
        key(XK_x, true); // Pending Bomb must expire on loss of focus.
        key(XK_x, false);
        focus(other);
        key(XK_z, false);
        key(XK_x, true);
        const bool* held = SDL_GetKeyboardState(nullptr);
        assert(held[SDL_SCANCODE_X] && lossQueued());
        if (!delayed) assert(!sample() && held[SDL_SCANCODE_X]);
        key(XK_x, false);

        // Pump the new hold into SDL before the game polls the old event.
        focus(game);
        key(XK_Right, true);
        assert(held[SDL_SCANCODE_RIGHT] && lossQueued() == delayed);
        const int first = sample();
        const int second = sample();
        assert(!lossQueued());
        std::printf("delayed=%d held=%d first=%d second=%d\n", delayed, held[SDL_SCANCODE_RIGHT], first, second);
        ok = ok && held[SDL_SCANCODE_RIGHT] && first == 0x80 && second == 0x80;

        sdl_keys_clear(); // An explicit reset while focused must still work.
        assert(!held[SDL_SCANCODE_RIGHT] && !sample());
        key(XK_Right, false);
        key(XK_x, true);
        key(XK_x, false);
        assert(sample() == 2 && !sample());
    }
    XCloseDisplay(display);
    SDL_DestroyWindow(other);
    return ok;
}

// Link both desktop hosts unchanged, replacing only process startup for this test.
extern "C" int __wrap_main(int argc, char** argv) {
    namespace fs = std::filesystem;
    assert(argc == 3);
    const auto previous = fs::current_path();
    char path[] = "/tmp/th10-focus-XXXXXX";
    assert(mkdtemp(path));
    fs::current_path(path);
    fs::create_directory("game");
    fs::create_symlink(argv[1], "game/th10.dat");
    fs::create_directory_symlink(argv[2], "fonts");
    fs::create_symlink("fonts/unifont.otf", "unifont.otf");
    SDL_SetHint(SDL_HINT_OPENGL_ES_DRIVER, "1");
    sdl_music_enabled(0);
    auto* app = sdl_game_open(0, 1234);
    if (!app) std::fprintf(stderr, "Cannot open TH10 test session: %s\n", SDL_GetError());
    const bool ok = app && checkFocus(app);
    sdl_game_close();
    SDL_Quit();
    fs::current_path(previous);
    fs::remove_all(path);
    return ok ? 0 : 1;
}
