#include "multiplayer/FrameSchedule.hpp"
#include "harness/test_framework.hpp"

TEST(packet_wake_retains_due_frame) {
    using th13::multiplayer::FrameSchedule;
    using th13::multiplayer::FrameClock;
    using th13::multiplayer::CompleteConfirmedStageHandoff;
    bool stage_pending = true;
    unsigned stage_handoffs = 0;
    const auto handoff = [&] { stage_pending = false; ++stage_handoffs; return true; };
    CHECK(CompleteConfirmedStageHandoff(false, 35, 35, handoff));
    CHECK(CompleteConfirmedStageHandoff(stage_pending, 34, 35, handoff));
    CHECK(stage_pending && stage_handoffs == 0);
    CHECK(CompleteConfirmedStageHandoff(stage_pending, 35, 35, handoff));
    CHECK(!stage_pending && stage_handoffs == 1);
    CHECK(CompleteConfirmedStageHandoff(stage_pending, 35, 35, handoff));
    CHECK(stage_handoffs == 1);
    CHECK(!CompleteConfirmedStageHandoff(true, 35, 35, [] { return false; }));
    FrameClock clock;
    CHECK(clock.elapsed(1000) == 0);
    CHECK(clock.elapsed(1016) == .016);
    for (unsigned packet = 0; packet < 100; ++packet) CHECK(clock.elapsed(1016) == 0);
    CHECK(clock.elapsed(1010) == 0);
    CHECK(clock.elapsed(1020) == .004);
    clock.reset();
    CHECK(clock.elapsed(2000) == 0);
    FrameSchedule shared;
    CHECK(shared.advance(clock.elapsed(2017)) == 1);
    shared.complete();
    CHECK(shared.advance(clock.elapsed(2017)) == 0);
    CHECK(shared.advance(clock.elapsed(2050)) == 2);
    shared.complete(); shared.complete();
    CHECK(shared.advance(clock.elapsed(2050)) == 0);
    constexpr double tick = 1. / 60.;
    FrameSchedule schedule;
    CHECK(schedule.advance(0) == 0);
    CHECK(!schedule.has_work());
    CHECK(schedule.advance(tick) == 1);
    for (unsigned replay = 0; replay < 12; ++replay) {
        schedule.cpu_yield();
        CHECK(schedule.advance(0) == 1);
    }
    schedule.complete();
    CHECK(schedule.advance(0) == 0);
    for (unsigned packet = 0; packet < 100; ++packet)
        CHECK(schedule.advance(0) == 0);
    CHECK(schedule.advance(tick) == 1);
    for (unsigned packet = 0; packet < 12; ++packet) {
        schedule.network_wait();
        CHECK(schedule.retry_pending());
        CHECK(schedule.advance(.1) == 1);
    }
    schedule.complete();
    CHECK(schedule.advance(0) == 0);
    CHECK(schedule.advance(tick * 2) == 2);
    schedule.complete();
    schedule.cpu_yield();
    CHECK(schedule.advance(0) == 1);
    schedule.complete();
    CHECK(schedule.advance(0) == 0);
    CHECK(schedule.advance(tick) == 1);
    schedule.network_wait();
    schedule.reset();
    CHECK(!schedule.retry_pending());
    CHECK(schedule.advance(0) == 0);

    using th13::multiplayer::SlowdownGovernor;
    CHECK(SlowdownGovernor::depth_of(10, 0xFFFFFFFFu) == 0);
    CHECK(SlowdownGovernor::depth_of(10, 9) == 1);
    CHECK(SlowdownGovernor::depth_of(10, 12) == 0);
    SlowdownGovernor governor;
    for (unsigned callback = 0; callback < 200; ++callback)
        CHECK(governor.update(SlowdownGovernor::kOnset) == 1.);
    for (unsigned callback = 0; callback < 40; ++callback)
        CHECK(governor.update(callback % 3 == 0 ? SlowdownGovernor::kWindow : 2) == 1.);
    double previous = 1.;
    for (unsigned callback = 0; callback < 200; ++callback) {
        const double stretch = governor.update(SlowdownGovernor::kFull);
        CHECK(stretch >= previous && stretch <= SlowdownGovernor::kMaxStretch);
        previous = stretch;
    }
    CHECK(previous > SlowdownGovernor::kMaxStretch - .01);
    unsigned released = 0;
    for (unsigned callback = 0; callback < 40; ++callback)
        if (governor.update(SlowdownGovernor::kWindow) < SlowdownGovernor::kMaxStretch - .4)
            ++released;
    CHECK(released > 0);
    governor.reset();
    const unsigned half = SlowdownGovernor::kOnset + 1;
    const double expected = 1. + (SlowdownGovernor::kMaxStretch - 1.) /
        double(SlowdownGovernor::kFull - SlowdownGovernor::kOnset);
    for (unsigned callback = 0; callback < 300; ++callback) governor.update(half);
    CHECK(governor.stretch() > expected - .01 && governor.stretch() < expected + .01);
    CHECK(expected > 1.2 && expected < SlowdownGovernor::kMaxStretch - .2);
    previous = governor.stretch();
    for (unsigned callback = 0; callback < 400; ++callback) {
        const double stretch = governor.update(0);
        CHECK(stretch <= previous);
        previous = stretch;
    }
    CHECK(governor.stretch() == 1.);
    governor.reset();
    for (unsigned callback = 0; callback < 300; ++callback) governor.update(SlowdownGovernor::kFull);
    FrameSchedule slowed;
    unsigned earned = 0;
    for (unsigned callback = 0; callback < 600; ++callback) {
        const unsigned owed = slowed.advance(tick / governor.stretch());
        for (unsigned i = 0; i < owed; ++i) { slowed.complete(); ++earned; }
    }
    CHECK(earned > 600 / SlowdownGovernor::kMaxStretch - 3 && earned < 600 / SlowdownGovernor::kMaxStretch + 3);
    FrameSchedule gap;
    CHECK(gap.advance_gap(0.5) == 30);
    gap.network_wait();
    CHECK(gap.owed() == 0);
    CHECK(gap.advance_gap(0) == 30);
    for (unsigned i = 0; i < 30; ++i) gap.complete();
    CHECK(gap.advance_gap(0) == 0);
    CHECK(gap.advance_gap(3.) == 120);
    gap.reset();
    CHECK(gap.advance_gap(0) == 0);
}
