#pragma once

#include <SDL3/SDL_error.h>
#include <SDL3/SDL_log.h>
#include <SDL3/SDL_video.h>
#include <eagler/presentation/SdlPresentationPacer.hpp>

namespace eagler::presentation {

// GLX 只能经扩展设交换间隔；X11 软件渲染的客户端一个都没有，SDL 读回的默认值即 0
inline bool GlxLacksSwapIntervalControl(SDL_Window *window)
{
    const auto properties = SDL_GetWindowProperties(window);
    const auto display = SDL_GetPointerProperty(properties, SDL_PROP_WINDOW_X11_DISPLAY_POINTER, NULL);
    if (!display || SDL_EGL_GetWindowSurface(window)) return false;
    using QueryExtensions = const char *(*)(void *, int);
    const auto query = reinterpret_cast<QueryExtensions>(SDL_GL_GetProcAddress("glXQueryExtensionsString"));
    const char *extensions =
        query ? query(display, SDL_GetNumberProperty(properties, SDL_PROP_WINDOW_X11_SCREEN_NUMBER, 0)) : NULL;
    if (!extensions) return false;
    return !SDL_strstr(extensions, "GLX_EXT_swap_control") && !SDL_strstr(extensions, "GLX_MESA_swap_control") &&
           !SDL_strstr(extensions, "GLX_SGI_swap_control");
}

inline bool SetVerifiedSwapInterval(SDL_Window *window, int requested)
{
    if (!SDL_GL_SetSwapInterval(requested)) {
        if (!GlxLacksSwapIntervalControl(window)) return false;
        SDL_Log("GLX exposes no swap interval control; leaving the default");
    }

    int interval = 0;
    if (!SDL_GL_GetSwapInterval(&interval)) return false;
    if (interval != requested && !(interval == 0 && GlxLacksSwapIntervalControl(window)))
        return SDL_SetError("Expected GL swap interval %d, got %d", requested, interval);
    bool eglSurface = SDL_EGL_GetWindowSurface(window) != NULL;
#ifdef __ANDROID__
    // Android publishes its EGL surface as a property, with no GL_GetEGLSurface hook.
    eglSurface = SDL_GetPointerProperty(SDL_GetWindowProperties(window), SDL_PROP_WINDOW_ANDROID_SURFACE_POINTER, NULL) != NULL;
#endif
    if (requested == 0 && eglSurface) {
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

    if (!SDL_SetBooleanProperty(SDL_GetWindowProperties(window), swapPacingProperty, interval != 0)) return false;
    SDL_Log("SDL GL swap interval: %d", interval);
    return true;
}

inline bool ConfigureSwapSynchronization([[maybe_unused]] bool disableVsync = false)
{
    SDL_Window *window = SDL_GL_GetCurrentWindow();
#ifdef _WIN32
    return SetVerifiedSwapInterval(window, 0);
#elif defined(__ANDROID__)
    if (disableVsync) {
        if (SetVerifiedSwapInterval(window, 0)) return true;
        // Some Android EGL configs require synchronization even when SDL accepts zero.
        SDL_LogWarn(SDL_LOG_CATEGORY_APPLICATION, "Cannot disable VSync, retrying with interval 1: %s", SDL_GetError());
        SDL_ClearError();
    }
    return SetVerifiedSwapInterval(window, 1);
#else
    return SetVerifiedSwapInterval(window, disableVsync ? 0 : 1);
#endif
}

} // namespace eagler::presentation
