#include "harness/test_framework.hpp"

#include "FrameRateMeter.hpp"
#include "frame_jitter.hpp"

#include <algorithm>

namespace {
using touhou::sdl::FrameCadence;
using touhou::sdl::FrameRateMeter;

struct Run {
    float low = 99, high = 0;
    unsigned uneven = 0;
};
Run run(double period, double amplitude, unsigned callbacks, unsigned stall_at = ~0u) {
    FrameCadence cadence;
    cadence.debt = FrameCadence::interval / 2;
    FrameRateMeter meter;
    Run result;
    for (unsigned i = 0; i < callbacks; ++i) {
        const double delta = i == stall_at ? .5 : th13test::callback_delta(i, period, amplitude);
        const float fps = meter.sample(cadence.debt);
        if (i > 120) {
            result.low = std::min(result.low, fps);
            result.high = std::max(result.high, fps);
        }
        meter.elapse(delta);
        const unsigned ticks = cadence.advance(delta);
        if (i > 0 && i != stall_at && i != stall_at + 1) result.uneven += ticks != 1;
        meter.frame(ticks);
    }
    return result;
}
}

TEST(fps_readout_is_exact_on_a_jittery_60hz_display) {
    const auto steady = run(1. / 60., .003, 1200);
    CHECK(steady.low >= 59.95f && steady.high <= 60.f);
    CHECK_EQ(steady.uneven, 0u);
    const auto rough = run(1. / 60., .007, 1200);
    CHECK(rough.low >= 59.95f && rough.high <= 60.f);
}

TEST(fps_readout_counts_completed_frames) {
    // Jitter at opposite ends of the one-second window adds at most 4 ms.
    const auto jittery = run(1001. / 60000., .002, 1800);
    CHECK(jittery.low >= 60.f / 1.005f && jittery.high <= 60.f);
    for (auto hz : {50u, 60u}) {
        FrameRateMeter meter;
        meter.sample(0.);
        for (unsigned i = 0; i < hz; ++i) {
            meter.elapse(1. / hz);
            meter.frame();
        }
        CHECK_NEAR(meter.sample(0.), hz, .01f);
    }
}

TEST(fps_readout_shows_time_the_cadence_drops) { CHECK(run(1. / 60., .002, 600, 300).low < 58.f); }

#ifndef TH13_MULTIPLAYER
TEST(fps_readout_follows_wall_time_not_refresh_rate) {
    // At 59.94 Hz one update per display cannot reach 60 long term.
    const auto ntsc = run(1001. / 60000., 0, 3000);
    CHECK_NEAR(ntsc.low, 60000.f / 1001.f, .001f);
    const auto fifty = run(1. / 50., 0, 600);
    CHECK_NEAR(fifty.low, 50.f, .01f);
}

TEST(ordinary_display_never_consumes_another_refresh_in_advance) {
    for (unsigned hz : {15u, 20u, 30u, 50u, 59u, 60u, 75u, 90u, 120u, 144u, 165u, 240u}) {
        FrameCadence clock;
        unsigned total = 0;
        for (unsigned i = 0; i < 10 * hz; ++i) {
            const unsigned ticks = clock.advance(1. / hz);
            CHECK(ticks <= 1);
            total += ticks;
        }
        CHECK_EQ(total, 10 * std::min(60u, hz));
    }
}

TEST(expired_slots_are_not_replayed_on_the_next_callback) {
    FrameCadence clock;
    CHECK_EQ(clock.advance(.1), 1u);
    CHECK_EQ(clock.advance(0), 0u);
    CHECK_EQ(clock.advance(FrameCadence::interval / 2), 0u);
    clock.reset();
    CHECK_EQ(clock.advance(FrameCadence::interval / 2), 0u);
    CHECK_EQ(clock.advance(-1), 0u);
    CHECK_EQ(clock.advance(FrameCadence::interval / 2), 1u);
}
#endif

int main() { return th13test::run_all("fps 读数"); }
