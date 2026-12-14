#pragma once

#include <SDL3/SDL_joystick.h>
#include <algorithm>
#include <eagler/input/JoystickLayout.hpp>

namespace eagler::input {
template<std::size_t N>
inline std::uint32_t SampleJoystick(SDL_Joystick* joystick,
                                  const std::array<std::int16_t, N>& bindings,
                                  const JoystickLayout<N>& layout,
                                  std::uint32_t& buttons) {
    buttons = 0;
    if (!joystick) return 0;
    const int count = std::min(32, SDL_GetNumJoystickButtons(joystick));
    for (int i = 0; i < count; ++i)
        if (SDL_GetJoystickButton(joystick, i)) buttons |= 1u << i;

    std::uint32_t keys = 0;
    for (std::size_t i = 0; i < bindings.size(); ++i) {
        const auto button = bindings[i];
        if (button >= 0 && button < 32 && (buttons & (1u << button))) keys |= layout.actions[i];
    }
    const int axes = SDL_GetNumJoystickAxes(joystick);
    const auto x = axes > 0 ? SDL_GetJoystickAxis(joystick, 0) : 0;
    const auto y = axes > 1 ? SDL_GetJoystickAxis(joystick, 1) : 0;
    const auto hat = SDL_GetNumJoystickHats(joystick) > 0 ? SDL_GetJoystickHat(joystick, 0) : 0;
    if (x < -16384 || (hat & SDL_HAT_LEFT)) keys |= layout.left;
    if (x > 16384 || (hat & SDL_HAT_RIGHT)) keys |= layout.right;
    if (y < -16384 || (hat & SDL_HAT_UP)) keys |= layout.up;
    if (y > 16384 || (hat & SDL_HAT_DOWN)) keys |= layout.down;
    return keys;
}
} // namespace eagler::input
