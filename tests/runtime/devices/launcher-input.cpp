#include <eagler/input/LauncherGamepad.hpp>
#include <eagler/input/LauncherKeyboard.hpp>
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
        assert(!direct.AcceptJoystick(id, true, true)); // regained focus between samples
        assert(!direct.AcceptJoystick(id, false, false));
        assert(!direct.AcceptJoystick(id, true, true));
        assert(direct.AcceptJoystick(id, false, true));
        assert(direct.AcceptJoystick(id, true, true));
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

int main() {
    keyboard();
    gamepad();
}
