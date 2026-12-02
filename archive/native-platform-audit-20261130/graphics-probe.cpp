#include <SDL3/SDL.h>
#include <eagler/presentation/SdlSwapInterval.hpp>
#include <cstdio>

int main() {
    if (!SDL_Init(SDL_INIT_VIDEO)) return 1;
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK, SDL_GL_CONTEXT_PROFILE_ES);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION, 3);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION, 0);
    SDL_Window* window = SDL_CreateWindow("SDL platform probe", 640, 480, SDL_WINDOW_OPENGL);
    SDL_GLContext context = window ? SDL_GL_CreateContext(window) : nullptr;
    if (!context) {
        std::fprintf(stderr, "%s\n", SDL_GetError());
        return 1;
    }
    using GetString = const unsigned char* (*)(unsigned);
    const auto get = reinterpret_cast<GetString>(SDL_GL_GetProcAddress("glGetString"));
    if (get) {
        std::printf("vendor=%s\nrenderer=%s\nversion=%s\n", get(0x1F00), get(0x1F01), get(0x1F02));
    }
    const auto display = SDL_EGL_GetCurrentDisplay();
    const auto config = SDL_EGL_GetCurrentConfig();
    const auto surface = SDL_EGL_GetWindowSurface(window);
    std::printf("eglDisplay=%d\neglConfig=%d\neglWindowSurface=%d\n", !!display, !!config, !!surface);
    if (display && config) {
        using GetAttribute = unsigned (*)(SDL_EGLDisplay, SDL_EGLConfig, SDL_EGLint, SDL_EGLint*);
        const auto attribute = reinterpret_cast<GetAttribute>(SDL_EGL_GetProcAddress("eglGetConfigAttrib"));
        SDL_EGLint minimum = -1;
        if (attribute && attribute(display, config, 0x303B, &minimum))
            std::printf("eglMinimumSwapInterval=%d\n", minimum);
    }
    const bool disabled = eagler::presentation::DisableSwapSynchronization();
    std::printf("disabled=%d\n", disabled);
    if (!disabled) std::fprintf(stderr, "%s\n", SDL_GetError());
    SDL_GL_DestroyContext(context);
    SDL_DestroyWindow(window);
    SDL_Quit();
    return disabled ? 0 : 1;
}
