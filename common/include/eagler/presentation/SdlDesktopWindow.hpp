#pragma once

#include <SDL3/SDL_events.h>
#include <SDL3/SDL_log.h>
#include <SDL3/SDL_video.h>

namespace eagler::presentation {

inline bool HandleFullscreenShortcut(const SDL_Event& event)
{
    if (event.type != SDL_EVENT_KEY_DOWN || event.key.key != SDLK_RETURN ||
        !(event.key.mod & SDL_KMOD_ALT)) return false;
    if (event.key.repeat) return true;
    auto* window = SDL_GL_GetCurrentWindow();
    if (!window) return false;
    const bool fullscreen = SDL_GetWindowFlags(window) & SDL_WINDOW_FULLSCREEN;
    if (!SDL_SetWindowFullscreen(window, !fullscreen))
        SDL_LogWarn(SDL_LOG_CATEGORY_VIDEO, "Cannot toggle fullscreen: %s", SDL_GetError());
    return true;
}

} // namespace eagler::presentation
