#include "sdl/FrameCadence.hpp"
#include <cassert>
#include <cmath>
#include <initializer_list>

using touhou::sdl::FrameCadence;
constexpr double interval = 1. / 60.;

static void changing_refresh_rates() {
    FrameCadence clock{interval / 2};
    double now = 0;
    unsigned ticks = 0;
    for (unsigned hz : {60u, 120u, 75u, 90u, 60u, 144u, 165u, 60u}) {
        for (unsigned i = 0; i < hz * 10; ++i) {
            const double seconds = 1. / hz + (i % 2 ? .0006 : -.0006);
            now += seconds;
            const auto due = clock.advance(seconds);
            assert(due <= 1);
            ticks += due;
            assert(std::abs(ticks * interval - now) <= interval / 2 + 1.e-8);
        }
    }
}

static void quantized_clock(unsigned hz, double quantum, double tolerance) {
    FrameCadence clock{tolerance};
    unsigned ticks = 0;
    double previous = 0;
    for (unsigned i = 1; i <= hz * 60; ++i) {
        const double time = double(i) / hz;
        const double now = quantum ? std::round(time / quantum) * quantum : time;
        const auto due = clock.advance(now - previous);
        if (hz == 60 && tolerance >= quantum) assert(due == 1);
        ticks += due;
        previous = now;
    }
    assert(ticks == 3600);
}

static void jittered_clock(double tolerance, double quantum, double jitter) {
    FrameCadence clock{tolerance};
    double previous = 0;
    for (unsigned i = 1; i <= 3600; ++i) {
        const double offset = quantum ? (i % 3 == 1 ? -jitter : i % 3 == 2 ? jitter : 0)
                                      : (i % 6 == 1 ? -jitter : 0);
        const double time = i * interval + offset;
        const double now = quantum ? std::round(time / quantum) * quantum : time;
        assert(clock.advance(now - previous) == 1);
        assert(clock.advance(0) == 0);
        previous = now;
    }
}

int main() {
    changing_refresh_rates();
    for (unsigned hz : {60u, 75u, 90u, 120u, 144u, 165u, 240u}) {
        quantized_clock(hz, 0, 0);
        for (double tolerance : {0., .001, interval / 2}) {
            for (double quantum : {.0001, .001}) quantized_clock(hz, quantum, tolerance);
        }
    }
    for (double quantum : {.0001, .001}) jittered_clock(.001, quantum, .0004);
    for (double jitter : {.0011, .002, .004, .006}) jittered_clock(interval / 2, 0, jitter);

    FrameCadence rounded{.001};
    assert(rounded.advance(interval - .0005) == 1);
    assert(rounded.advance(0) == 0);
    assert(rounded.advance(.0005) == 0);

    FrameCadence clock;
    assert(clock.advance(.01) == 0);
    clock.reset();
    assert(clock.advance(.01) == 0);
    assert(clock.advance(-1) == 0);

    // The room schedules pending steps separately. Only the ordinary host
    // expires all of the missed opportunities in one callback.
    FrameCadence host{interval / 2};
#ifdef TH17_MULTIPLAYER
    assert(host.advance(.1, interval) == 4);
    assert(host.advance(0, interval) == 2);
#else
    for (double gap : {.055, .1, 2.}) {
        host.reset();
        assert(host.advance(gap, interval) == 1);
        assert(host.advance(0, interval) == 0);
    }
#endif

    // Practice speed can request two updates per display interval.
    clock.reset();
    assert(clock.advance(interval, interval / 2) == 2);
    assert(clock.advance(0, interval / 2) == 0);
}
