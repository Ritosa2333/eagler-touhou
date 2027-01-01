#include <SDL3/SDL.h>

// Keep SDL's own swap for the healthy and WebGL-loss cases.
static bool fail_next;
extern "C" __attribute__((export_name("fixture_fail_swap"))) void fixture_fail_swap() {
    fail_next = true;
}

extern "C" bool __real_SDL_GL_SwapWindow(SDL_Window*);
extern "C" bool __wrap_SDL_GL_SwapWindow(SDL_Window* window) {
    if (!fail_next) return __real_SDL_GL_SwapWindow(window);
    fail_next = false;
    return SDL_SetError("Injected SDL swap failure");
}
