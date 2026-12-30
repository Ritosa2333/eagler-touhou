#pragma once

#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/presentation/SdlFullscreen.hpp>

namespace eagler::input {

// Call after selecting the game window and before remapping gameplay keys.
// Consume the whole shortcut, but toggle only on the initial key press.
inline bool HandleFullscreenEvent(presentation::SdlFullscreen& mode, SDL_Window* window, const SDL_Event& event) {
    if (event.type == SDL_EVENT_WINDOW_MOVED || event.type == SDL_EVENT_WINDOW_RESIZED)
        mode.Remember(window);
    if (!Keyboard().FullscreenShortcut(event)) return false;
    if (event.type == SDL_EVENT_KEY_DOWN && !event.key.repeat &&
        mode.Toggle(window) == presentation::SdlFullscreen::Change::Failed)
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "Cannot toggle fullscreen: %s", SDL_GetError());
    return true;
}

}
