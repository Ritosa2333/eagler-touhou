#include <eagler/input/LauncherGamepad.hpp>
#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/input/FullscreenShortcut.hpp>
#include <cassert>

using namespace eagler::input;

void keyboard() {
    // Return -> Z, keypad Enter -> X. Shortcuts are captured before mapping.
    LauncherKeyboard keys("0 2 40 29 0 0 88 27 0 0");
    bool physical[SDL_SCANCODE_COUNT]{};
    for (auto code : {SDL_SCANCODE_RETURN, SDL_SCANCODE_KP_ENTER}) {
        const auto target = code == SDL_SCANCODE_RETURN ? SDL_SCANCODE_Z : SDL_SCANCODE_X;
        SDL_Event e{};
        e.type = SDL_EVENT_KEY_DOWN;
        e.key.scancode = code;
        e.key.mod = SDL_KMOD_LALT;
        physical[code] = true;
        assert(keys.FullscreenShortcut(e));
        e.key.mod = SDL_KMOD_NONE;
        e.key.repeat = true;
        assert(keys.FullscreenShortcut(e));
        assert(!keys.Sample(physical, true)[target] && !keys.Sample(physical)[target]);
        physical[code] = false;
        e.type = SDL_EVENT_KEY_UP;
        assert(keys.FullscreenShortcut(e));
        e.type = SDL_EVENT_KEY_DOWN;
        e.key.repeat = false;
        assert(!keys.FullscreenShortcut(e));
        keys.Handle(e);
        assert(keys.Sample(physical)[target]); // a short tap is still delivered once
        assert(!keys.Sample(physical)[target]);
        keys.Handle(e);
        e.type = SDL_EVENT_WINDOW_FOCUS_LOST;
        keys.Handle(e);
        assert(!keys.Sample(physical)[target]);
    }
}

void textInput() {
    LauncherKeyboard keys("0 1 13 29 0 0"); // J -> Z
    bool physical[SDL_SCANCODE_COUNT]{};
    SDL_Event e{};
    e.type = SDL_EVENT_KEY_DOWN;
    e.key.scancode = SDL_SCANCODE_X;
    keys.Handle(e); // Unconsumed tap before the text field took focus.
    physical[SDL_SCANCODE_J] = true;
    keys.CaptureTextInput(physical);
    // Escape can end text input before the next gameplay sample.
    physical[SDL_SCANCODE_ESCAPE] = true;
    keys.CaptureTextKey(SDL_SCANCODE_ESCAPE);
    e.key.scancode = SDL_SCANCODE_J;
    e.key.repeat = true;
    keys.Handle(e);
    for (bool preview : {true, false, false}) {
        auto state = keys.Sample(physical, preview);
        assert(!state[SDL_SCANCODE_Z] && !state[SDL_SCANCODE_X] && !state[SDL_SCANCODE_ESCAPE]);
    }

    // A second physical key with the same action remains independent.
    physical[SDL_SCANCODE_Z] = true;
    assert(keys.Sample(physical)[SDL_SCANCODE_Z]);
    physical[SDL_SCANCODE_Z] = false;
    assert(!keys.Sample(physical)[SDL_SCANCODE_Z]);

    // A release consumed by chat and a fresh tap may share an event batch.
    e.key.repeat = false;
    keys.Handle(e);
    physical[SDL_SCANCODE_J] = false;
    assert(!keys.Sample(physical, true)[SDL_SCANCODE_Z]);
    assert(keys.Sample(physical)[SDL_SCANCODE_Z]);
    assert(!keys.Sample(physical)[SDL_SCANCODE_Z]);
    assert(!keys.Sample(physical)[SDL_SCANCODE_ESCAPE]);
}

