#pragma once

#include <SDL3/SDL.h>
#include <string_view>

namespace eagler::input {

// KeyboardMap.inc keeps DOM keypad names. Resolve only the SDL source here.
// Each game still decides what the original scan code and virtual key mean.
inline SDL_Scancode SdlScancodeFromName(const char* name) {
#ifndef __EMSCRIPTEN__
    std::string_view key(name);
    if (key.compare(0, 6, "Numpad") == 0) {
        key.remove_prefix(6);
        if (key == "0") return SDL_SCANCODE_KP_0;
        if (key.size() == 1 && key.front() >= '1' && key.front() <= '9')
            return static_cast<SDL_Scancode>(SDL_SCANCODE_KP_1 + (key.front() - '1'));
        if (key == "Enter") return SDL_SCANCODE_KP_ENTER;
        if (key == "Add") return SDL_SCANCODE_KP_PLUS;
        if (key == "Subtract") return SDL_SCANCODE_KP_MINUS;
        if (key == "Multiply") return SDL_SCANCODE_KP_MULTIPLY;
        if (key == "Divide") return SDL_SCANCODE_KP_DIVIDE;
        if (key == "Decimal") return SDL_SCANCODE_KP_PERIOD;
    }
#endif
    return SDL_GetScancodeFromName(name);
}

} // namespace eagler::input
