#pragma once

#include <SDL3/SDL_error.h>
#include <SDL3/SDL_video.h>
#ifdef __EMSCRIPTEN__
#include <emscripten/html5_webgl.h>
#endif

namespace eagler::presentation {

inline bool SwapSdlWindow(SDL_Window* window)
{
    if (!SDL_GL_SwapWindow(window)) return false;
#ifdef __EMSCRIPTEN__
    // SDL can report success before the browser delivers webglcontextlost.
    // The SDK reports a missing handle as lost too, even without a WebGL context.
    const auto context = emscripten_webgl_get_current_context();
    if (context && emscripten_is_webgl_context_lost(context))
        return SDL_SetError("WebGL context lost");
#endif
    return true;
}

} // namespace eagler::presentation
