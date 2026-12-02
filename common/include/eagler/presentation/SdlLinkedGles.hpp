#pragma once

#include <SDL3/SDL_hints.h>

namespace eagler::presentation {

// A linked GLES library must own the context instead of WGL's ES profile.
inline bool SelectLinkedGlesDriver() {
    return SDL_SetHintWithPriority(SDL_HINT_OPENGL_ES_DRIVER, "1", SDL_HINT_OVERRIDE);
}

} // namespace eagler::presentation
