#include <eagler/netplay/ConfirmedInputWatchdog.hpp>
#include <eagler/netplay/FrameDriver.hpp>
#include <eagler/netplay/ScheduledInputSender.hpp>

#include <cassert>
#include <cstdio>

using namespace Netplay;

namespace {
using Bytes = std::vector<std::uint8_t>;
std::uint64_t now = 0;
unsigned clockReads = 0;
std::uint64_t Clock() { ++clockReads; return now; }

struct Link : PeerTransport
{
    struct Transmission {
        std::uint8_t peer;
        bool repair;
        Bytes wire;
        InputPacket Decode() const
        {
            InputPacket packet;
            assert(DecodeInputPacket(wire.data(), wire.size(), &packet));
            return packet;
        }
    };
    std::vector<Transmission> sent;
    bool reject = false, closeOnSend = false;
    bool open = true, failed = false, disconnected = false, recovering = false;
    bool IsOpen() const override { return open; }
    bool Failed() const override { return failed; }
    bool Disconnected() const override { return disconnected; }
    bool Recovering() const override { return recovering; }
    bool Poll(Bytes *) override { return false; }
    bool SendControl(const std::uint8_t *, std::size_t) override { assert(false); return false; }
    std::size_t BufferedAmount() const override { return 0; }
    bool SendTo(std::uint8_t peer, const std::uint8_t *p, std::size_t n) override
    {
        if (closeOnSend) open = false;
        if (!open || reject) return false;
        sent.push_back({peer, false, Bytes(p, p + n)});
        return true;
    }
    bool SendRepairTo(std::uint8_t peer, const std::uint8_t *p, std::size_t n) override
    {
        sent.push_back({peer, true, Bytes(p, p + n)});
        return true;
    }
};

void CheckDelivery()
{
    // P2 plays with P1 and P3. Only P1 loses the first frame.
    static RollbackCore local, slow, fast;
    CoreConfig cfg;
    cfg.sessionId = 321;
    cfg.playerCount = 3;
    cfg.localPlayer = 1;
    assert(local.Reset(cfg));
    cfg.localPlayer = 0;
    assert(slow.Reset(cfg));
    cfg.localPlayer = 2;
    assert(fast.Reset(cfg));
    assert(local.ScheduleLocalInput(0, 0x41));
    assert(fast.ScheduleLocalInput(0, 0x20));
    assert(slow.ScheduleLocalInput(0, 0x10));

    Link link;
    ScheduledInputSender sender;
    std::array<std::uint32_t, MAX_PLAYERS> remote{8, INVALID_FRAME, 13};
    const auto send = [&](std::uint64_t time) {
        now = time;
        link.sent.clear();
        assert(sender.Send(local, link, 0, 10, remote, Clock));
    };
    send(0);
    assert(link.sent.size() == 2 && link.sent[0].peer == 0 && link.sent[1].peer == 2);
    auto first = link.sent[0].Decode();
    assert(first.senderPlayer == 1 && first.senderFrame == 10 && first.latestFrame == 0);
    assert(first.sequence == 1 && first.ackSequence == 0 && first.frameAdvantage == 2);
    auto other = link.sent[1].Decode();
    assert(other.sequence == 2 && other.frameAdvantage == -3);
    assert(fast.ApplyInputPacket(other));
    const auto reply = fast.BuildInputPacket(1, 0, 99, 2);
    assert(local.ApplyInputPacket(reply));
    sender.ObservePacket(reply);
    sender.ObservePacket(fast.BuildInputPacket(1, 0, 90, 2));

    send(79);
    assert(link.sent.size() == 2 && link.sent[1].Decode().inputCount == 0);
    send(80);
    assert(link.sent.size() == 3 && sender.PacketsSent() == 6);
    assert(link.sent[0].peer == 0 && !link.sent[0].repair && link.sent[1].peer == 0 && link.sent[1].repair);
    assert(link.sent[0].wire == link.sent[1].wire && !link.sent[2].repair && link.sent[2].peer == 2);
    const auto repair = link.sent[1].Decode();
    assert(repair.sequence == 5 && repair.ackSequence == 99 && repair.inputs[0].buttons == 0x41);
    assert(repair.ackFrame == INVALID_FRAME && link.sent[2].Decode().ackFrame == 0);
    assert(fast.ApplyInputPacket(link.sent[2].Decode()));
    const auto ack = fast.BuildInputPacket(1, 0, 100, 6);
    assert(!ack.inputCount && local.ApplyInputPacket(ack));
    sender.ObservePacket(ack);
    sender.ObservePacket(reply); // an older payload cannot restart ACK repair
    assert(slow.ApplyInputPacket(repair) && slow.ConfirmedThrough(1) == 0);
    assert(slow.ApplyInputPacket(first) && slow.ConfirmedThrough(1) == 0);
    send(159);
    assert(link.sent.size() == 2);
    send(160);
    assert(link.sent.size() == 3 && link.sent[1].repair);
    assert(local.ApplyInputPacket(slow.BuildInputPacket(1, 0, 8, 5)));
    send(240);
    assert(link.sent.size() == 2 && link.sent[0].Decode().inputCount == 0);
    assert(local.ScheduleLocalInput(1, 0x42));
    sender.ResetSession();
    link.sent.clear();
    assert(sender.Send(local, link, 1, 2, remote, Clock));
    assert(link.sent.size() == 2 && link.sent[0].Decode().sequence == 1 && link.sent[0].Decode().ackSequence == 0);
    now += 80;
    link.sent.clear();
    assert(sender.Send(local, link, 1, 2, remote, nullptr));
    assert(link.sent.size() == 2);
    now += 80;
    sender.ResetRepairs();
    link.sent.clear();
    assert(sender.Send(local, link, 1, 2, remote, Clock));
    assert(link.sent.size() == 2 && link.sent[0].Decode().sequence == 5);
    now += 80;
    link.sent.clear();
    assert(sender.Send(local, link, 1, 2, remote, Clock));
    assert(link.sent.size() == 4 && link.sent[1].repair && link.sent[3].repair);
    assert(link.sent[0].wire == link.sent[1].wire && link.sent[2].wire == link.sent[3].wire);
    assert(sender.PacketsSent() == 20);
    link.sent.clear();
    sender.SendFinal(local, link, 0);
    assert(link.sent.empty());
    sender.SendFinal(local, link, 2);
    assert(link.sent.size() == 4 && !link.sent[0].repair && link.sent[1].repair);
    assert(link.sent[0].wire == link.sent[1].wire && link.sent[2].wire == link.sent[3].wire);
    assert(sender.PacketsSent() == 20);
    const auto reads = clockReads;
    link.reject = true;
    link.sent.clear();
    assert(!sender.Send(local, link, 1, 2, remote, Clock) && link.sent.empty());
    assert(clockReads == reads && sender.PacketsSent() == 20);
    // A blocked fast lane must not prevent the final reliable delivery to either peer.
    sender.SendFinal(local, link, 2);
    assert(link.sent.size() == 2 && link.sent[0].repair && link.sent[1].repair);
    assert(link.sent[0].peer == 0 && link.sent[1].peer == 2);
    for (const auto &tx : link.sent) {
        const auto packet = tx.Decode();
        assert(packet.latestFrame == 1 && packet.senderFrame == 2 && packet.inputs[0].buttons == 0x42);
    }
    bool broadcast = false;
    assert(sender.Broadcast(local, 1, 2, [&](const std::uint8_t *p, std::size_t n) {
        InputPacket packet;
        assert(!broadcast && DecodeInputPacket(p, n, &packet));
        assert(packet.senderFrame == 2 && packet.ackFrame == INVALID_FRAME);
        broadcast = true;
        return true;
    }));
    assert(broadcast);
    assert(sender.PacketsSent() == 21);

    // With a single opponent the broadcast can carry that opponent's ACK.
    cfg.playerCount = 2;
    cfg.localPlayer = 0;
    assert(local.Reset(cfg));
    cfg.localPlayer = 1;
    assert(fast.Reset(cfg));
    sender.ResetSession();
    assert(local.ScheduleLocalInput(0, 5) && fast.ScheduleLocalInput(0, 6));
    assert(local.ApplyInputPacket(fast.BuildInputPacket(0, 0, 1, 0)));
    assert(!sender.Broadcast(local, 0, 3, [](const auto *, auto) { return false; }));
    assert(sender.PacketsSent() == 21);
    assert(sender.Broadcast(local, 0, 3, [&](const std::uint8_t *p, std::size_t n) {
        InputPacket packet;
        assert(DecodeInputPacket(p, n, &packet));
        assert(packet.ackFrame == 0 && packet.sequence == 2 && packet.senderPlayer == 0);
        return fast.ApplyInputPacket(packet);
    }));
    assert(sender.PacketsSent() == 22 && fast.ConfirmedThrough(0) == 0);
}

void CheckRouteHandoff()
{
    // On process resume the old RTC channel can close between IsOpen and
    // SendTo. The next pump will report replacement, departure or failure.
    static RollbackCore local, remote;
    CoreConfig cfg;
    cfg.sessionId = 322;
    cfg.playerCount = 2;
    cfg.localPlayer = 0;
    assert(local.Reset(cfg));
    cfg.localPlayer = 1;
    assert(remote.Reset(cfg));
    assert(local.ScheduleLocalInput(0, 0x51));
    ScheduledInputSender sender;
    Link link;
    const auto attempt = [&] { return sender.Send(local, link, 0, 0, {}, nullptr); };
    link.closeOnSend = true;
    assert(link.IsOpen() && attempt() && !link.IsOpen());
    link.closeOnSend = false;
    link.open = true;
    link.reject = link.recovering = true;
    assert(attempt());
    link.failed = true;
    assert(!attempt());
    link.failed = false;
    link.disconnected = true;
    assert(!attempt());
    assert(link.sent.empty() && !sender.PacketsSent());
    assert(local.HasLocalCapture(0) && local.AcknowledgedLocalThrough(1) == INVALID_FRAME);
    link = {};
    assert(attempt() && sender.PacketsSent() == 1 && link.sent.size() == 1);
    const auto received = link.sent[0].Decode();
    assert(received.firstInputFrame == 0 && received.inputs[0].buttons == 0x51);
    assert(remote.ApplyInputPacket(received) && remote.ConfirmedThrough(0) == 0);
}

void CheckInputWait()
{
    // P2 has already received P1 to frame 20. P3 delivered frame 12 out
    // of order. The first missing input, not the highest seen frame, counts.
    for (const unsigned arrival : {14999u, 15001u})
    {
        RollbackCore core;
        CoreConfig config;
        config.playerCount = 3;
        config.localPlayer = 1;
        config.sessionId = 31;
        assert(core.Reset(config));
        FrameDriver::Timeline timeline;
        ConfirmedInputWait wait;
        for (unsigned frame = 0; frame <= 20; ++frame)
        {
            assert(core.ScheduleLocalInput(frame, 10 + frame));
            assert(core.SubmitRemoteInput(0, frame, 20 + frame) == RemoteInputResult::Accepted);
            if (frame != 11)
                assert(core.SubmitRemoteInput(2, frame, 30 + frame) == RemoteInputResult::Accepted);
            if (frame < 11)
                assert(timeline.Finish(core, frame, timeline.Prepare(core, frame, true), true));
        }
        assert(core.ConfirmedThrough(0) == 20 && core.ConfirmedThrough(2) == 10);
        assert(core.InputPresent(2, 12) && !timeline.Prepare(core, 11, true).canAdvance);
        assert(!wait.Observe(core, 0, false, 11));
        assert(!wait.Observe(core, 30000, true, 11)); // handshake just completed
        assert(!wait.Observe(core, 44999, true, 11));
        if (arrival >= 15000)
        {
            assert(wait.Observe(core, 45000, true, 11));
            assert(core.LastSimulatedFrame() == 10 && timeline.Confirmed(core) == 10);
        }
        assert(core.SubmitRemoteInput(2, 11, 41) == RemoteInputResult::Accepted);
        assert(!wait.Observe(core, 30000 + arrival, true, 11));
        // All required inputs are buffered, but the stage driver cannot
        // capture or step while a replacement has closed the route.
        assert(!wait.Observe(core, 50000, true, 11, true));
        assert(!wait.Observe(core, 64999, true, 11, true));
        assert(!wait.Observe(core, 65000, true, 11)); // reopened before the prompt
        assert(!wait.Observe(core, 65001, true, 11, true));
        assert(!wait.Observe(core, 80000, true, 11, true));
        assert(wait.Observe(core, 80001, true, 11, true));
        assert(wait.Observe(core, 89999, true, 11, true));
        assert(!wait.Observe(core, 90000, true, 11)); // buffered idle peer
        for (unsigned frame = 11; frame <= 20; ++frame)
        {
            const auto step = timeline.Prepare(core, frame, true);
            assert(step.canAdvance && !step.predictedMask);
            assert(step.inputs[0].buttons == 20 + frame && step.inputs[1].buttons == 10 + frame &&
                   step.inputs[2].buttons == 30 + frame);
            assert(timeline.Finish(core, frame, step, true));
        }
        assert(timeline.Confirmed(core) == 20 && core.Configuration().sessionId == 31);
        assert(!wait.Observe(core, 90000, true, 21));
        assert(wait.Observe(core, 105000, true, 21));
        wait.Reset();
        assert(!wait.Observe(core, 105001, true, 21));
    }
}

void CheckAckRepair()
{
    // P2 acknowledged P1, but every fast ACK from P1 is lost. With no
    // outstanding local data, P1 must still clear P2's retransmit window.
    RollbackCore local, remote;
    CoreConfig cfg;
    cfg.sessionId = 86;
    assert(local.Reset(cfg));
    cfg.localPlayer = 1;
    assert(remote.Reset(cfg));
    assert(local.ScheduleLocalInput(0, 13) && remote.ScheduleLocalInput(0, 37));
    assert(remote.ApplyInputPacket(local.BuildInputPacket(1, 0, 1, 0)));
    ScheduledInputSender sender;
    Link link;
    for (unsigned ms : {0, 79, 80, 120, 160})
    {
        now = ms;
        const auto packet = remote.BuildInputPacket(0, 0, ms + 1, 0);
        assert(local.ApplyInputPacket(packet));
        sender.ObservePacket(packet);
        link.sent.clear();
        assert(sender.Send(local, link, 0, 0, {}, Clock));
        assert(link.sent.size() == (ms == 80 ? 2u : 1u));
        for (const auto &tx : link.sent)
        {
            const auto ack = tx.Decode();
            assert(!ack.inputCount && ack.ackFrame == 0);
            if (tx.repair) assert(remote.ApplyInputPacket(ack));
        }
    }
    assert(remote.AcknowledgedLocalThrough(0) == 0);
}

void CheckLostAcknowledgements()
{
    // P3 receives P1's data but its return ACK is lost. Starting with no
    // ACK must keep frame zero repairable, just like losing the second ACK.
    for (const unsigned dropFrom : {0u, 2u})
    {
        std::array<RollbackCore, 3> peers;
        std::array<ScheduledInputSender, 3> senders;
        std::array<FrameDriver::Timeline, 3> timelines;
        for (unsigned i = 0; i < peers.size(); ++i)
        {
            CoreConfig config;
            config.sessionId = 42;
            config.playerCount = peers.size();
            config.localPlayer = i;
            assert(peers[i].Reset(config));
        }
        const unsigned oldest = dropFrom ? dropFrom - 1 : 0;
        const unsigned blocked = oldest + MAX_REDUNDANT_INPUTS;
        for (unsigned frame = 0; frame <= INPUT_HISTORY_SIZE + MAX_REDUNDANT_INPUTS; ++frame)
        {
            for (unsigned i = 0; i < peers.size(); ++i)
                assert(peers[i].ScheduleLocalInput(frame, 3 * frame + i + 1));
            const auto exchange = [&](bool drop) {
                std::array<Link, 3> links;
                for (unsigned i = 0; i < peers.size(); ++i)
                    assert(senders[i].Send(peers[i], links[i], frame, frame, {}, nullptr));
                for (const auto &link : links)
                    for (const auto &tx : link.sent)
                    {
                        auto packet = tx.Decode();
                        if (drop && packet.senderPlayer == 2 && tx.peer == 0)
                            packet.ackFrame = INVALID_FRAME;
                        if (drop && packet.senderPlayer == 0 && tx.peer == 2 && frame == blocked)
                        {
                            assert(packet.firstInputFrame == oldest);
                            assert(packet.inputs[0].buttons == 3 * oldest + 1);
                        }
                        assert(peers[tx.peer].ApplyInputPacket(packet));
                    }
            };
            exchange(frame >= dropFrom && frame <= blocked);
            if (frame == blocked)
            {
                assert(!timelines[2].Prepare(peers[2], frame, true).canAdvance);
                assert(timelines[1].Prepare(peers[1], frame, true).canAdvance);
                assert(peers[0].HasLocalCapture(oldest));
                exchange(true);
                exchange(false); // P3 can now acknowledge the outstanding window.
                assert(peers[0].AcknowledgedLocalThrough(2) == frame - 1);
                exchange(false); // P1 resends its existing capture.
            }
            for (unsigned i = 0; i < peers.size(); ++i)
            {
                const auto step = timelines[i].Prepare(peers[i], frame, true);
                assert(step.canAdvance && step.predictedMask == 0);
                for (unsigned j = 0; j < peers.size(); ++j)
                    assert(step.inputs[j].buttons == 3 * frame + j + 1);
                assert(timelines[i].Finish(peers[i], frame, step, true));
                assert(timelines[i].Confirmed(peers[i]) == frame);
            }
        }
    }

    // Three-seat broadcasts cannot name the recipient of an ACK. They
    // must still roll their redundant tail past the first packet window.
    RollbackCore source;
    CoreConfig config;
    config.sessionId = 43;
    config.playerCount = 3;
    assert(source.Reset(config));
    ScheduledInputSender sender;
    for (unsigned frame = 0; frame <= INPUT_HISTORY_SIZE; ++frame)
    {
        assert(source.ScheduleLocalInput(frame, frame + 1));
        assert(sender.Broadcast(source, frame, frame, [&](const auto *data, auto size) {
            InputPacket packet;
            return DecodeInputPacket(data, size, &packet) && packet.ackFrame == INVALID_FRAME &&
                packet.latestFrame == frame && packet.inputCount && packet.inputs[packet.inputCount - 1].buttons == frame + 1;
        }));
    }
}
} // namespace

int main()
{
    CheckDelivery();
    CheckRouteHandoff();
    CheckInputWait();
    CheckLostAcknowledgements();
    CheckAckRepair();
    std::puts("per-peer ACK, repair, retirement and wait/resume: PASS");
}
