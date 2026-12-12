#pragma once

#include <SDL3/SDL.h>

namespace eagler::overlay::detail {
// Non-owning identity. SDL can recycle a window address after destruction,
// and the GL context can change while the window survives.
class SdlWindowContext {
    SDL_WindowID id = 0;
    SDL_GLContext gl = nullptr;

public:
    SDL_Window* Window() const { return id ? SDL_GetWindowFromID(id) : nullptr; }

    bool Bind(SDL_Window* window) {
        if (!window || window != SDL_GL_GetCurrentWindow()) return false;
        id = SDL_GetWindowID(window);
        gl = SDL_GL_GetCurrentContext();
        return id && gl;
    }

    bool Current() const {
        auto* window = Window();
        return window && gl && gl == SDL_GL_GetCurrentContext() && window == SDL_GL_GetCurrentWindow();
    }
};
}
