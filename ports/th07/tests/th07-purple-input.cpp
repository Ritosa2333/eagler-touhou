#include "thprac_games.h"
#include "thprac_games_hooks.h"
#include "portable/sdl.hpp"
#include "Supervisor.hpp"
#include "GameManager.hpp"
#include <eagler/input/SdlWindowInput.hpp>
#include <eagler/thprac/PracticeSpeed.hpp>
#include <cassert>
#include <cstdio>

namespace THPrac::TH07 { u16 th07_keys(u16); }

void inputCases()
{
    using namespace THPrac;
    int messages = 0;
    SilenceMidiChannels([&](int status, int controller, int data) {
        assert(status == (0xb0 | (messages / 2)));
        assert(controller == (messages % 2 ? 0x79 : 0x7b));
        assert(data == 0);
        ++messages;
    });
    assert(messages == 32);

    // The static binder places the feature gate outside the callback.
    auto filter = [](u16 buttons, bool enabled, bool replay) {
        Sdl::enabled = enabled;
        g_GameManager.replay = replay;
        return Sdl::enabled ? TH07::th07_keys(buttons) : buttons;
    };
    g_Supervisor.curState = 2;
    auto& input = g_input_opt;
    // Every combination, including force-Shift overriding disable-Shift.
    for (unsigned options = 0; options < 32; ++options)
    {
        input = {};
        input.disable_xkey = options & 1;
        input.disable_shiftkey = options & 2;
        input.disable_zkey = options & 4;
        input.force_shiftkey = options & 8;
        input.disable_Ckey_at_same_time = options & 16;
        for (unsigned buttons = 0; buttons < 65536; ++buttons)
        {
            assert(filter(buttons, false, false) == buttons);
            assert(filter(buttons, true, true) == buttons);
            auto result = filter(buttons, true, false);
            assert((result & ~7u) == (buttons & ~7u));
            assert(bool(result & 1) == (bool(buttons & 1) && !input.disable_zkey));
            assert(bool(result & 2) == (bool(buttons & 2) && !input.disable_xkey));
            assert(bool(result & 4) == (input.force_shiftkey || (bool(buttons & 4) && !input.disable_shiftkey)));
        }
        bool keys[256]{};
        keys['C'] = true;
        GetKeyboardState_Changed(keys);
        assert(keys['C'] == !(input.disable_xkey && input.disable_Ckey_at_same_time));
    }
    input = {};
    g_fast_re_opt.enable_fast_retry = true;
    FastRetry(0);
    assert(!g_fast_re_opt.fast_retry_count_down);
    FastRetry(1);
    for (int tick = 15; tick > 0; --tick) {
        assert(filter(0, true, true) == 0);
        assert(filter(0, false, false) == 0);
        const auto result = filter(0, true, false);
        assert(result & 8); // Escape
        assert(bool(result & 0x4000) == (tick == 1)); // TH07 R, not Q
        assert(!(result & 0x200));
        GameUpdateInner(7);
    }
    assert(filter(0, true, false) == 0);
    g_fast_re_opt = {};
    Sdl::enabled = false;
    // No GL context is current. A queued event from a destroyed window
    // must not become a global event just because SDL cannot resolve it.
    auto stale = [](const SDL_Event& event) {
        assert(eagler::input::InputWindowID(event) == 73);
        assert(!eagler::input::IsGameWindowEvent(event));
    };
    SDL_Event event{};
    event.type = SDL_EVENT_KEY_DOWN;
    event.key.windowID = 73;
    stale(event);
    event.type = SDL_EVENT_MOUSE_BUTTON_UP;
    event.button.windowID = 73;
    stale(event);
    event.type = SDL_EVENT_FINGER_CANCELED;
    event.tfinger.windowID = 73;
    stale(event);
    event.type = SDL_EVENT_WINDOW_FOCUS_LOST;
    event.window.windowID = 73;
    stale(event);
    event.window.windowID = 0;
    assert(eagler::input::IsGameWindowEvent(event));
    assert(eagler::input::CancelsPointerInput(event));

    eagler::thprac::PracticeSpeed speed;
    assert(speed.interval(false, false, false, false) == 1.0 / 60.0);
    speed.fps = 120;
    speed.fps_replay_fast = 240;
    speed.fps_replay_slow = 15;
    assert(speed.interval(false, false, false, false) == 1.0 / 120.0);
    assert(speed.interval(true, true, false, false) == 1.0 / 240.0);
    assert(speed.interval(true, false, true, false) == 1.0 / 15.0);
    speed.fps_debug_acc = 1;
    assert(speed.interval(true, false, false, true) == 1.0 / 9999.0);
    std::puts("TH07 shared purple logical speed: live/replay/slow/fast/debug PASS");
}
