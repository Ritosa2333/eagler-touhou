#pragma once

#include <SDL3/SDL_timer.h>
#include <SDL3/SDL_video.h>

#include <algorithm>
#include <cmath>

namespace eagler::presentation {

inline constexpr char swapPacingProperty[]="eagler.presentation.swap_paced";
inline bool SwapPacesFrames(SDL_Window* window) {
    return window&&SDL_GetBooleanProperty(SDL_GetWindowProperties(window),swapPacingProperty,false);
}

class SdlPresentationPacer
{
public:
    SdlPresentationPacer(SDL_Window* window, bool limitTo60):window_(window)
    {
        const auto* display = limitTo60 ? nullptr : SDL_GetCurrentDisplayMode(SDL_GetDisplayForWindow(window));
        const float rate = display && display->refresh_rate > 60.0f
            ? std::min(display->refresh_rate, 240.0f) : 60.0f;
        interval_ = static_cast<Uint64>(std::ceil(double(SDL_NS_PER_SECOND) / rate));
    }

    void Wait()
    {
        if(SwapPacesFrames(window_)){next_=0;return;}
        const auto now = SDL_GetTicksNS();
        if (now < next_) SDL_DelayPrecise(next_ - now);
        next_ = SDL_GetTicksNS() + interval_;
    }

private:
    SDL_Window* window_;
    Uint64 interval_;
    Uint64 next_ = 0;
};

} // namespace eagler::presentation
