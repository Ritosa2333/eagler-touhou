#pragma once
// The ordinary-speed clock has one tick opportunity per callback. Multiplayer
// backlog and practice speed are separate schedules, even in the same port.
#include "sdl/FrameCadence.hpp"
#include "sdl/PresentationCadence.hpp"
#include <cassert>

using namespace touhou::sdl;

static void ordinary_clock() {
#ifdef __EMSCRIPTEN__
    // Quantized RAF timestamps must not drop a tick or grant a second one.
    for (double units : {1000., 10000.}) {
        FrameCadence clock;
        double previous = 0.;
        for (unsigned i = 1; i <= 600; ++i) {
            const double now = std::round(i * units / 60.) / units;
            assert(clock.advance(now - previous) == 1);
            assert(clock.advance(0.) == 0);
            previous = now;
        }
    }
#endif
    for (unsigned hz : {15u, 20u, 30u, 60u, 90u, 120u, 144u, 165u, 240u}) {
        FrameCadence clock;
        unsigned ticks = 0;
        for (unsigned frame = 0; frame < hz * 60; ++frame) {
            const auto due = clock.advance(1. / hz);
            assert(due <= 1);
            ticks += due;
        }
        assert(ticks == std::min(60u, hz) * 60);
    }

    FrameCadence clock;
    assert(clock.interpolation_alpha() == 0);
    assert(clock.advance(FrameCadence::interval * .5) == 0);
    assert(std::abs(clock.interpolation_alpha() - .5) < .01);
    assert(clock.advance(FrameCadence::interval * .5) == 1);
    assert(clock.interpolation_alpha() < 1.e-6);
    for (double late : {.1, 30.}) {
        assert(clock.advance(late) == 1);
        assert(clock.advance(0) == 0);
        assert(clock.interpolation_alpha() <= 1);
    }
    assert(clock.advance(FrameCadence::interval * 3.5) == 1);
    assert(std::abs(clock.interpolation_alpha() - .5) < .01);
    clock.advance(.01);
    clock.reset();
    assert(clock.advance(0) == 0);
    assert(clock.interpolation_alpha() == 0);
    assert(clock.advance(-1) == 0);
}

// Header behavior only. This does not claim that a particular game renders
// additional frames or uses interpolation in its current host.
static void display_cadence() {
    for (unsigned hz : {15u, 20u, 30u, 60u}) {
        PresentationCadence display;
        for (unsigned frame = 0; frame < hz * 2; ++frame) assert(!display.advance(1. / hz));
    }
    for (unsigned hz : {90u, 120u, 144u, 165u, 240u}) {
        PresentationCadence display;
        for (unsigned frame = 0; frame < hz; ++frame) display.advance(1. / hz);
        assert(display.high_refresh);
        assert(display.advance(.03));
        assert(display.advance(1. / hz));
        for (unsigned i = 1; i < PresentationCadence::disable_samples; ++i)
            assert(display.advance(1. / 60.));
        assert(!display.advance(1. / 60.));
        display.reset();
        assert(!display.high_refresh);

        FrameCadence clock;
        unsigned ticks = 0;
        double previous = 0;
        for (unsigned frame = 0; frame < hz * 4; ++frame) {
            ticks += clock.advance(1. / hz);
            const double position = ticks ? ticks - 1. + clock.interpolation_alpha() : 0.;
            assert(position + 1.e-9 >= previous);
            previous = position;
        }
    }
}

inline void checkFrameCadence() {
    ordinary_clock();
    display_cadence();
}
