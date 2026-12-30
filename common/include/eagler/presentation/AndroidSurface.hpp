#pragma once

#include <SDL3/SDL_events.h>
#include <SDL3/SDL_video.h>

#include <atomic>
#include <string>
#include <string_view>

namespace eagler::presentation {
namespace android_surface {

// A loading step may pump SDL before the outer lifecycle handler runs.
// Leave failure events in the queue for the handler to process.
inline bool CanSubmitAndroidFrame(bool hasContext)
{
    return hasContext && !SDL_HasEvent(SDL_EVENT_RENDER_DEVICE_RESET) &&
           !SDL_HasEvent(SDL_EVENT_RENDER_DEVICE_LOST);
}

inline bool IsAndroidSurfaceLoss(std::string_view error)
{
    return error.find("eglSwapBuffers failed") != std::string_view::npos &&
           error.find("EGL_BAD_SURFACE") != std::string_view::npos;
}

// Only accept lifecycle events delivered during recovery. An old foreground
// event in the game's queue says nothing about the failed swap.
class AndroidSurfaceTransition final {
public:
    void Record(Uint32 type)
    {
        if (type == SDL_EVENT_WILL_ENTER_BACKGROUND) {
            state_.fetch_and(~Resumed);
            state_.fetch_or(Paused);
        } else if (type == SDL_EVENT_DID_ENTER_FOREGROUND) {
            if (state_.load() & Paused) state_.fetch_or(Resumed);
        } else if (type == SDL_EVENT_RENDER_DEVICE_RESET || type == SDL_EVENT_RENDER_DEVICE_LOST ||
                   type == SDL_EVENT_QUIT || type == SDL_EVENT_TERMINATING) {
            state_.fetch_or(Failed);
        }
    }

    bool Recovered() const { return state_.load() == (Paused | Resumed); }

    static bool SDLCALL Watch(void* data, SDL_Event* event)
    {
        static_cast<AndroidSurfaceTransition*>(data)->Record(event->type);
        return true;
    }

private:
    static constexpr unsigned Paused = 1, Resumed = 2, Failed = 4;
    std::atomic<unsigned> state_{0};
};

} // namespace android_surface

// Call on the SDL thread immediately after a failed Android window swap.
// While a long load holds the game thread, Android may destroy its surface
// before SDL can process the pause. Pump SDL's pending pause and resume, leaving
// all events queued for the game. A recovered frame still wasn't presented.
inline bool RecoverAndroidSurface()
{
    using namespace android_surface;
    if (!IsAndroidSurfaceLoss(SDL_GetError())) return false;

    const std::string error = SDL_GetError();
    auto* window = SDL_GL_GetCurrentWindow();
    const auto context = SDL_GL_GetCurrentContext();
    AndroidSurfaceTransition transition;
    if (window && context && SDL_AddEventWatch(AndroidSurfaceTransition::Watch, &transition)) {
        SDL_PumpEvents();
        SDL_RemoveEventWatch(AndroidSurfaceTransition::Watch, &transition);
        if (transition.Recovered() && SDL_GL_GetCurrentWindow() == window &&
            CanSubmitAndroidFrame(SDL_GL_GetCurrentContext() == context)) {
            SDL_ClearError();
            return true;
        }
    }
    SDL_SetError("%s", error.c_str());
    return false;
}

} // namespace eagler::presentation
