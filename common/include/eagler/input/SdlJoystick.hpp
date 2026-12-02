#pragma once

#include <SDL3/SDL_joystick.h>
#include <algorithm>
#include <array>
#include <cstdint>

namespace eagler::input {
inline std::uint32_t SampleJoystick(SDL_Joystick* joystick,
                                  const std::array<std::int16_t, 5>& bindings,
                                  std::uint32_t& buttons) {
    buttons = 0;
    if (!joystick) return 0;
    const int count = std::min(32, SDL_GetNumJoystickButtons(joystick));
    for (int i = 0; i < count; ++i)
        if (SDL_GetJoystickButton(joystick, i)) buttons |= 1u << i;

    // th13's binding order: Shot, Special, Trance, Slow, Pause.
    constexpr std::uint32_t actions[] = {0x1, 0x2, 0x800, 0x8, 0x100};
    std::uint32_t keys = 0;
    for (std::size_t i = 0; i < bindings.size(); ++i) {
        const auto button = bindings[i];
        if (button >= 0 && button < 32 && (buttons & (1u << button))) keys |= actions[i];
    }
    const int axes = SDL_GetNumJoystickAxes(joystick);
    const auto x = axes > 0 ? SDL_GetJoystickAxis(joystick, 0) : 0;
    const auto y = axes > 1 ? SDL_GetJoystickAxis(joystick, 1) : 0;
    const auto hat = SDL_GetNumJoystickHats(joystick) > 0 ? SDL_GetJoystickHat(joystick, 0) : 0;
    if (x < -16384 || (hat & SDL_HAT_LEFT)) keys |= 0x40;
    if (x > 16384 || (hat & SDL_HAT_RIGHT)) keys |= 0x80;
    if (y < -16384 || (hat & SDL_HAT_UP)) keys |= 0x10;
    if (y > 16384 || (hat & SDL_HAT_DOWN)) keys |= 0x20;
    return keys;
}
} // namespace eagler::input
