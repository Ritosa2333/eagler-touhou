#pragma once

#include <SDL3/SDL_video.h>
#include <cstdint>
#include <memory>

namespace eagler::presentation {
class AndroidPresentTrace;

// Owns pacing for one SDL/EGL window. The caller pumps SDL events and destroys
// this object on its rendering thread before releasing the GL context/window.
// The experiment covers capped 60 fps; other modes use the existing host pacer.
class AndroidFramePacing {
public:
    static std::unique_ptr<AndroidFramePacing> Create(SDL_Window* window,bool limitTo60);
    ~AndroidFramePacing();
    bool Swap();
    void SetTrace(AndroidPresentTrace* trace);
    std::uint64_t WaitNanoseconds() const;
private:
    struct State;
    explicit AndroidFramePacing(std::unique_ptr<State> state);
    std::unique_ptr<State> state_;
};
}
