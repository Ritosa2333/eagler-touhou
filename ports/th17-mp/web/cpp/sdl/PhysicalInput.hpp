#pragma once
#include "../game/TitleControllerMenu.hpp"
#include <SDL3/SDL.h>
#include <algorithm>

namespace th17::sdl::physical_input {
struct Key {
    const char* code;
    const char* sdl;
    u32 scan, vk;
    bool hosted;
    SDL_Scancode native = SDL_SCANCODE_UNKNOWN;
};
#include "../../../portable/input/KeyboardMap.inc"

inline void sample_keyboard(bool (&keys)[256], bool host_owns_keyboard) {
    const auto* physical = SDL_GetKeyboardState(nullptr);
    for (const auto& key : keyboard_map) {
        if (!key.hosted && (host_owns_keyboard || key.native == SDL_SCANCODE_UNKNOWN || !physical[key.native])) continue;
        if (key.vk < 256) keys[key.vk] = true;
        if (key.vk >= 160 && key.vk <= 165) keys[16 + (key.vk - 160) / 2] = true;
        if (key.scan == 28 || key.scan == 156) keys[13] = true;
    }
}

inline u32 sample_controller(SDL_Joystick* controller, const TitleControllerSettings& settings, u32& buttons) {
    buttons = 0;
    if (!controller) return 0;
    for (int i = 0; i < std::min(32, SDL_GetNumJoystickButtons(controller)); ++i)
        if (SDL_GetJoystickButton(controller, i)) buttons |= 1u << i;

    constexpr u32 actions[] = {1, 2, 8, 0x100};
    u32 keys = 0;
    for (unsigned i = 0; i < 4; ++i) {
        const i32 binding = settings.values[i];
        if (binding >= 0 && (buttons & (1u << (u32(binding) & 31)))) keys |= actions[i];
    }
    const int axes = SDL_GetNumJoystickAxes(controller);
    const int x = axes > 0 ? SDL_GetJoystickAxis(controller, 0) : 0;
    const int y = axes > 1 ? SDL_GetJoystickAxis(controller, 1) : 0;
    const int hat = SDL_GetNumJoystickHats(controller) > 0 ? SDL_GetJoystickHat(controller, 0) : 0;
    if (x < -16384 || (hat & SDL_HAT_LEFT)) keys |= 0x40;
    if (x >  16384 || (hat & SDL_HAT_RIGHT)) keys |= 0x80;
    if (y < -16384 || (hat & SDL_HAT_UP)) keys |= 0x10;
    if (y >  16384 || (hat & SDL_HAT_DOWN)) keys |= 0x20;
    return keys;
}
}
