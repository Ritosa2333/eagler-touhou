#pragma once

#ifdef __ANDROID__
#include <eagler/input/NativeTouch.hpp>
#include <eagler/presentation/AndroidPresentMonitor.hpp>
#include <memory>

namespace eagler::presentation {

// The host owns the swap and releases the event watch before SDL shutdown.
class AndroidDisplayTiming {
public:
    void SetEnabled(bool enabled) {
        enabled = enabled && touch::Configured();
        if (enabled && !monitor_) monitor_ = std::make_unique<AndroidPresentMonitor>();
        if (!enabled) monitor_.reset();
        touch::SetDisplayTiming(enabled, false, false, 0, 0, 0);
    }

    void BeforeSwap(SDL_Window* window) {
        if (!monitor_) return;
        monitor_->before_swap(window, touch::DisplayTimingVisible());
        const auto& timing = monitor_->snapshot();
        touch::SetDisplayTiming(true, timing.supported, timing.ready,
            double(timing.interval) / 1.e6, double(timing.peak) / 1.e6, unsigned(timing.long_intervals));
    }

    void AfterSwap(bool submitted) {
        if (monitor_) monitor_->after_swap(submitted);
    }

private:
    std::unique_ptr<AndroidPresentMonitor> monitor_;
};

} // namespace eagler::presentation
#endif
