#pragma once

#include <SDL3/SDL_video.h>
#ifdef _WIN32
#include <optional>
#include <windows.h>
#else
#include <cstring>
#endif

namespace eagler::presentation {

class SdlFullscreen {
public:
    enum class Change { Failed, Entered, Restored };

    // A timeout may leave SDL's previous error in place. Keep any new
    // backend diagnostic, even on the intermediate waits during restoration.
    static bool Sync(SDL_Window* window, bool previous = false) {
        SDL_ClearError();
        if (SDL_SyncWindow(window)) return true;
        if (!*SDL_GetError()) SDL_SetError(previous ? "Timed out waiting for previous fullscreen change"
                                                  : "Timed out waiting for fullscreen change");
        return false;
    }

    bool IsFullscreen(SDL_Window* window) const {
#ifdef _WIN32
        return window && phase_ == Phase::Borderless;
#else
        return window && (SDL_GetWindowFlags(window) & SDL_WINDOW_FULLSCREEN);
#endif
    }

    void Remember([[maybe_unused]] SDL_Window* window) {
#ifdef _WIN32
        if (!window || phase_ != Phase::Windowed) return;
        const auto hwnd = Handle(window);
        if (!hwnd) return;

        // A driver can strip the caption before the Alt+Enter event reaches SDL.
        const LONG style = GetWindowLong(hwnd, GWL_STYLE);
        RECT outer, client;
        if (!(style & WS_CAPTION) || !GetWindowRect(hwnd, &outer) || !GetClientRect(hwnd, &client) ||
            outer.right <= outer.left || outer.bottom <= outer.top ||
            client.right <= client.left || client.bottom <= client.top) return;
        saved_ = Placement{outer, style, client.right - client.left, client.bottom - client.top};
#endif
    }

    Change Toggle(SDL_Window* window) {
        if (!window) return Change::Failed;
#ifdef _WIN32
        const auto hwnd = Handle(window);
        if (!hwnd) return Change::Failed;
        if (phase_ != Phase::Windowed) return Restore(window, hwnd);
        // Move and resize events can lag the shortcut. Remember keeps the
        // last valid placement if the driver has already hidden the caption.
        Remember(window);
        if (!saved_) return Change::Failed;

        const auto display = SDL_GetDisplayForWindow(window);
        SDL_Rect bounds;
        if (!display || !SDL_GetDisplayBounds(display, &bounds)) return Change::Failed;
        // A remote desktop may expose a smaller visible mode than the monitor bounds.
        const auto* mode = SDL_GetDesktopDisplayMode(display);
        const int width = mode && mode->w > 0 ? mode->w : bounds.w;
        const int height = mode && mode->h > 0 ? mode->h : bounds.h;
        if (width <= 0 || height <= 0) return Change::Failed;

        // An SDL fullscreen transition can undo the resize later on remote EGL displays.
        const LONG decorations = WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU;
        if (!SetStyle(hwnd, (saved_->style & ~decorations) | static_cast<LONG>(WS_POPUP))) return Change::Failed;
        phase_ = Phase::Borderless;
        if (!SDL_SetWindowSize(window, width, height) || !SDL_SetWindowPosition(window, bounds.x, bounds.y)) {
            Restore(window, hwnd);
            return Change::Failed;
        }
        return Change::Entered;
#else
        const auto* driver = SDL_GetCurrentVideoDriver();
        const SDL_WindowID x11 = driver && std::strcmp(driver, "x11") == 0 ? SDL_GetWindowID(window) : 0;

        // A second shortcut can be queued before X11 reports the first change.
        // Only wait for an outstanding request on this window. After a timeout
        // the next press starts from SDL's actual state again.
        const bool pending = x11 && x11 == pendingWindow_ && IsFullscreen(window) != pendingFullscreen_;
        pendingWindow_ = 0;
        if (pending && !Sync(window, true)) return Change::Failed;

        const bool fullscreen = IsFullscreen(window);
        if (!fullscreen) {
            fixedWindow_ = 0;
            if (x11 && !(SDL_GetWindowFlags(window) & SDL_WINDOW_RESIZABLE) &&
                SDL_GetWindowSize(window, &width_, &height_))
                fixedWindow_ = x11;
        }
        if (!SDL_SetWindowFullscreen(window, !fullscreen)) return Change::Failed;
        // Some X11 window managers leave fixed-size hints at the monitor
        // dimensions after clearing fullscreen. Reassert the old client size.
        const bool restoringFixed = fullscreen && x11 && fixedWindow_ == x11;
        if (restoringFixed) fixedWindow_ = 0;
        if (restoringFixed && !(SDL_GetWindowFlags(window) & SDL_WINDOW_RESIZABLE)) {
            int width, height;
            if (!Sync(window) || !SDL_GetWindowSize(window, &width, &height)) return Change::Failed;
            if ((width != width_ || height != height_) && !SDL_SetWindowSize(window, width_, height_))
                return Change::Failed;
        } else if (x11 && IsFullscreen(window) == fullscreen) {
            pendingWindow_ = x11;
            pendingFullscreen_ = !fullscreen;
        }
        return fullscreen ? Change::Restored : Change::Entered;
#endif
    }

private:
#ifdef _WIN32
    struct Placement {
        RECT outer;
        LONG style, clientWidth, clientHeight;
    };

    std::optional<Placement> saved_;
    enum class Phase { Windowed, Borderless, Restoring };
    Phase phase_ = Phase::Windowed;

    static HWND Handle(SDL_Window* window) {
        return static_cast<HWND>(SDL_GetPointerProperty(SDL_GetWindowProperties(window),
                                                       SDL_PROP_WINDOW_WIN32_HWND_POINTER, nullptr));
    }

    static bool SetStyle(HWND hwnd, LONG style) {
        SetLastError(0);
        return SetWindowLong(hwnd, GWL_STYLE, style) != 0 || GetLastError() == 0;
    }

    Change Restore(SDL_Window* window, HWND hwnd) {
        const auto& saved = *saved_;
        const auto& r = saved.outer;
        if (!SetStyle(hwnd, saved.style)) return Change::Failed;
        // Ignore capture events until the entire restore succeeds, including a retry.
        phase_ = Phase::Restoring;
        if (!SetWindowPos(hwnd, nullptr, 0, 0, 0, 0,
                          SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE) ||
            !Sync(window)) return Change::Failed;

        // The caption changes the client size. SDL positions the client, so pin the outer rect last.
        if (!SDL_SetWindowSize(window, saved.clientWidth, saved.clientHeight) ||
            !SDL_SetWindowPosition(window, r.left, r.top) || !Sync(window)) return Change::Failed;
        if (!SetWindowPos(hwnd, HWND_TOP, r.left, r.top, r.right - r.left, r.bottom - r.top,
                          SWP_FRAMECHANGED | SWP_NOACTIVATE | SWP_SHOWWINDOW) ||
            !Sync(window)) return Change::Failed;

        phase_ = Phase::Windowed;
        return Change::Restored;
    }
#else
    SDL_WindowID pendingWindow_ = 0;
    bool pendingFullscreen_ = false;
    SDL_WindowID fixedWindow_ = 0;
    int width_ = 0, height_ = 0;
#endif
};

}
