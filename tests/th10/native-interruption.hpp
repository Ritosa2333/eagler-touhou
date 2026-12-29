#pragma once
#include "../../ports/th10/portable/input/TouchController.hpp"
#include <eagler/input/NativeTouch.hpp>
#include <cassert>

// TH10 may pump a display-only frame before sdl_native_input samples the
// next simulation tick. A focus change in that gap retires both actions.
inline void verifyInterruptedActions(SDL_Window* window) {
    using namespace eagler::touch;
    touhou::input::TouchController gestures;
    touhou::input::TouchState stage;
    stage.context = 1;
    stage.ready = true;
    auto tick = [&] {
        SyncControls(gestures);
        return gestures.sample(stage, SDL_GetTicks(), false, false);
    };
    auto tap = [&](float x) {
        SDL_Event event{};
        event.tfinger.windowID = SDL_GetWindowID(window);
        event.tfinger.touchID = 1;
        event.tfinger.fingerID = 7;
        event.tfinger.x = x;
        event.tfinger.y = .3f;
        for (const auto type : {SDL_EVENT_FINGER_DOWN, SDL_EVENT_FINGER_UP}) {
            event.type = type;
            assert(ProcessEvent(event, nullptr));
        }
    };
    auto check = [&](bool active) {
        const auto keys = tick();
        assert(keys.keys[88] == active); // Bomb
        assert(keys.keys[27] == active); // Escape
    };
    tick(); // establish this session's control counters and gameplay context
    for (const auto type : {SDL_EVENT_WINDOW_FOCUS_LOST, SDL_EVENT_WILL_ENTER_BACKGROUND,
                            SDL_EVENT_FINGER_CANCELED}) {
        tap(.3f);
        tap(.7f);
        SDL_Event event{};
        event.type = type;
        if (type == SDL_EVENT_WINDOW_FOCUS_LOST) event.window.windowID = SDL_GetWindowID(window);
        ProcessEvent(event, nullptr);
        gestures.cancel_transient();
        check(false);
        // New taps must still work, including the original three-tick pulse.
        tap(.3f);
        tap(.7f);
        for (int i = 0; i != 3; ++i) check(true);
        check(false);
        Cancel();
        gestures.reset();
        check(false);
    }
    // Android lifecycle callbacks can call sdl_keys_clear before SDL delivers
    // the window event. The same outstanding actions must be retired there.
    tap(.3f);
    tap(.7f);
    Cancel();
    gestures.reset();
    check(false);
}