void gamepad() {
    assert(SDL_InitSubSystem(SDL_INIT_GAMEPAD));
    SDL_VirtualJoystickDesc desc;
    SDL_INIT_INTERFACE(&desc);
    desc.type = SDL_JOYSTICK_TYPE_GAMEPAD;
    desc.nbuttons = SDL_GAMEPAD_BUTTON_COUNT;
    desc.naxes = SDL_GAMEPAD_AXIS_COUNT;
    desc.name = "Test controller";
    LauncherGamepads pads("0 0 0 16000 2 4 0 0 1 0 -1 Test controller", nullptr);
    LauncherGamepads direct(nullptr, nullptr);
    for (int run = 0; run < 2; ++run) {
        auto id = SDL_AttachVirtualJoystick(&desc);
        assert(id && pads.Add(id));
        auto* device = SDL_OpenJoystick(id);
        assert(device);
        // With launch mappings disabled, the title supplies the active bits
        // after applying its own joystick bindings and axis thresholds.
        assert(direct.Sample(0, true) == -1 && !direct.Add(id));
        assert(!direct.AcceptJoystick(id, true, true));
        assert(direct.AcceptJoystick(id, false, true));
        assert(direct.AcceptJoystick(id, true, true));
        // TH10 samples both native slots every frame. Reading a second pad
        // must not make an already armed first pad look newly connected.
        auto other = SDL_AttachVirtualJoystick(&desc);
        assert(other && !direct.AcceptJoystick(other, true, true, 1));
        assert(direct.AcceptJoystick(other, false, true, 1));
        assert(direct.AcceptJoystick(id, true, true));
        assert(direct.AcceptJoystick(other, true, true, 1));
        assert(!direct.AcceptJoystick(other, false, true, 2));
        auto sample = [&](bool held) {
            assert(SDL_SetJoystickVirtualButton(device, SDL_GAMEPAD_BUTTON_SOUTH, held));
            assert(SDL_SetJoystickVirtualAxis(device, SDL_GAMEPAD_AXIS_LEFTX, held ? -20000 : 0));
            SDL_UpdateJoysticks();
            return pads.Sample(0, true);
        };
        assert(sample(true) == 0); // held while plugged in
        assert(sample(false) == 0 && sample(true) == 18);
        SDL_Event event{};
        event.type = SDL_EVENT_WINDOW_FOCUS_LOST;
        pads.Handle(event);
        direct.Handle(event);
        assert(!direct.AcceptJoystick(other, true, true, 1));
        assert(direct.AcceptJoystick(other, false, true, 1));
        assert(!direct.AcceptJoystick(id, true, true)); // regained focus between samples
        assert(!direct.AcceptJoystick(id, false, false));
        assert(!direct.AcceptJoystick(id, true, true));
        assert(direct.AcceptJoystick(id, false, true));
        assert(direct.AcceptJoystick(id, true, true));
        direct.Close();
        assert(!direct.AcceptJoystick(id, true, true));
        assert(!direct.AcceptJoystick(other, true, true, 1));
        assert(SDL_DetachVirtualJoystick(other));
        assert(sample(true) == 0);
        assert(sample(false) == 0 && sample(true) == 18);
        SDL_CloseJoystick(device);
        assert(SDL_DetachVirtualJoystick(id));
        event.type = SDL_EVENT_GAMEPAD_REMOVED;
        event.gdevice.which = id;
        pads.Handle(event);
        assert(pads.Sample(0, true) == 0);
    }
    pads.Close();
    SDL_QuitSubSystem(SDL_INIT_GAMEPAD);
}

#ifndef _WIN32
// SDL's dummy video driver can exercise native fullscreen without a desktop.
// Windows needs a real HWND for the borderless transition.
void fullscreen() {
    assert(SDL_SetHintWithPriority(SDL_HINT_VIDEO_DRIVER, "dummy", SDL_HINT_OVERRIDE));
    assert(SDL_InitSubSystem(SDL_INIT_VIDEO));
    auto* window = SDL_CreateWindow("Shortcut", 640, 480, 0);
    assert(window);
    eagler::presentation::SdlFullscreen mode;
    SDL_Event e{};
    e.type = SDL_EVENT_WINDOW_MOVED;
    assert(!HandleFullscreenEvent(mode, window, e));
    for (auto code : {SDL_SCANCODE_RETURN, SDL_SCANCODE_KP_ENTER}) {
        const bool entering = code == SDL_SCANCODE_RETURN;
        e.type = SDL_EVENT_KEY_DOWN;
        e.key.scancode = code;
        e.key.mod = SDL_KMOD_LALT;
        e.key.repeat = false;
        assert(HandleFullscreenEvent(mode, window, e));
        assert(mode.IsFullscreen(window) == entering);
        e.key.mod = SDL_KMOD_NONE;
        e.key.repeat = true;
        assert(HandleFullscreenEvent(mode, window, e));
        e.type = SDL_EVENT_KEY_UP;
        assert(HandleFullscreenEvent(mode, window, e));
        assert(mode.IsFullscreen(window) == entering);
        e.type = SDL_EVENT_KEY_DOWN;
        e.key.repeat = false;
        assert(!HandleFullscreenEvent(mode, window, e));
    }
    SDL_DestroyWindow(window);
    SDL_QuitSubSystem(SDL_INIT_VIDEO);
}
#endif

int main() {
    keyboard();
    textInput();
    gamepad();
#ifndef _WIN32
    fullscreen();
#endif
}
