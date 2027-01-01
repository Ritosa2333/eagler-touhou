#include <SDL3/SDL.h>
#include <array>
#include <cstdlib>

// Drive the host's real sampling pass without opening a physical controller.
struct SDL_Gamepad {
    bool connected = true;
    std::array<Sint16, SDL_GAMEPAD_AXIS_COUNT> axes{};
    std::array<bool, SDL_GAMEPAD_BUTTON_COUNT> buttons{};
};
#define SDL_GamepadConnected(pad) ((pad)->connected)
#define SDL_GetGamepadAxis(pad, axis) ((pad)->axes[axis])
#define SDL_GetGamepadButton(pad, button) ((pad)->buttons[button])
#include "Application.cpp"

int main() {
    th12host::Application host;
    SDL_Gamepad pad;
    host.pads.push_back(&pad);
    for (const auto& [x, y, expected] : std::array<std::array<int, 3>, 14>{{
        {0,0,0}, {10000,-10000,0}, {16384,-16384,0}, {-16384,16384,0},
        {16385,0,128}, {-16385,0,64}, {0,16385,32}, {0,-16385,16},
        {19000,12000,128}, {12000,-19000,16}, {19000,19000,160},
        {-19000,-19000,80}, {-19000,19000,96}, {32767,-32768,144}
    }}) {
        pad.axes[SDL_GAMEPAD_AXIS_LEFTX] = Sint16(x);
        pad.axes[SDL_GAMEPAD_AXIS_LEFTY] = Sint16(y);
        if (host.sample(false).directions != unsigned(expected)) return 1;
    }
    pad.axes.fill(0);
    pad.buttons[SDL_GAMEPAD_BUTTON_DPAD_LEFT] = pad.buttons[SDL_GAMEPAD_BUTTON_DPAD_DOWN] = true;
    pad.buttons[SDL_GAMEPAD_BUTTON_SOUTH] = true;
    pad.axes[SDL_GAMEPAD_AXIS_LEFT_TRIGGER] = 9831;
    auto sample = host.sample(false);
    if (sample.directions != 96 || sample.buttons != 5) return 2;
    pad.connected = false;
    sample = host.sample(false);
    host.pads.clear();
    if (sample.directions || sample.buttons) return 3;

    // Both desktop hosts run this callback before sampling the launcher map.
    // The room HUD checks ownership when Alt is released.
    host.game = std::make_unique<th12host::Game>();
    auto& keyboard = eagler::input::Keyboard();
    keyboard = eagler::input::LauncherKeyboard("0 1 40 29 0 0"); // Return -> Z
    bool physical[SDL_SCANCODE_COUNT]{};
    auto enter = [&](bool down, bool alt) {
        SDL_Event event{};
        event.type = down ? SDL_EVENT_KEY_DOWN : SDL_EVENT_KEY_UP;
        event.key.down = physical[SDL_SCANCODE_RETURN] = down;
        event.key.scancode = SDL_SCANCODE_RETURN;
        event.key.key = SDLK_RETURN;
        event.key.mod = alt ? SDL_KMOD_LALT : SDL_KMOD_NONE;
        SDL_AppEvent(&host, &event);
    };
    SDL_Event release{};
    release.type = SDL_EVENT_KEY_UP;
    release.key.scancode = SDL_SCANCODE_LALT;
    for (bool altFirst : {true, false}) {
        enter(true, true);
        if (!altFirst) enter(false, true);
        if (!keyboard.FullscreenShortcut(release)) return 4;
        if (keyboard.Sample(physical)[SDL_SCANCODE_Z]) return 5;
        if (altFirst) enter(false, false);
        if (keyboard.FullscreenShortcut(release)) return 6;
    }
    enter(true, false);
    enter(false, false);
    return keyboard.Sample(physical)[SDL_SCANCODE_Z] ? 0 : 7;
}
