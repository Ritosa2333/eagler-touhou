#include "platform/FrameTiming.hpp"
#include "sdl/FrameCadence.hpp"
#include <cassert>

int main() {
    using namespace th10::browser;
    constexpr double period = 1000. / 60.;
    double last = -1;
    touhou::sdl::FrameCadence cadence;
    const auto ticks = [&](double timestamp) {
        return cadence.advance(frame_elapsed(timestamp, last));
    };

    assert(ticks(1000) == 0);
    assert(ticks(1000 + period) == 1);
    assert(ticks(1000) == 0);
    assert(ticks(1000 + period) == 0);
    assert(ticks(1000 + 2 * period) == 1);
    assert(ticks(1000 + 2 * period + 100) == 1);
    assert(ticks(1000 + 2 * period + 100) == 0);
    assert(ticks(1000 + 3 * period + 100) == 1);

    // The host forgets both samples when foreground play resumes.
    last = -1;
    cadence.reset();
    assert(ticks(9000) == 0);
    assert(ticks(9000) == 0);
    assert(ticks(9000 + period) == 1);

    // ApplicationLoop rejects a backward sample or a deadline at equality.
    // A previous callback may have spent 35 ms preparing its tick.
    th10::ApplicationLoop clock{};
    for (const double cost : {0., .016, .0167, .035, .110}) {
        clock.previous_time = 40. + cost;
        const double now = 40. + 1. / 60.;
        schedule_tick(clock, now);
        assert(clock.previous_time <= now);
        assert(clock.next_frame_time < now);
    }
}
