#include "../../ports/th16/web/cpp/game/FrameClock.hpp"

#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstdio>
#include <initializer_list>

int main() {
    // At most one ordinary step per callback, even on a slow display.
    for (unsigned hz : {15u, 20u, 30u, 50u, 59u, 60u, 75u, 90u, 120u, 144u, 165u, 240u}) {
        th16::FrameClock clock;
        unsigned steps = 0;
        const unsigned frames = hz * 10;
        for (unsigned i = 0; i < frames; ++i) {
            const auto due = clock.begin_frame(double(i) / hz);
            assert(due <= 1);
            steps += due;
        }
        const double expected = std::min(double(frames), 1.0 + double(frames - 1) / hz * 60.0);
        assert(std::fabs(double(steps) - expected) <= 1.0);
    }
    th16::FrameClock clock;
    for (double t : {1.000, 1.0165, 1.0335, 1.0501, 1.0668}) assert(clock.begin_frame(t) == 1);
    assert(clock.begin_frame(1.1668) == 1);
    assert(clock.begin_frame(1.1668) == 0);
    assert(clock.begin_frame(1.1668 + 1.0 / 60.0) == 1);
    assert(clock.begin_frame(3.0) == 1);
    clock.started = false;
    assert(clock.begin_frame(5.0) == 1);
    assert(clock.begin_frame(5.0083) == 0);
    assert(clock.begin_frame(5.0167) == 1);
    assert(clock.begin_frame(5.0250) == 0);
    assert(clock.begin_frame(5.0333) == 1);
    for (int i = 1; i <= 60; ++i) assert(clock.begin_frame(5.0333 + i * 0.017) == 1);
    // Explicit practice speed still produces multiple simulation steps.
    clock.started = false;
    assert(clock.begin_frame(6.5, 120.) == 1);
    assert(clock.begin_frame(6.5 + 1. / 60., 120.) == 2);
    clock.catch_up = false;
    assert(clock.begin_frame(9.0) == 1 && clock.begin_frame(9.5) == 1);
    std::puts("th16 FrameClock: ok");
}
