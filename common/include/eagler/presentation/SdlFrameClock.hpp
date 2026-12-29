#pragma once

#include <SDL3/SDL_timer.h>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#else
#include <SDL3/SDL_video.h>
#endif

namespace eagler::presentation {

// SDL builds that fall back to gettimeofday on Web inherit the coarse wall
// clock. Use the browser's monotonic timer for elapsed-time calculations.
inline Uint64 FrameCounter() noexcept
{
#ifdef __EMSCRIPTEN__
    return static_cast<Uint64>(emscripten_get_now() * 1000.0);
#else
    return SDL_GetPerformanceCounter();
#endif
}

inline Uint64 FrameCounterFrequency() noexcept
{
#ifdef __EMSCRIPTEN__
    return 1'000'000;
#else
    return SDL_GetPerformanceFrequency();
#endif
}

inline double FrameTimeSeconds() noexcept
{
    return static_cast<double>(FrameCounter()) / static_cast<double>(FrameCounterFrequency());
}

#ifndef __EMSCRIPTEN__
inline double DisplayRefreshHz(SDL_Window* window) noexcept
{
    const SDL_DisplayID display = SDL_GetDisplayForWindow(window);
    const SDL_DisplayMode* mode = display ? SDL_GetCurrentDisplayMode(display) : nullptr;
    const double hz = mode ? mode->refresh_rate : 0.0;
    return hz >= 30.0 && hz <= 1000.0 ? hz : 60.0;
}

// A callback can skip the swap or return early from it. In either case,
// keep polling at display cadence and count time already spent on the frame.
inline void WaitForDisplayRefresh(SDL_Window* window, Uint64 startNs) noexcept
{
    const auto period = static_cast<Uint64>(1.e9 / DisplayRefreshHz(window));
    const Uint64 elapsed = SDL_GetTicksNS() - startNs;
    if (elapsed < period) SDL_DelayPrecise(period - elapsed);
}
#endif

}
