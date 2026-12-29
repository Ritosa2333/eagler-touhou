#pragma once
#include "FrameCadence.hpp"
#include <algorithm>
#include <cmath>
namespace touhou::sdl {
struct FrameRateMeter {
    double window = 0, phase = 0;
    unsigned frames = 0;
    float fps = 60;
    bool open = false;
    void reset() { *this = FrameRateMeter{}; }
    void restart() {
        window = 0;
        frames = 0;
        open = false;
    }
    void elapse(double seconds) {
        if (open && seconds > 0) window += seconds;
    }
    void frame(unsigned count = 1) {
        if (open) frames += count;
    }
    // A single-tick display may carry more than one interval through jitter.
    // Keep that phase when discounting the unconsumed part of the window.
    float sample(double credit) {
        const double now = std::max(0., credit);
        if (!open) {
            open = true;
            window = 0;
            frames = 0;
            phase = now;
            return fps;
        }
        if (window + 1.e-9 < 1.) return fps;
        const double span = window + phase - now;
        if (span > 0) fps = float(std::min(1. / FrameCadence::interval, frames / span));
        window = 0;
        frames = 0;
        phase = now;
        return fps;
    }
};
}
