#pragma once
#include <algorithm>
#include <cmath>
#include <eagler/presentation/FrameDeadline.hpp>
namespace touhou::sdl {
struct FrameCadence {
    static constexpr double interval = 1. / 60.;
    double debt = 0;
    void reset() { debt = 0; }
    unsigned advance(double seconds) {
        if (!std::isfinite(seconds) || seconds <= 0.) return 0;
        debt += std::min(seconds, .1);
        const auto due = eagler::presentation::DueFrameSlots(debt, interval, 0.);
        if (!due) return 0;
        // Keep phase through display jitter and retire stale slots after a stall.
        // Each callback can sample input and update the game only once.
        debt = std::max(0., eagler::presentation::SingleFrameRemainingTime(debt, seconds, interval, 0., due, true));
        return 1;
    }
};
}
