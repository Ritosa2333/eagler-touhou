#include "multiplayer/FrameSchedule.hpp"
#include "FrameRateMeter.hpp"
#include "harness/test_framework.hpp"
#include "ui/frame_jitter.hpp"
#include <algorithm>

namespace {
using touhou::sdl::FrameRateMeter;
using th13::multiplayer::FrameSchedule;

using th13test::callback_delta;
}

TEST(network_credit_fps_readout) {
    FrameSchedule schedule;
    schedule.align_phase();
    FrameRateMeter meter;
    float low = 99;
    unsigned uneven = 0;
    for (unsigned i = 0; i < 1200; ++i) {
        const double delta = callback_delta(i, 1. / 60., .003);
        const float fps = meter.sample(schedule.credit());
        if (i > 120) low = std::min(low, fps);
        meter.elapse(delta);
        const unsigned owed = schedule.advance_gap(delta);
        uneven += owed != 1;
        for (unsigned f = 0; f < owed; ++f) schedule.complete();
        meter.frame(schedule.take_completed());
    }
    CHECK(uneven == 0);
    CHECK(low >= 59.95f);
    const auto network = [](bool gap) {
        FrameSchedule held;
        held.align_phase();
        FrameRateMeter readout;
        float lowest = 99;
        for (unsigned i = 0; i < 600; ++i) {
            const float fps = readout.sample(held.credit());
            if (i > 120) lowest = std::min(lowest, fps);
            readout.elapse(1. / 60.);
            const unsigned owed = gap ? held.advance_gap(1. / 60.) : held.advance(1. / 60.);
            if (i % 4 == 0) { held.network_wait(); continue; }
            for (unsigned f = 0; f < owed; ++f) held.complete();
            readout.frame(held.take_completed());
        }
        return lowest;
    };
    CHECK(network(true) >= 59.f);
    CHECK(network(false) < 50.f);
}
