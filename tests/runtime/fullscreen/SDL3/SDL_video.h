#pragma once

struct SDL_Rect { int x, y, w, h; };
struct SDL_DisplayMode { int w, h; };
struct SDL_Window {
    SDL_Rect outer{-656, -519, 656, 519};
    int w = 640, h = 480;
    unsigned flags = 0, style = 0;
    bool handle = true, frameReady = true, framePending = false;
    bool rejectPosition = false, rejectPin = false, rejectMode = false;
};

constexpr auto SDL_WINDOW_FULLSCREEN = 1;
constexpr auto SDL_PROP_WINDOW_WIN32_HWND_POINTER = "hwnd";
SDL_DisplayMode desktop{2560, 1440};
SDL_Rect monitor{-2560, -1600, 2560, 1600};
bool haveBounds = true;

auto SDL_GetWindowProperties(SDL_Window* window) { return window; }
void* SDL_GetPointerProperty(SDL_Window* window, const char*, void*) { return window->handle ? window : nullptr; }
unsigned SDL_GetDisplayForWindow(SDL_Window*) { return 1; }
bool SDL_GetDisplayBounds(unsigned, SDL_Rect* bounds) {
    *bounds = monitor;
    return haveBounds;
}
auto SDL_GetDesktopDisplayMode(unsigned) { return desktop.w ? &desktop : nullptr; }
bool SDL_SetWindowSize(SDL_Window* window, int w, int h) {
    if (!window->frameReady) return false;
    window->w = w;
    window->h = h;
    return true;
}
bool SDL_SetWindowPosition(SDL_Window* window, int x, int y) {
    if (window->rejectPosition) {
        window->rejectPosition = false;
        return false;
    }
    window->outer = {x, y, window->w, window->h};
    return true;
}
bool SDL_SyncWindow(SDL_Window* window) {
    if (window->framePending) window->frameReady = true;
    window->framePending = false;
    return true;
}
unsigned SDL_GetWindowFlags(SDL_Window* window) { return window->flags; }
bool SDL_SetWindowFullscreen(SDL_Window* window, bool enabled) {
    if (window->rejectMode) return false;
    window->flags = enabled ? SDL_WINDOW_FULLSCREEN : 0;
    return true;
}
