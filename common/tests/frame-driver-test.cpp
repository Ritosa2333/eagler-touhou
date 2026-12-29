#include <eagler/netplay/FrameDriver.hpp>

#include <cassert>
#include <vector>

using namespace Netplay;
using Result = FrameDriver::AdvanceResult;

namespace
{
using Inputs = std::array<FrameInput, MAX_PLAYERS>;

// Each seat owns a real capture timeline. Delay the encoded packets at the
// receiver, without asking the receiver to synthesize a replacement sample.
struct Match final : FrameDriver
{
    RollbackCore &local;
    RollbackCore peers[2];
    std::uint32_t next = 0, state = 0, slice = 0;
    std::uint32_t steps = 0, replays = 0, restores = 0, corrections = 0;
    std::array<std::uint32_t, 8> before{};
    std::array<Inputs, 8> tape{};
    std::vector<Inputs> published;
    bool stop = false;
    RestoreResult restore = RestoreResult::Restored;

    explicit Match(RollbackCore &core) : FrameDriver(core), local(core)
    {
        Start();
    }
    void Start(bool predict = true)
    {
        CoreConfig config{};
        config.sessionId = 71;
        config.playerCount = 3;
        config.maxRollbackFrames = 5;
        config.allowPrediction = predict;
        assert(local.Reset(config));
        for (auto &peer : peers)
        {
            ++config.localPlayer;
            assert(peer.Reset(config));
        }
        Reset();
        next = state = 0;
        published.clear();
    }
    void Capture(std::uint32_t frame)
    {
        assert(local.ScheduleLocalInput(frame, frame + 11));
        assert(peers[0].ScheduleLocalInput(frame, frame < 2 ? 1 : 4));
        FrameInput drag(frame == 1 ? 8 : 0);
        drag.analogMode = AnalogMode::DirectTouchDelta;
        drag.x = float(frame);
        drag.y = -float(frame);
        assert(peers[1].ScheduleLocalInput(frame, drag));
    }
    void Receive(std::uint8_t player, std::uint32_t latest)
    {
        const auto packet = peers[player - 1].BuildInputPacket(0, latest, latest + 1, 0);
        std::vector<std::uint8_t> bytes;
        assert(EncodeInputPacket(packet, &bytes));
        InputPacket received;
        assert(DecodeInputPacket(bytes.data(), bytes.size(), &received));
        assert(received.senderPlayer == player && received.latestFrame == latest);
        assert(received.firstInputFrame == 0 && received.inputCount == latest + 1);
        for (std::uint32_t i = 0; i <= latest; ++i)
            assert(received.inputs[i] == peers[player - 1].LocalInput(i));
        assert(local.ApplyInputPacket(received));
    }
    bool Step(std::uint32_t frame, const FrameDecision &decision, bool replay) override
    {
        assert(replay == Replaying());
        if (replay)
            ++replays;
        else
            ++steps;
        if (stop)
            return false;
        before.at(frame) = state;
        tape.at(frame) = decision.inputs;
        for (const auto &input : decision.inputs)
            state = state * 31 + input.buttons + static_cast<std::uint32_t>(input.x);
        return true;
    }
    RestoreResult Restore(std::uint32_t mismatch, std::uint32_t last,
                          std::uint32_t &from) override
    {
        assert(last >= mismatch);
        ++restores;
        if (restore == RestoreResult::Restored)
        {
            // The saved world may predate the first mismatching input.
            from = mismatch & ~1u;
            state = before.at(from);
        }
        return restore;
    }
    bool ContinueReplay(std::uint32_t count) const override { return !slice || count < slice; }
    void CommitCorrection() override
    {
        assert(!Replaying() && local.LastSimulatedFrame() == next - 1);
        ++corrections;
    }
    bool CommitConfirmed(std::uint32_t through) override
    {
        assert(!Replaying() && through < next && through >= published.size());
        while (published.size() <= through)
        {
            Inputs inputs;
            assert(local.ConfirmedInputs(published.size(), &inputs));
            assert(inputs == tape.at(published.size()));
            published.push_back(inputs);
        }
        return true;
    }
    void First()
    {
        Capture(0);
        Receive(1, 0);
        assert(Advance(next, false) == Result::WaitingForPeers);
        assert(!steps && !next && published.empty());
        Receive(2, 0);
        assert(Advance(next, false) == Result::Advanced);
        assert(steps == 1 && next == 1 && published.size() == 1);
    }
};

void delayed(std::uint32_t slice)
{
    RollbackCore reference, test;
    Match onTime(reference), late(test);
    late.slice = slice;
    onTime.First();
    late.First();
    for (std::uint32_t f = 1; f <= 5; ++f)
    {
        onTime.Capture(f);
        onTime.Receive(1, f);
        onTime.Receive(2, f);
        assert(onTime.Advance(onTime.next, false) == Result::Advanced);
        late.Capture(f);
        assert(late.Advance(late.next, true) == Result::Waiting);
        assert(late.Advance(late.next, false) == Result::Advanced);
    }
    late.Capture(6);
    assert(late.Advance(late.next, false) == Result::Waiting);
    assert(late.state != onTime.state && late.published.size() == 1);
    late.Receive(1, 5);
    assert(test.RollbackFrame() == 2);
    assert(late.Advance(late.next, false) == Result::Waiting);
    if (slice)
    {
        assert(late.Reconcile() && late.Replaying());
        assert(late.NextReplayFrame() == 2 + slice && late.LastReplayFrame() == 5);
        assert(test.LastSimulatedFrame() == late.NextReplayFrame() - 1);
        assert(late.Advance(late.next, false) == Result::Waiting);
        assert(late.published.size() == 1 && !late.corrections);
    }
    late.Receive(2, 5);
    assert(test.RollbackFrame() == 1);
    do
    {
        assert(late.next == 6 && late.published.size() == 1 && !late.corrections);
        assert(late.Reconcile());
    } while (late.Replaying());
    assert(late.state == onTime.state && late.tape == onTime.tape);
    assert(late.published == onTime.published && late.ConfirmedFrame() == 5);
    assert(late.steps == 6 && late.corrections == 1 && late.restores == (slice ? 2 : 1));
    assert(late.replays == 6 + slice);
    assert(test.HasLocalCapture(6) && test.LocalInput(6).buttons == 17);
    late.Receive(2, 5);
    assert(late.Reconcile() && late.corrections == 1 && late.published.size() == 6);
    std::uint32_t stale = 5;
    assert(late.Advance(stale, false) == Result::Failed && late.steps == 6);
}

void acrossStage(Match::RestoreResult restore)
{
    RollbackCore reference, test;
    Match onTime(reference), late(test);
    onTime.First();
    late.First();
    for (std::uint32_t frame = 1; frame <= 3; ++frame)
    {
        for (auto *game : {&onTime, &late})
        {
            assert(game->local.ScheduleLocalInput(frame, frame + 11));
            assert(game->peers[0].ScheduleLocalInput(frame, frame + 1));
            assert(game->peers[1].ScheduleLocalInput(frame, 0));
            if (game == &onTime)
                game->Receive(1, frame);
            game->Receive(2, frame);
            assert(game->Advance(game->next, false) == Result::Advanced);
        }
        assert(onTime.tape[frame][1].buttons == frame + 1);
        assert(late.tape[frame][1].buttons == 1);
    }
    late.Receive(1, 3);
    assert(test.RollbackFrame() == 1 && test.ConfirmedThroughAllRemotes() == 3);
    assert(late.ConfirmedFrame() == 0 && late.published.size() == 1);
    late.restore = restore;
    if (restore == Match::RestoreResult::Restored)
    {
        assert(late.Reconcile());
        assert(late.state == onTime.state && late.tape == onTime.tape);
        assert(late.published == onTime.published && late.ConfirmedFrame() == 3);
        return;
    }
    const auto previous = late.state;
    assert(!late.Reconcile() && !late.Reconcile());
    assert(late.Advance(late.next, false) == Result::Stopped);
    assert(late.restores == 1 && !late.corrections && !late.replays);
    assert(late.state == previous && late.ConfirmedFrame() == 0 && late.published.size() == 1);
    Inputs inputs;
    assert(test.RollbackFrame() == 1 && !test.ConfirmedInputs(1, &inputs));
}

void confirmedOnly()
{
    RollbackCore core;
    Match game(core);
    game.Start(false);
    game.First();
    game.Capture(1);
    game.Capture(2);
    game.Receive(1, 2);
    assert(game.Advance(game.next, false) == Result::Waiting && game.steps == 1);
    game.Receive(2, 2);
    assert(game.Reconcile() && game.ConfirmedFrame() == 0);
    assert(game.Advance(game.next, false) == Result::Advanced && game.ConfirmedFrame() == 1);
    assert(game.Advance(game.next, false) == Result::Advanced && game.ConfirmedFrame() == 2);
    assert(game.published.size() == 3 && !game.restores && !game.corrections);
}

void idleConfirmation()
{
    RollbackCore core;
    Match game(core);
    game.First();
    assert(core.ScheduleLocalInput(1, 9));
    assert(game.Advance(game.next, false) == Result::Advanced);
    assert(game.published.size() == 1);
    for (std::uint8_t peer = 1; peer <= 2; ++peer)
        assert(core.SubmitRemoteInput(peer, 1, game.tape[1][peer]) ==
               RemoteInputResult::PredictionCorrect);
    assert(game.Reconcile() && game.Reconcile());
    assert(game.published.size() == 2 && game.steps == 2 && !game.corrections);
}

void stopped()
{
    RollbackCore core;
    Match game(core);
    game.First();
    game.Capture(1);
    game.stop = true;
    assert(game.Advance(game.next, false) == Result::Stopped);
    assert(game.Advance(game.next, false) == Result::Stopped);
    assert(game.steps == 2 && game.next == 1 && core.LastSimulatedFrame() == 0);
    assert(game.published.size() == 1 && !game.Reconcile());
    game.Start();
    assert(game.ConfirmedFrame() == INVALID_FRAME && !game.Replaying());
    game.stop = false;
    game.Capture(0);
    game.Receive(1, 0);
    game.Receive(2, 0);
    assert(game.Advance(game.next, true) == Result::Advanced && game.published.size() == 1);
    game.Capture(1);
    assert(game.Advance(game.next, false) == Result::Advanced);
    game.Receive(2, 1);
    game.restore = FrameDriver::RestoreResult::Failed;
    assert(!game.Reconcile() && !game.corrections && game.published.size() == 1);
    assert(game.Advance(game.next, false) == Result::Stopped);
}
} // namespace

int main()
{
    delayed(0);
    delayed(1);
    delayed(3);
    acrossStage(FrameDriver::RestoreResult::Restored);
    acrossStage(FrameDriver::RestoreResult::RetiredStage);
    acrossStage(FrameDriver::RestoreResult::Failed);
    confirmedOnly();
    idleConfirmation();
    stopped();
}
