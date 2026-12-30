#pragma once

#include <eagler/input/LauncherGamepad.hpp>
#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/input/NativeTouch.hpp>
#include <cassert>

// Open and close settings between two game ticks. TH11/15/17 dispatch
// keyboard events to the launcher before the touch panel sees them.
inline void verifyPanelInput() {
    using namespace eagler;
    auto* window = SDL_CreateWindow("Panel input", 960, 540, SDL_WINDOW_OPENGL);
    assert(window);
    auto context = SDL_GL_CreateContext(window);
    assert(context);
    const auto id = SDL_GetWindowID(window);
    input::LauncherKeyboard keyboard("0 1 13 29 0 0"); // J -> Z
    input::LauncherGamepads pads("0 0 0 16384 1 0 0 0 Test panel pad", nullptr);
    auto open = [&] {
        SDL_Event e{};
        e.tfinger.windowID = id;
        e.tfinger.touchID = e.tfinger.fingerID = 1;
        e.tfinger.x = .95f;
        e.tfinger.y = .095f;
        for (auto type : {SDL_EVENT_FINGER_DOWN, SDL_EVENT_FINGER_UP}) {
            e.type = type;
            assert(touch::ProcessEvent(e, nullptr));
        }
        assert(touch::CapturesInput());
    };
    bool physical[SDL_SCANCODE_COUNT]{};
    auto key = [&](SDL_Scancode code, bool down) {
        SDL_Event e{};
        e.type = down ? SDL_EVENT_KEY_DOWN : SDL_EVENT_KEY_UP;
        e.key.windowID = id;
        e.key.key = code == SDL_SCANCODE_ESCAPE ? SDLK_ESCAPE : SDLK_J;
        e.key.scancode = code;
        physical[code] = down;
        keyboard.Handle(e);
        return touch::ProcessEvent(e, nullptr);
    };
    auto close = [&] {
        assert(key(SDL_SCANCODE_ESCAPE, true));
        assert(key(SDL_SCANCODE_ESCAPE, false));
        assert(!touch::CapturesInput());
    };
    assert(SDL_InitSubSystem(SDL_INIT_GAMEPAD));
    SDL_VirtualJoystickDesc desc{};
    SDL_INIT_INTERFACE(&desc);
    desc.type = SDL_JOYSTICK_TYPE_GAMEPAD;
    desc.name = "Test panel pad";
    desc.nbuttons = SDL_GAMEPAD_BUTTON_COUNT;
    desc.naxes = SDL_GAMEPAD_AXIS_COUNT;
    const auto pad = SDL_AttachVirtualJoystick(&desc);
    assert(pad && pads.Add(pad));
    auto* stick = SDL_GetJoystickFromID(pad);
    assert(stick);
    auto button = [&](bool held) {
        assert(SDL_SetJoystickVirtualButton(stick, SDL_GAMEPAD_BUTTON_SOUTH, held));
        SDL_UpdateJoysticks();
    };
    auto sample = [&] { return pads.Sample(0, true); };
    button(false);
    assert(sample() == 0);
    button(true);
    assert(sample() == 1);
    open();
    assert(key(SDL_SCANCODE_J, true));
    assert(key(SDL_SCANCODE_J, false));
    close();
    const auto* keys = keyboard.Sample(physical);
    assert(!keys[SDL_SCANCODE_Z] && !keys[SDL_SCANCODE_ESCAPE]);
    assert(sample() == 0);

    // A pending tap from before settings opened must also stay retired.
    assert(!key(SDL_SCANCODE_J, true));
    assert(!key(SDL_SCANCODE_J, false));
    open();
    close();
    assert(!keyboard.Sample(physical)[SDL_SCANCODE_Z]);

    // A fresh tap after closing belongs to gameplay, even without a tick
    // between opening the panel and releasing the new key.
    open();
    close();
    assert(!key(SDL_SCANCODE_J, true));
    assert(!key(SDL_SCANCODE_J, false));
    keys = keyboard.Sample(physical);
    assert(keys[SDL_SCANCODE_Z] && !keys[SDL_SCANCODE_ESCAPE]);

    // Some ports still sample while settings has control.
    open();
    button(false);
    assert(sample() == 0);
    button(true);
    assert(sample() == 0);
    close();
    assert(sample() == 0);
    button(false);
    assert(sample() == 0);
    button(true);
    assert(sample() == 1);
    assert(!key(SDL_SCANCODE_J, true));
    assert(!key(SDL_SCANCODE_J, false));
    assert(keyboard.Sample(physical)[SDL_SCANCODE_Z]);
    assert(!keyboard.Sample(physical)[SDL_SCANCODE_Z]);

    // The background game still sees the foreground window's physical
    // keyboard and joystick state even if it discards that window's events.
    int count = 0;
    assert(input::GameWindowHasFocus());
    assert(input::GameWindowKeyboardState(&count) == SDL_GetKeyboardState(nullptr) && count > 0);
    auto* inactive = SDL_CreateWindow("Inactive game", 320, 240, SDL_WINDOW_OPENGL | SDL_WINDOW_HIDDEN);
    assert(inactive);
    auto inactiveContext = SDL_GL_CreateContext(inactive);
    assert(inactiveContext && SDL_GL_GetCurrentWindow() == inactive && SDL_GetKeyboardFocus() != inactive);
    assert(!input::GameWindowHasFocus());
    assert(!input::GameWindowKeyboardState(&count) && count == 0);
    physical[SDL_SCANCODE_J] = true;
    assert(!keyboard.Sample(physical, true)[SDL_SCANCODE_Z]);
    assert(!keyboard.Sample(physical)[SDL_SCANCODE_Z]);
    input::LauncherGamepads direct(nullptr, nullptr);
    button(false);
    assert(sample() == 0);
    assert(!direct.AcceptJoystick(pad, false, true));
    button(true);
    assert(sample() == 0 && !direct.AcceptJoystick(pad, true, true));
    assert(SDL_GL_MakeCurrent(window, context));
    assert(SDL_GL_DestroyContext(inactiveContext));
    SDL_DestroyWindow(inactive);
    assert(input::GameWindowHasFocus() && input::GameWindowKeyboardState());
    physical[SDL_SCANCODE_J] = false;
    assert(!keyboard.Sample(physical)[SDL_SCANCODE_Z]);
    assert(sample() == 0 && !direct.AcceptJoystick(pad, true, true));
    button(false);
    assert(sample() == 0 && direct.AcceptJoystick(pad, false, true));
    button(true);
    assert(sample() == 1 && direct.AcceptJoystick(pad, true, true));
    pads.Close();
    assert(SDL_DetachVirtualJoystick(pad));
    SDL_QuitSubSystem(SDL_INIT_GAMEPAD);
    touch::Shutdown();
    SDL_GL_DestroyContext(context);
    SDL_DestroyWindow(window);
}
