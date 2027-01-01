#pragma once
#include <optional>

struct SDL_Rect { int x, y, w, h; };
struct SDL_DisplayMode { int w, h; };
using SDL_WindowID = unsigned;
struct SDL_Window {
    SDL_WindowID id = 1;
    SDL_Rect outer{-656, -519, 656, 519};
    int w = 640, h = 480;
    unsigned flags = 0, style = 0;
    bool handle = true, frameReady = true, framePending = false;
    std::optional<bool> pendingMode;
    const char* syncError = nullptr;
    bool deferMode = false, timeout = false;
    unsigned syncs = 0;
    bool rejectPosition = false, rejectPin = false, rejectMode = false;
};

constexpr auto SDL_WINDOW_FULLSCREEN = 1;
constexpr auto SDL_WINDOW_RESIZABLE = 2;
const char* driver = "x11";
const char* error = "";
bool SDL_ClearError() { error = ""; return true; }
const char* SDL_GetError() { return error; }
bool SDL_SetError(const char* message) { error = message; return false; }
const char* SDL_GetCurrentVideoDriver() { return driver; }
SDL_WindowID SDL_GetWindowID(SDL_Window* window) { return window->id; }
bool SDL_GetWindowSize(SDL_Window* window, int* w, int* h) {
    *w = window->w;
    *h = window->h;
    return true;
}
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
void applyMode(SDL_Window* window, bool enabled) {
    if (enabled) window->flags |= SDL_WINDOW_FULLSCREEN;
    else window->flags &= ~SDL_WINDOW_FULLSCREEN;
}
bool SDL_SyncWindow(SDL_Window* window) {
    ++window->syncs;
    if (window->timeout) {
        if (window->syncError) SDL_SetError(window->syncError);
        return false;
    }
    if (window->pendingMode) {
        applyMode(window, *window->pendingMode);
        window->pendingMode.reset();
    }
    if (window->framePending) window->frameReady = true;
    window->framePending = false;
    return true;
}
unsigned SDL_GetWindowFlags(SDL_Window* window) { return window->flags; }
bool SDL_SetWindowFullscreen(SDL_Window* window, bool enabled) {
    if (window->rejectMode) return false;
    if (window->deferMode) window->pendingMode = enabled;
    else applyMode(window, enabled);
    return true;
}
