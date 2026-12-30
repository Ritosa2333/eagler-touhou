#pragma once

#include <SDL3/SDL.h>

namespace eagler::input {

// A lookup through SDL_GetWindowFromEvent loses the ID after window destruction.
// Check the queued ID before dispatching to any gameplay or overlay handler.
inline SDL_WindowID InputWindowID(const SDL_Event& event) {
    if (event.type >= SDL_EVENT_WINDOW_FIRST && event.type <= SDL_EVENT_WINDOW_LAST)
        return event.window.windowID;
    switch (event.type) {
    case SDL_EVENT_KEY_DOWN:
    case SDL_EVENT_KEY_UP: return event.key.windowID;
    case SDL_EVENT_TEXT_INPUT: return event.text.windowID;
    case SDL_EVENT_TEXT_EDITING: return event.edit.windowID;
    case SDL_EVENT_MOUSE_MOTION: return event.motion.windowID;
    case SDL_EVENT_MOUSE_BUTTON_DOWN:
    case SDL_EVENT_MOUSE_BUTTON_UP: return event.button.windowID;
    case SDL_EVENT_MOUSE_WHEEL: return event.wheel.windowID;
    case SDL_EVENT_FINGER_DOWN:
    case SDL_EVENT_FINGER_UP:
    case SDL_EVENT_FINGER_CANCELED:
    case SDL_EVENT_FINGER_MOTION: return event.tfinger.windowID;
    default: return 0;
    }
}

inline bool CancelsPointerInput(const SDL_Event& event) {
    return event.type == SDL_EVENT_FINGER_CANCELED || event.type == SDL_EVENT_WINDOW_FOCUS_LOST ||
           event.type == SDL_EVENT_WILL_ENTER_BACKGROUND;
}

// SDL keyboard and gamepad state is process-wide. Filtering events alone
// cannot prevent another window's held controls from reaching this game.
inline bool GameWindowCanSampleInput() {
    if (!SDL_WasInit(SDL_INIT_VIDEO)) return true;
    const auto* window = SDL_GL_GetCurrentWindow();
    return !window || SDL_GetKeyboardFocus() == window;
}

inline bool GameWindowHasFocus() {
    return SDL_GetKeyboardFocus() && GameWindowCanSampleInput();
}

// Practice shortcuts and text fields use the physical keys, before remapping.
inline const bool* GameWindowKeyboardState(int* count = nullptr) {
#ifndef __EMSCRIPTEN__
    if (!GameWindowCanSampleInput()) {
        if (count) *count = 0;
        return nullptr;
    }
#endif
    return SDL_GetKeyboardState(count);
}

inline void ResetGameKeyboard() {
#ifndef __EMSCRIPTEN__
    // By the time a focus-lost event is dispatched, SDL may already have
    // processed key presses in the newly focused window.
    if (SDL_GetKeyboardFocus() && !GameWindowCanSampleInput()) return;
#endif
    SDL_ResetKeyboard();
}

// SDL can deliver a queued focus loss after focus and fresh physical
// keys have returned. The host still drops its own pending input.
inline void ResetGameKeyboardOnFocusLoss() {
#ifndef __EMSCRIPTEN__
    if (GameWindowHasFocus()) return;
#endif
    ResetGameKeyboard();
}

inline bool IsGameWindowEvent(const SDL_Event& event) {
    const auto id = InputWindowID(event);
    if (!id) return true; // Global lifecycle, controllers and unscoped input.
    auto* window = SDL_GL_GetCurrentWindow();
    return window && SDL_GetWindowID(window) == id;
}

} // namespace eagler::input
