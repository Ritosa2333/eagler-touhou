#pragma once

#include <SDL3/SDL_events.h>
#include <SDL3/SDL_log.h>
#ifdef __ANDROID__
#include <SDL3/SDL_system.h>
#endif
#include <atomic>

namespace eagler::presentation {

#ifdef __ANDROID__
// Call only after play has stopped. GameActivity keeps the original Back
// deadline for a stalled launch and limits even a slow shutdown to one extension.
inline void NotifyAndroidGameClosing() {
    SDL_SendAndroidMessage(0x8001, 0); // GameActivity.COMMAND_GAME_CLOSING
}
#endif

// SDL can deliver lifecycle events outside the game thread. The watch only
// records them. The game thread applies device and simulation changes in Pump.
class SdlAndroidLifecycle final {
public:
    SdlAndroidLifecycle() = default;
    SdlAndroidLifecycle(const SdlAndroidLifecycle&) = delete;
    SdlAndroidLifecycle& operator=(const SdlAndroidLifecycle&) = delete;
    ~SdlAndroidLifecycle() { Stop(); }

    bool Start() {
        watching_ = SDL_AddEventWatch(Watch, this);
        return watching_;
    }

    void Stop() {
        if (watching_) SDL_RemoveEventWatch(Watch, this);
        watching_ = false;
    }

    template<class Apply>
    bool Pump(Apply apply) {
        SDL_PumpEvents();
        const auto state = pending_.fetch_and(~Changed);
        if (state & (DeviceReset | DeviceLost)) {
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "Graphics device was %s; reopen the game",
                         state & DeviceLost ? "lost" : "reset");
            return false;
        }
        if (state & Changed) {
            paused_ = (state & Paused) != 0;
            apply(paused_);
            SDL_Log("Android lifecycle applied: %s", paused_ ? "background" : "foreground");
        }
        return true;
    }

    bool IsPaused() const { return paused_; }

private:
    static constexpr unsigned Paused = 1, Changed = 2, DeviceReset = 4, DeviceLost = 8;

    static bool SDLCALL Watch(void* data, SDL_Event* event) {
        auto& pending = static_cast<SdlAndroidLifecycle*>(data)->pending_;
        switch (event->type) {
        case SDL_EVENT_WILL_ENTER_BACKGROUND:
            pending.fetch_or(Paused | Changed);
            break;
        case SDL_EVENT_DID_ENTER_FOREGROUND: {
            auto state = pending.load();
            while (!pending.compare_exchange_weak(state, (state & ~Paused) | Changed)) {}
            break;
        }
        case SDL_EVENT_RENDER_DEVICE_RESET:
            pending.fetch_or(DeviceReset);
            break;
        case SDL_EVENT_RENDER_DEVICE_LOST:
            pending.fetch_or(DeviceLost);
            break;
        }
        return true;
    }

    std::atomic<unsigned> pending_{0};
    bool watching_ = false;
    bool paused_ = false;
};

}
