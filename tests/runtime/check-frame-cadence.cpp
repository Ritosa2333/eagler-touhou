#include "frame-cadence-cases.hpp"

#ifdef HAS_PRESENTATION_GATE
static void interpolation_activation() {
    PresentationCadence display;
    PresentationGate gate;
    for (unsigned i = 0; i < PresentationCadence::enable_samples; ++i) display.advance(1. / 165.);
    assert(display.high_refresh);
    assert(gate.advance(true, true));
    assert(display.advance(FrameCadence::interval * 1.1));
    assert(gate.advance(display.high_refresh, true));
    assert(display.advance(1. / 165.));
    assert(gate.advance(display.high_refresh, false));
    for (unsigned i = 0; i < PresentationCadence::disable_samples; ++i) display.advance(1. / 60.);
    assert(!display.high_refresh);
    assert(!gate.advance(display.high_refresh, true));
    assert(!gate.primed);

    // High refresh can start between two logical ticks. The gate waits for a
    // new tick before using the residual alpha, so the sample never goes back.
    for (unsigned hz : {90u, 120u, 144u, 165u, 240u}) {
        FrameCadence clock;
        PresentationCadence rate;
        PresentationGate activation;
        unsigned ticks = 0;
        double previous = 0;
        for (unsigned frame = 0; frame < hz * 3; ++frame) {
            const bool high = rate.advance(1. / hz);
            const auto due = clock.advance(1. / hz);
            ticks += due;
            const bool interpolate = activation.advance(high, due != 0);
            const double position = interpolate && ticks ? ticks - 1. + clock.interpolation_alpha() : ticks;
            assert(position + 1.e-9 >= previous);
            previous = position;
        }
    }
}
#endif

int main() {
    checkFrameCadence();
#ifdef HAS_PRACTICE_PERIOD
    FrameCadence practice;
    practice.period = FrameCadence::interval / 2;
    assert(practice.advance(.1) == 12);
    assert(practice.advance(0) == 0);
#endif
#ifdef HAS_PRESENTATION_GATE
    interpolation_activation();
#endif
}
