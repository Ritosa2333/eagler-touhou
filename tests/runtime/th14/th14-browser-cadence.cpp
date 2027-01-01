#include "FrameCadence.hpp"
#include <cassert>

int main() {
    using touhou::sdl::FrameCadence;
    FrameCadence clock;
    constexpr double interval = FrameCadence::interval;
    assert(clock.advance_display(0) == 0);
    for (int i = 0; i < 120; ++i)
        assert(clock.advance_display(interval + (i % 2 ? .001 : -.001)) == 1);
    for (double gap : {2 * interval, .1, 30.}) {
        clock.reset();
        assert(clock.advance_display(gap) == 1);
        assert(clock.advance_display(0) == 0);
        assert(clock.advance_display(interval) == 1);
    }
    for (unsigned hz : {60u, 120u, 144u}) {
        clock.reset();
        unsigned updates = 0;
        for (unsigned i = 0; i < hz; ++i) {
            const auto ticks = clock.advance_display(1. / hz);
            assert(ticks <= 1);
            updates += ticks;
        }
        assert(updates == 60);
    }
    clock.reset();
    assert(clock.advance_display(interval / 2) == 0);
    clock.reset();
    assert(clock.advance_display(interval / 2) == 0);
    assert(clock.advance_display(-1) == 0);
    assert(clock.advance_display(interval / 2) == 0);
    clock.reset();
    assert(clock.advance_batch(.4, 8) == 8);
    assert(clock.advance_batch(.1, 3) == 3);
    assert(clock.advance_batch(.1, 2, false) == 1);
    assert(clock.advance_display(0) == 0);
}
