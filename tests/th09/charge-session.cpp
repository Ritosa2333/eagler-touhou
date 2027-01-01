// Only charge results arrive late. Ordinary input is already exact.
#define TH09_SESSION_FIXTURE_ONLY
#include "session.cpp"

namespace {
using th09::multiplayer::ChargeHistory;
using th09::ChargeSample;
struct ChargeLink : Link {
    bool SendTo(std::uint8_t seat, const std::uint8_t* bytes, std::size_t size) override {
        if (!ChargeHistory::IsBatch(bytes, size)) return Link::SendTo(seat, bytes, size);
        peer->pending.push_back({now + 8, {bytes, bytes + size}});
        return true;
    }
};
}

int main() {
    ChargeLink a, b;
    a.peer = &b;
    b.peer = &a;
    RollbackSession left(a), right(b);
    CHECK(left.SetLocalChargePriority(true) && right.SetLocalChargePriority(true));
    CHECK(left.Begin(config(0), 0) && right.Begin(config(1), 0));
    auto pump = [&](unsigned now) {
        a.now = b.now = now;
        CHECK(left.Pump(now) && right.Pump(now));
    };
    for (unsigned i = 0; i < 32 && (!left.Ready() || !right.Ready()); ++i) pump(0);
    CHECK(left.Ready() && right.Ready());

    Packet firstBatch;
    ChargeSample local, remote;
    local.active = remote.active = 1;
    local.charge = 30;
    remote.charge = 60;
    for (unsigned frame = 0; frame < 3; ++frame) {
        CHECK(left.Capture({}, frame) && right.Capture({}, frame));
        pump(frame);
        const auto first = left.Prepare(), second = right.Prepare();
        CHECK(first.canAdvance && second.canAdvance && !first.predictedMask && !second.predictedMask);
        CHECK(left.CommitChargeFrame(frame, {local, {}}));
        CHECK(right.CommitChargeFrame(frame, {local, remote}));
        if (!frame) {
            CHECK(!a.pending.empty());
            firstBatch = a.pending.back();
            CHECK(ChargeHistory::IsBatch(firstBatch.bytes.data(), firstBatch.bytes.size()));
        }
        CHECK(left.Complete(first) && right.Complete(second));
        CHECK(left.ConfirmedThrough() == INVALID_FRAME);
    }
    pump(12);
    CHECK(left.RollbackFrame() == 0 && !left.Prepare().canAdvance);
    CHECK(right.RollbackFrame() == INVALID_FRAME && right.ConfirmedThrough() == 2);
    CHECK(left.Restored(0));
    CHECK(left.PredictionFrontier() == 3 && left.Frame() == 0);
    for (unsigned frame = 0; frame < 3; ++frame) {
        CHECK(!left.NeedsCapture() && !left.Prepare(true).canAdvance);
        CHECK(left.ConfirmedThrough() == INVALID_FRAME);
        const auto actual = left.ChargeInput(1, frame);
        CHECK(actual && actual->charge == remote.charge);
        const auto decision = left.Prepare();
        CHECK(decision.canAdvance && !decision.predictedMask);
        CHECK(left.CommitChargeFrame(frame, {local, *actual}));
        CHECK(left.Complete(decision));
    }
    CHECK(left.ConfirmedThrough() == 2 && left.Captures() == 3 && left.Corrections() == 1);
    CHECK(left.Frame() == 3 && left.NeedsCapture());
    // P2 runs two frames ahead. Its frame 512 reuses frame 0's slot
    // before P1's simulation clock has advanced a full window.
    remote.charge = 90;
    for (unsigned frame = 3; frame <= 512; ++frame) {
        const auto now = frame * 16;
        if (frame < 511) CHECK(left.Capture({}, now));
        CHECK(right.Capture({}, now));
        pump(now);
        if (frame < 511) {
            const auto step = left.Prepare();
            CHECK(step.canAdvance && left.CommitChargeFrame(frame, {local, remote}) && left.Complete(step));
        }
        const auto step = right.Prepare();
        CHECK(step.canAdvance && right.CommitChargeFrame(frame, {local, remote}) && right.Complete(step));
        if (frame == 512) {
            CHECK(!a.pending.empty());
            a.pending.push_back(a.pending.back());
        }
        pump(now + 8);
    }
    CHECK(left.Frame() == 511 && right.Frame() == 513 && left.ConfirmedThrough() == 510);
    CHECK(left.ChargeInput(1, 512) && *left.ChargeInput(1, 512) == remote);
    a.pending.push_back(firstBatch);
    pump(a.now + 1);
    CHECK(left.ChargeInput(1, 512) && *left.ChargeInput(1, 512) == remote);
    CHECK(!left.ChargeInput(1, 0) && left.ConfirmedThrough() == 510 && left.RollbackFrame() == INVALID_FRAME);

    auto restart = config(0);
    ++restart.sessionId;
    CHECK(left.Begin(restart, a.now) && left.LocalChargePriority() && left.Frame() == 0);
    a.pending.push_back(firstBatch);
    CHECK(left.Pump(a.now) && !left.ChargeInput(1, 0) && !left.ChargeInput(1, 512));
    std::puts("Charge-only rollback restored the exact-input prefix and reused all captures PASS");
}
