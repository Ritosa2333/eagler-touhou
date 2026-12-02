#pragma once

#include <SDL3/SDL_error.h>
#include <SDL3/SDL_log.h>
#include <SDL3/SDL_video.h>

namespace eagler::presentation {

inline bool DisableSwapSynchronization()
{
    if (!SDL_GL_SetSwapInterval(0)) return false;

    int interval = 0;
    if (!SDL_GL_GetSwapInterval(&interval)) return false;
    if (interval != 0) return SDL_SetError("Expected GL swap interval 0, got %d", interval);

    if (SDL_EGL_GetWindowSurface(SDL_GL_GetCurrentWindow())) {
        // SDL reads back the requested EGL interval. EGL can clamp it to the config's minimum.
#ifdef _WIN32
        using GetConfigAttrib = unsigned int (__stdcall *)(SDL_EGLDisplay, SDL_EGLConfig, SDL_EGLint, SDL_EGLint*);
#else
        using GetConfigAttrib = unsigned int (*)(SDL_EGLDisplay, SDL_EGLConfig, SDL_EGLint, SDL_EGLint*);
#endif
        constexpr SDL_EGLint minSwapInterval = 0x303B;  // EGL_MIN_SWAP_INTERVAL
        const auto getConfigAttrib = reinterpret_cast<GetConfigAttrib>(SDL_EGL_GetProcAddress("eglGetConfigAttrib"));
        const auto display = SDL_EGL_GetCurrentDisplay();
        const auto config = SDL_EGL_GetCurrentConfig();
        SDL_EGLint minimum = 0;
        if (!getConfigAttrib || !display || !config || !getConfigAttrib(display, config, minSwapInterval, &minimum))
            return SDL_SetError("Could not verify EGL minimum swap interval");
        if (minimum > 0) return SDL_SetError("EGL minimum swap interval is %d, expected 0", minimum);
        SDL_Log("EGL minimum swap interval: %d", minimum);
    } else {
        SDL_ClearError();
    }

    SDL_Log("SDL GL swap interval: %d", interval);
    return true;
}

} // namespace eagler::presentation
