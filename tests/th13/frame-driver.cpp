#include "NetplayRuntime.hpp"
#include "../runtime/correction-end.hpp"

#include <array>
#include <cassert>

namespace {
using namespace th13::multiplayer;
using namespace Netplay;

FrameInput input(unsigned seat, unsigned frame) {
    FrameInput result;
    result.buttons = frame ? 1u << (4 + seat) : 0;
    return result;
}

void run(unsigned seats, unsigned mode) {
    SessionSetup setup;
    setup.version = SessionSetup::Version;
    setup.session_id = 13;
    setup.build[0] = 1;
    setup.mode = mode;
    setup.automatic = false;
    setup.player_count = seats;
    NetplayRuntime runtime;
    assert(runtime.Reset(setup));
    runtime.SetLocalSimulation(true);
    auto receive = [&](unsigned frame) {
        for (unsigned seat = 1; seat < seats; ++seat) {
            const auto result = runtime.SubmitRemote(seat, frame, input(seat, frame));
            assert(result == RemoteInputResult::Accepted || result == RemoteInputResult::Duplicate);
        }
    };
    auto step = [&](unsigned frame, bool predict) {
        auto decision = runtime.Prepare(frame);
        assert(decision.canAdvance && bool(decision.predictedMask) == predict);
        assert(runtime.MarkSimulated(frame, decision));
        assert(runtime.NextFrame() == frame + 1);
        return decision.inputs;
    };

    constexpr unsigned end = 5;
    for (unsigned frame = 0; frame <= end; ++frame)
        assert(runtime.Capture(frame, input(0, frame), frame));
    assert(runtime.OutputLimit() == INVALID_FRAME);
    assert(!runtime.Prepare(1).canAdvance);
    if (mode != 2) {
        assert(!runtime.Prepare(0).canAdvance);
        receive(0);
        step(0, false);
        assert(!runtime.Prepare(1).canAdvance);
        return;
    }
    receive(0);
    auto stale = runtime.Prepare(0);
    stale.inputs[0].buttons ^= 1;
    assert(!runtime.MarkSimulated(0, stale) && runtime.NextFrame() == 0);
    step(0, false);
    assert(runtime.OutputLimit() == 0);
    for (unsigned frame = 1; frame < end; ++frame) step(frame, true);
    assert(runtime.SubmitRemote(1, 3, input(1, 3)) == RemoteInputResult::RollbackRequired);
    assert(runtime.OutputLimit() == INVALID_FRAME && !runtime.Prepare(end).canAdvance);
    assert(!runtime.BeginCorrection(2) && runtime.BeginCorrection(3));
    step(3, seats == 3);
    assert(runtime.SubmitRemote(seats - 1, 1, input(seats - 1, 1)) == RemoteInputResult::RollbackRequired);
    assert(!runtime.EndCorrection() && !runtime.RestartCorrection(0) && runtime.RestartCorrection(1));
    for (unsigned frame = 1; frame <= end; ++frame) receive(frame);
    for (unsigned frame = 1; frame < end; ++frame) {
        const auto applied = step(frame, false);
        std::array<FrameInput, MAX_PLAYERS> exact{};
        assert(runtime.OutputLimit() == frame);
        assert(runtime.ConfirmedInputs(frame, exact) && exact == applied);
        assert(!runtime.ConfirmedInputs(frame + 1, exact));
    }
    check_replay_stopped(runtime, end);
    assert(runtime.EndCorrection());
    step(end, false);
    runtime.Clear();
    assert(runtime.NextFrame() == 0 && !runtime.Correcting());
}
}

int main() {
    for (unsigned seats : {2u, 3u})
        for (unsigned mode : {0u, 1u, 2u}) run(seats, mode);
}
