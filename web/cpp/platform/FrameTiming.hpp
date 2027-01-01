#pragma once
#include "../game/ApplicationLoop.hpp"
#include <algorithm>

namespace th10::browser {
inline double frame_elapsed(double timestamp_ms, double& last_seconds) {
    // Retain the latest display sample so a stale callback cannot credit it again.
    const double now = std::max(last_seconds, timestamp_ms / 1000.);
    const double delta = last_seconds < 0 ? 0 : now - last_seconds;
    last_seconds = now;
    return delta;
}

inline void schedule_tick(ApplicationLoop& clock, double now) {
    // The previous sample included work inside its callback. A shorter
    // callback can therefore look earlier even though the host owes a tick.
    clock.previous_time = std::min(clock.previous_time, now);
    // Keep this subtraction in double. x87 single mode can lose the
    // microsecond past 32 seconds and leave the tick waiting at equality.
    clock.next_frame_time = now - 0.000001;
}
}
