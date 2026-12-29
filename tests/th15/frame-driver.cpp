#include "../runtime/frame-match.hpp"
#include "../runtime/correction-end.hpp"

namespace {
using namespace Netplay;
using namespace th15::multiplayer;
using Match = FrameTest::Match<NetplayRuntime, SessionSetup>;

void run(unsigned seats, unsigned mode) {
    Match match(seats, mode);
    auto& r = match.local();
    match.capture(0);
    if (mode == 1) assert(!r.Prepare(0).canAdvance);
    match.receive(0);
    match.step(0, false);
    if (mode == 1) {
        match.capture(1);
        assert(!r.Prepare(1).canAdvance);
        match.receive(1);
        match.step(1, false);
        return;
    }
    constexpr unsigned end = 6;
    for (unsigned frame = 1; frame < end; ++frame) {
        match.capture(frame);
        match.step(frame, true);
    }
    match.capture(end);
    assert(r.SubmitRemote(1, 4, Match::input(1, 4)) == RemoteInputResult::RollbackRequired);
    assert(r.Rewind(4));
    match.step(4, seats == 3);
    assert(r.SubmitRemote(seats - 1, 1, Match::input(seats - 1, 1)) == RemoteInputResult::RollbackRequired);
    assert(r.Rewind(1));
    for (unsigned frame = 1; frame <= end; ++frame) match.receive(frame);
    for (unsigned frame = 1; frame < end; ++frame) {
        const auto inputs = match.step(frame, false);
        FrameTest::Inputs exact{};
        assert(r.ConfirmedInputs(frame, exact) && inputs == exact);
        assert(!r.ConfirmedInputs(frame + 1, exact));
    }
    check_correction_end(r, end);
    assert(r.EndCorrection() && r.CaptureFrame() == end + 1);
    match.step(end, false);
    assert(r.OutputLimit() == end);
    r.Clear();
    assert(!r.Correcting() && r.NextFrame() == 0);
}

void blocked_boundary() {
    Match match(2, 0);
    auto& r = match.local();
    match.capture(0);
    match.receive(0);
    match.step(0, false);
    for (unsigned frame = 1; frame < 5; ++frame) {
        match.capture(frame);
        match.step(frame, true);
    }
    // Pump can receive a correct prediction immediately before a mismatch.
    assert(r.SubmitRemote(1, 1, Match::input(1, 0)) == RemoteInputResult::PredictionCorrect);
    assert(r.SubmitRemote(1, 2, Match::input(1, 2)) == RemoteInputResult::RollbackRequired);
    FrameTest::Inputs exact{};
    assert(r.OutputLimit() == 1 && r.ConfirmedInputs(1, exact) && !r.ConfirmedInputs(2, exact));
    assert(r.Rewind(2));
    match.step(2, false);
    assert(r.OutputLimit() == 2 && r.CorrectionEnd() == 5);
    assert(!r.EndCorrection() && r.EndCorrection(true));
    assert(r.NextFrame() == 3 && r.PredictionFrontier() == 3 && r.CaptureFrame() == 5);
    assert(!r.NeedsCapture());
    for (unsigned frame = 3; frame < 5; ++frame) {
        match.receive(frame);
        match.step(frame, false);
    }
    assert(r.NeedsCapture() && r.OutputLimit() == 4);
}

void corrected_exit(unsigned seats, bool retry) {
    Match match(seats, 0);
    auto& r = match.local();
    match.capture(0);
    match.receive(0);
    match.step(0, false);
    for (unsigned frame = 1; frame <= 3; ++frame) {
        match.capture(frame);
        match.step(frame, true);
    }
    const auto waiting = [&] {
        assert(!r.Finish(retry, !retry) && !r.Retired() && !*r.Error());
    };
    waiting();
    // The whole remote packet is present, but the exit has not been replayed.
    for (unsigned frame = 1; frame <= 3; ++frame)
        for (unsigned seat = 1; seat < seats; ++seat)
            r.SubmitRemote(seat, frame, Match::input(seat, frame));
    assert(r.HasCorrection() && r.CorrectionFrame() == 1 && r.OutputLimit() == 0);
    waiting();
    assert(r.Rewind(1));
    const auto used = match.step(1, false);
    waiting();
    // The corrected first step ended this world. The discarded tail must
    // never enter a retry, Replay or spectator stream.
    assert(r.EndCorrection(true));
    FrameTest::Inputs exact{};
    assert(r.OutputLimit() == 1 && r.ConfirmedInputs(1, exact) && exact == used);
    assert(!r.ConfirmedInputs(2, exact));
    assert(r.Finish(retry, !retry) && r.Retired());
    if (retry) assert(r.BeginNextRun(313) && !r.Retired() && r.NextFrame() == 0);
}
}
int main() {
    blocked_boundary();
    for (unsigned seats : {2u, 3u})
    {
        for (bool retry : {false, true}) corrected_exit(seats, retry);
        for (unsigned mode : {0u, 1u, 2u}) run(seats, mode);
    }
}
