#include <eagler/input/LauncherGamepad.hpp>
#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/input/FullscreenShortcut.hpp>
#include <eagler/input/SdlScancode.hpp>
#include <cassert>

using namespace eagler::input;

void keypad() {
    for (int i = 0; i < 10; ++i) {
        char code[] = "Numpad0", name[] = "Keypad 0";
        code[6] = name[7] = static_cast<char>('0' + i);
        const auto expected = SDL_GetScancodeFromName(name);
        assert(expected != SDL_SCANCODE_UNKNOWN && SdlScancodeFromName(code) == expected);
    }
    assert(SdlScancodeFromName("NumpadEnter") == SDL_SCANCODE_KP_ENTER);
    assert(SdlScancodeFromName("NumpadAdd") == SDL_SCANCODE_KP_PLUS);
    assert(SdlScancodeFromName("NumpadSubtract") == SDL_SCANCODE_KP_MINUS);
    assert(SdlScancodeFromName("NumpadMultiply") == SDL_SCANCODE_KP_MULTIPLY);
    assert(SdlScancodeFromName("NumpadDivide") == SDL_SCANCODE_KP_DIVIDE);
    assert(SdlScancodeFromName("NumpadDecimal") == SDL_SCANCODE_KP_PERIOD);
    assert(SdlScancodeFromName("Return") == SDL_SCANCODE_RETURN);
    assert(SdlScancodeFromName("7") == SDL_SCANCODE_7);

    bool physical[SDL_SCANCODE_COUNT]{};
    physical[SDL_SCANCODE_KP_7] = true;
    LauncherKeyboard defaults(nullptr);
    assert(defaults.Sample(physical)[SdlScancodeFromName("Numpad7")]);
    // An explicit binding for keypad 7 must replace its native diagonal.
    LauncherKeyboard mapped("0 1 95 82 0 0");
    const auto* sample = mapped.Sample(physical);
    assert(sample[SDL_SCANCODE_UP] && !sample[SdlScancodeFromName("Numpad7")]);
    assert(!mapped.Sample(nullptr)[SDL_SCANCODE_UP]);
}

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
        SDL_Event release{};
        release.type = SDL_EVENT_KEY_UP;
        release.key.scancode = SDL_SCANCODE_RALT;
        assert(!keys.FullscreenShortcut(release));
        release.key.scancode = SDL_SCANCODE_LALT;
        assert(keys.FullscreenShortcut(release));
        assert(!keys.FullscreenShortcut(release));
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
        e.type = SDL_EVENT_KEY_DOWN;
        e.key.mod = SDL_KMOD_RALT;
        assert(keys.FullscreenShortcut(e));
        release.key.scancode = SDL_SCANCODE_RALT;
        e.type = SDL_EVENT_WILL_ENTER_BACKGROUND;
        keys.Handle(e);
        assert(!keys.FullscreenShortcut(release));
    }
}

void roomShortcuts() {
    // All six physical shortcuts map to Z so the test also covers a second
    // source holding that action while a command is active.
    LauncherKeyboard keys("0 6 64 29 0 0 65 29 0 0 66 29 0 0 67 29 0 0 68 29 0 0 69 29 0 0");
    struct Room {
        bool open, can_save_replay, can_control_spectator;
        bool exiting = false, uploading = false;
    };
    const Room title{}, player{true,true,false}, viewer{true,false,true}, playback{true,false,false};
    bool physical[SDL_SCANCODE_COUNT]{};
    struct Case {
        Room room;
        bool managed;
        bool available[6]; // F7 save, F8 picker, F9 leave, F10–12 spectator controls
    };
    const Case cases[]{
        {title, false, {false,true}},
        {title, true, {}},
        {player, true, {true,false,true}},
        {viewer, true, {false,false,true,true,true,true}},
        {playback, false, {false,false,true}},
        {{true,true,false,true,false}, true, {}}, // already exiting
        {{true,true,false,true,true}, true, {true,false,true}}, // uploading
    };
    for (const auto& test : cases) {
        for (int i = 0; i < 6; ++i) {
            const auto key = SDL_Scancode(SDL_SCANCODE_F7 + i);
            SDL_Event e{};
            e.type = SDL_EVENT_KEY_DOWN;
            e.key.scancode = key;
            physical[key] = true;
            auto command = SDL_SCANCODE_UNKNOWN;
            const bool consumed = test.available[i];
            auto read = [&]{ return test.room; };
            assert(keys.RoomShortcut(e, test.managed, read, command) == consumed);
            if (!consumed) keys.Handle(e);
            assert(command == (consumed ? key : SDL_SCANCODE_UNKNOWN));
            assert(keys.MappedScancode(key) == (consumed ? SDL_SCANCODE_UNKNOWN : SDL_SCANCODE_Z));
            assert(keys.Sample(physical, true)[SDL_SCANCODE_Z] == !consumed);
            command = SDL_SCANCODE_UNKNOWN;
            e.key.repeat = true;
            SDL_Event lost{};
            lost.type = SDL_EVENT_WINDOW_FOCUS_LOST;
            keys.Handle(lost);
            // Neither repeat nor release may reconsider command availability.
            auto changed = []() -> Room { assert(false); return {}; };
            assert(keys.RoomShortcut(e, !test.managed, changed, command) == consumed);
            assert(command == SDL_SCANCODE_UNKNOWN);
            assert(keys.Sample(physical)[SDL_SCANCODE_Z] == !consumed);
            physical[SDL_SCANCODE_Z] = true;
            assert(keys.Sample(physical)[SDL_SCANCODE_Z]);
            physical[SDL_SCANCODE_Z] = false;
            physical[key] = false;
            e.type = SDL_EVENT_KEY_UP;
            assert(keys.RoomShortcut(e, !test.managed, changed, command) == consumed);
            assert(!keys.Sample(physical)[SDL_SCANCODE_Z]);
        }
    }

    // Chat can consume release. A new, short F7 tap in playback still maps
    // to Z once even with both edges before sampling.
    SDL_Event e{};
    e.type = SDL_EVENT_KEY_DOWN;
    e.key.scancode = SDL_SCANCODE_F7;
    auto command = SDL_SCANCODE_UNKNOWN;
    assert(keys.RoomShortcut(e, true, [&]{ return player; }, command));
    assert(!keys.RoomShortcut(e, true, [&]{ return playback; }, command));
    keys.Handle(e);
    e.type = SDL_EVENT_KEY_UP;
    assert(!keys.RoomShortcut(e, true, [&]{ return playback; }, command));
    keys.Handle(e);
    assert(keys.Sample(physical)[SDL_SCANCODE_Z]);
    assert(!keys.Sample(physical)[SDL_SCANCODE_Z]);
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
    keypad();
    keyboard();
    roomShortcuts();
    textInput();
    gamepad();
#ifndef _WIN32
    fullscreen();
#endif
}
