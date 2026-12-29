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
    std::puts("Charge-only rollback restored the exact-input prefix and reused all captures PASS");
}
