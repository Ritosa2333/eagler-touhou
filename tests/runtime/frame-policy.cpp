// Sample one missing remote input at the actual point where the title can
// predict it. Each target links its own protocol and its production adapter.
#include <cassert>
#include <cstdio>
#include <eagler/netplay/FrameDriver.hpp>

#if FRAME_GAME >= 1 && FRAME_GAME <= 4
#include "../../common/families/pc98/rollback-bridge.cpp"
namespace {
bool advance() {
    // Mirror each Web queue's input mask, tap horizon and worker handoff.
    struct Profile { unsigned players, limit, held, directions, horizon; };
    constexpr Profile profile = FRAME_GAME == 1 ? Profile{2, 8, 15, 3, 6} :
                                FRAME_GAME == 2 ? Profile{3, 6, 0x41f, 15, 2} :
                                FRAME_GAME == 3 ? Profile{2, 16, 13935, 3, 16} :
                                                  Profile{3, 12, 32 | 64 | 2048 | 15, 15, 3};
    auto *state = pc98_rollback_create(profile.players, 0, profile.limit, profile.held,
                                      profile.directions, profile.horizon);
    assert(state);
    const auto finish = [&](unsigned frame) {
        if (FRAME_GAME == 4) {
            const auto mask = pc98_rollback_predicted(state);
            const auto local = pc98_rollback_buttons(state, 0);
            assert(pc98_rollback_begin_dispatched(state, frame));
            for (unsigned seat = 0; seat < profile.players; ++seat)
                pc98_rollback_set_decision(state, seat, seat ? 0 : local, 0, 0, 0, 0, (mask >> seat) & 1);
        }
        if (FRAME_GAME == 2 || FRAME_GAME == 3) assert(pc98_rollback_commit(state, frame));
        else assert(pc98_rollback_commit_dispatched(state, frame));
        if (FRAME_GAME == 4) pc98_rollback_refresh(state);
    };
    for (unsigned frame = 0; frame < 2; ++frame) {
        assert(pc98_rollback_local(state, frame, 0, 0, 0, 0, 0));
        for (unsigned seat = 1; seat < profile.players; ++seat)
            assert(pc98_rollback_remote(state, seat, frame, 0, 0, 0, 0, 0) == 0);
        assert(pc98_rollback_prepare(state, frame));
        finish(frame);
    }
    assert(pc98_rollback_local(state, 2, 1, 0, 0, 0, 0));
    if (FRAME_GAME == 3) assert(!pc98_rollback_prepare_exact(state, 2));
    const bool advanced = FRAME_GAME == 3 ? pc98_rollback_prepare_present(state, 2)
                                          : pc98_rollback_prepare(state, 2);
    if (advanced) {
        assert(pc98_rollback_buttons(state, 0) == 1);
        finish(2);
    }
    assert(pc98_rollback_settled(state) == 1);
    pc98_rollback_destroy(state);
    return advanced;
}
}
#elif FRAME_GAME == 6 || FRAME_GAME == 7
namespace {
class Driver final : public Netplay::FrameDriver {
public:
    using FrameDriver::FrameDriver;
    bool Step(unsigned, const Netplay::FrameDecision&, bool) override { return true; }
    RestoreResult Restore(unsigned, unsigned, unsigned&) override { return RestoreResult::Failed; }
    void CommitCorrection() override {}
    bool CommitConfirmed(unsigned) override { return true; }
};
bool advance() {
    Netplay::RollbackCore local, remote;
    Netplay::CoreConfig setup{};
    setup.sessionId = 67;
    setup.playerCount = 2;
    setup.maxRollbackFrames = 5;
    setup.allowPrediction = true;
    assert(local.Reset(setup));
    setup.localPlayer = 1;
    assert(remote.Reset(setup));
    assert(local.ScheduleLocalInput(0, {}) && remote.ScheduleLocalInput(0, {}));
    std::vector<std::uint8_t> bytes;
    Netplay::InputPacket wire;
    assert(Netplay::EncodeInputPacket(remote.BuildInputPacket(0, 0, 1, 0), &bytes));
    assert(Netplay::DecodeInputPacket(bytes.data(), bytes.size(), &wire));
    assert(local.ApplyInputPacket(wire));
    Driver driver(local);
    unsigned frame = 0;
    assert(driver.Advance(frame, false) == Driver::AdvanceResult::Advanced);
    assert(local.ScheduleLocalInput(1, {}));
    const auto result = driver.Advance(frame, false);
    assert(result == Driver::AdvanceResult::Advanced || result == Driver::AdvanceResult::Waiting);
    return result == Driver::AdvanceResult::Advanced;
}
}
#elif FRAME_GAME == 8
#include "NetplayRuntime.hpp"
namespace {
bool advance() {
    using namespace th08::multiplayer;
    SessionSetup setup;
    setup.version = 4;
    setup.configured = true;
    setup.session_id = 8;
    setup.seed = 1;
    setup.build[0] = 1;
    setup.player_count = 2;
    setup.characters[1] = 7;
    NetplayRuntime host, peer;
    assert(host.Reset(setup));
    setup.local_player = 1;
    assert(peer.Reset(setup));
    for (auto phase : {Netplay::SessionPhase::Hello, Netplay::SessionPhase::Ready}) {
        assert(host.ApplySession(peer.SessionPacket(phase)) == Netplay::SessionPacketResult::Accepted);
        assert(peer.ApplySession(host.SessionPacket(phase)) == Netplay::SessionPacketResult::Accepted);
        if (phase == Netplay::SessionPhase::Hello) assert(host.MarkReady() && peer.MarkReady());
    }
    assert(host.CaptureLocal(0, {}));
    assert(host.SubmitRemote(1, 0, {}) == Netplay::RemoteInputResult::Accepted);
    assert(host.MarkSimulated(0, host.Prepare(0)) && host.SetWorldReady(true));
    assert(host.CaptureLocal(1, {}));
    return host.Prepare(1).canAdvance;
}
}
#elif FRAME_GAME == 9
#define TH09_SESSION_FIXTURE_ONLY
#include "../th09/session.cpp"
namespace {
bool advance() {
    Link a, b;
    a.peer = &b;
    b.peer = &a;
    RollbackSession host(a), peer(b);
    assert(host.Begin(config(0), 0) && peer.Begin(config(1), 0));
    for (unsigned i = 0; i < 32 && (!host.Ready() || !peer.Ready()); ++i)
        assert(host.Pump(0) && peer.Pump(0));
    assert(host.Ready() && peer.Ready() && host.Capture({}, 0));
    return host.Prepare().canAdvance;
}
}
#elif FRAME_GAME == 10
#include "NetplayRuntime.hpp"
namespace {
bool advance() {
    using namespace th10::multiplayer;
    SessionSetup setup{};
    setup.version = 5;
    setup.build[0] = 1;
    setup.playerCount = 2;
    setup.seed = 10;
    setup.loadouts[1] = {1, 2};
    setup.configured = true;
    NetplayRuntime host, peer;
    assert(host.Reset(setup, 108));
    setup.localPlayer = 1;
    assert(peer.Reset(setup, 108));
    assert(host.ApplySession(peer.Hello()) == Netplay::SessionPacketResult::Accepted);
    assert(peer.ApplySession(host.Hello()) == Netplay::SessionPacketResult::Accepted);
    host.MarkLocalReady();
    peer.MarkLocalReady();
    assert(host.ApplySession(peer.Ready()) == Netplay::SessionPacketResult::Accepted);
    assert(peer.ApplySession(host.Ready()) == Netplay::SessionPacketResult::Accepted);
    assert(host.CanStart() && peer.CanStart() && host.CaptureLocal(0, {}));
    return host.Prepare(0).canAdvance;
}
}
#elif FRAME_GAME == 11 || FRAME_GAME == 12 || FRAME_GAME == 15
#include "frame-match.hpp"
namespace {
#if FRAME_GAME == 11
using namespace th11::multiplayer;
#elif FRAME_GAME == 12
using namespace th12::multiplayer;
#else
using namespace th15::multiplayer;
#endif
bool advance() {
    SessionSetup setup;
#if FRAME_GAME != 15
    setup.version = SessionSetup::Version;
#endif
    FrameTest::Match<NetplayRuntime, SessionSetup> match(2, 0, setup);
    match.capture(0);
    match.receive(0);
    match.step(0, false);
    auto& host = match.local();
#if FRAME_GAME != 15
    assert(host.SetCommitLimit(0) && host.SetWorldReady(true));
#endif
    match.capture(1);
    return host.Prepare(1).canAdvance;
}
}
#elif FRAME_GAME == 13
#include "NetplayRuntime.hpp"
namespace {
bool advance() {
    using namespace th13::multiplayer;
    SessionSetup setup;
    setup.version = SessionSetup::Version;
    setup.session_id = 13;
    setup.build[0] = 1;
    setup.mode = 2;
    setup.automatic = false;
    NetplayRuntime host;
    assert(host.Reset(setup));
    host.SetLocalSimulation(true);
    assert(host.Capture(0, {}, 0));
    assert(host.SubmitRemote(1, 0, {}) == Netplay::RemoteInputResult::Accepted);
    assert(host.MarkSimulated(0, host.Prepare(0)) && host.Capture(1, {}, 1));
    return host.Prepare(1).canAdvance;
}
}
#elif FRAME_GAME == 17
#include "../th17/peer-link.hpp"
namespace {
using namespace th17::multiplayer;
struct Stage final : World {
    bool can_predict(bool missing_touch = false) const override { return !missing_touch; }
    bool capture(unsigned) override { return true; }
    bool step(unsigned, const Netplay::FrameDecision&) override { return true; }
    bool restore(unsigned) override { return false; }
    bool confirm(unsigned, const std::array<Netplay::FrameInput, Netplay::MAX_PLAYERS>&) override { return true; }
};
bool advance() {
    Link a, b;
    a.links[1] = &b;
    b.links[0] = &a;
    Session host(a), peer(b);
    SessionSetup setup;
    setup.room = 17;
    setup.build[0] = 1;
    assert(host.begin(setup, 0));
    setup.local = 1;
    assert(peer.begin(setup, 0));
    for (unsigned i = 0; i < 24; ++i)
        assert(host.pump(17 * i) && peer.pump(17 * i));
    assert(host.capture_input({}, 420) && peer.capture_input({}, 420));
    assert(host.pump(437) && peer.pump(437));
    Stage world;
    assert(host.tick(world) == Session::Tick::Advanced);
    assert(host.capture_input({}, 454));
    const auto result = host.tick(world);
    assert(result != Session::Tick::Failed);
    return result == Session::Tick::Advanced;
}
}
#elif FRAME_GAME == 19
#include "BattleInputs.hpp"
namespace {
bool advance() {
    using namespace th19::native;
    BattleInputs battle;
    Match match;
    std::array<Input, 2> inputs{};
    bool speculative = false;
    assert(battle.reset(match, 0) && battle.capture(0, {1}));
    const bool advanced = battle.prepare(0, inputs, speculative);
    if (advanced) {
        assert(speculative && inputs[0] == Input{1} && inputs[1] == Input{});
        assert(battle.timeline.Finish(battle.core, 0, battle.decision));
        assert(battle.timeline.Confirmed(battle.core) == Netplay::INVALID_FRAME);
    }
    return advanced;
}
}
#elif FRAME_GAME == 128
// The exported functions are the exact entrypoints called by the author peer.
// TH128 sends JSON, so this probe needs no binary packet fixture.
#include "../../ports/th128-mp/transport/frames.cpp"
namespace {
bool advance() {
    auto* frames = th128_frames_create(3, 1, 0, 2);
    assert(frames && th128_frames_put(frames, 1, 0, 1));
    assert(th128_frames_put(frames, 0, 0, 32));
    const bool advanced = th128_frames_prepare(frames, 0, false);
    if (advanced) {
        assert(th128_frames_buttons(frames, 1) == 1);
        assert(th128_frames_finish(frames, 0));
        assert(th128_frames_confirmed(frames) == Netplay::INVALID_FRAME);
    }
    th128_frames_close(frames);
    return advanced;
}
}
#else
#error Missing frame policy fixture
#endif

int main() {
    std::puts(advance() ? "advance" : "wait");
}
