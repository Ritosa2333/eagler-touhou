#pragma once

using HWND = SDL_Window*;
using LONG = int;
struct RECT { int left, top, right, bottom; };
enum { GWL_STYLE, WS_CAPTION = 1, WS_THICKFRAME = 2, WS_MINIMIZEBOX = 4, WS_MAXIMIZEBOX = 8,
       WS_SYSMENU = 16, WS_POPUP = 32, WS_VISIBLE = 64 };
enum { SWP_FRAMECHANGED = 1, SWP_NOMOVE = 2, SWP_NOSIZE = 4, SWP_NOZORDER = 8, SWP_NOACTIVATE = 16, SWP_SHOWWINDOW = 32 };
constexpr auto HWND_TOP = nullptr;

unsigned lastError;
void SetLastError(unsigned error) { lastError = error; }
unsigned GetLastError() { return lastError; }
LONG GetWindowLong(HWND window, int) { return window->style; }
LONG SetWindowLong(HWND window, int, LONG style) {
    const auto previous = window->style;
    window->style = style;
    window->frameReady = !(style & WS_CAPTION);
    return previous;
}
bool GetWindowRect(HWND window, RECT* rect) {
    const auto& r = window->outer;
    *rect = {r.x, r.y, r.x + r.w, r.y + r.h};
    return true;
}
bool GetClientRect(HWND window, RECT* rect) {
    *rect = {0, 0, window->w, window->h};
    return true;
}
bool SetWindowPos(HWND window, HWND, int x, int y, int w, int h, unsigned flags) {
    if (!(flags & SWP_NOACTIVATE)) return false;
    if (flags & SWP_NOSIZE) {
        window->framePending = flags & SWP_FRAMECHANGED;
        return true;
    }
    if (window->rejectPin) return false;
    window->outer = {x, y, w, h};
    return true;
}
