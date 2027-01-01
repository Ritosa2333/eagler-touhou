#pragma once

#include <eagler/netplay/FramePacingPolicy.hpp>
#include <eagler/netplay/InputRepairBudget.hpp>
#include <eagler/netplay/NetplayCore.hpp>
#include <eagler/netplay/PeerTransport.hpp>

#include <array>
#include <cstdint>
#include <vector>

namespace Netplay
{
// For stage drivers that already scheduled the local sample. Rebuild the
// redundant wire packet on a retry without touching capture or simulation.
// These sessions share one sequence across peers but repair each peer's
// missing input independently.
class ScheduledInputSender
{
public:
    void ResetSession()
    {
        sequence_ = 1;
        received_ = 0;
        ResetRepairs();
    }

    void ResetRepairs() { repairs_ = {}; }
    // Only the newest accepted packet from this peer can request or cancel
    // an ACK repair. A duplicate on the reliable lane may arrive much later.
    void ObservePacket(const InputPacket &packet)
    {
        if (packet.senderPlayer >= MAX_PLAYERS) return;
        if (packet.sequence > received_) received_ = packet.sequence;
        auto &peer = repairs_[packet.senderPlayer];
        if (static_cast<std::int32_t>(packet.sequence - peer.received) > 0)
        {
            peer.received = packet.sequence;
            peer.needsAck = packet.inputCount != 0;
        }
    }
    std::uint32_t PacketsSent() const { return sent_; }

    bool Send(const RollbackCore &core, PeerTransport &transport, std::uint32_t frame,
              std::uint32_t senderFrame, const std::array<std::uint32_t, MAX_PLAYERS> &peerFrames,
              std::uint64_t (*repairClock)())
    {
        const auto &config = core.Configuration();
        for (std::uint8_t peer = 0; peer < config.playerCount; ++peer)
        {
            if (peer == config.localPlayer) continue;
            // Before the first ACK, the repair window still starts at zero.
            // The core also supports ACK-less broadcasts, whose rolling tail
            // would otherwise discard that first gap on a per-peer route.
            const auto latest = core.AcknowledgedLocalThrough(peer) == INVALID_FRAME &&
                                frame >= MAX_REDUNDANT_INPUTS
                ? static_cast<std::uint32_t>(MAX_REDUNDANT_INPUTS - 1)
                : frame;
            auto packet = Build(core, peer, latest, senderFrame);
            if (peerFrames[peer] != INVALID_FRAME)
                packet.frameAdvantage = static_cast<std::int16_t>(
                    FramePacingPolicy::SignedFrameDelta(senderFrame, peerFrames[peer]));
            std::vector<std::uint8_t> wire;
            if (!EncodeInputPacket(packet, &wire)) return false;
            if (!transport.SendTo(peer, wire.data(), wire.size()))
            {
                // The route can close after the driver checks IsOpen. Let the
                // next pump resolve replacement or departure. The capture is
                // still unacknowledged and will be retried on the new route.
                return !transport.Failed() && !transport.Disconnected() &&
                       (!transport.IsOpen() || transport.Recovering());
            }
            if (repairClock)
            {
                auto &repair = repairs_[peer];
                // As in SessionChannel, an idle sender may still owe an ACK.
                // Share the same 80 ms budget with the unacknowledged tail.
                const bool ackOnly = !packet.inputCount && repair.needsAck && packet.ackFrame != INVALID_FRAME;
                const auto first = ackOnly ? core.AcknowledgedLocalThrough(peer) + 1 : packet.firstInputFrame;
                if (repair.budget.ShouldRepair(first, packet.inputCount || ackOnly, repairClock()))
                    transport.SendRepairTo(peer, wire.data(), wire.size());
            }
            ++sent_;
        }
        return true;
    }

    // At retirement both lanes get the last input even if one send fails.
    void SendFinal(const RollbackCore &core, PeerTransport &transport, std::uint32_t nextFrame)
    {
        if (!nextFrame) return;
        const auto &config = core.Configuration();
        for (std::uint8_t peer = 0; peer < config.playerCount; ++peer)
        {
            if (peer == config.localPlayer) continue;
            const auto packet = Build(core, peer, nextFrame - 1, nextFrame);
            std::vector<std::uint8_t> wire;
            if (!EncodeInputPacket(packet, &wire)) continue;
            transport.SendTo(peer, wire.data(), wire.size());
            transport.SendRepairTo(peer, wire.data(), wire.size());
        }
    }

    // A broadcast reaches every other seat. With three seats an ACK for the
    // first peer would incorrectly retire the other peer's input as well.
    template<class SendBytes>
    bool Broadcast(const RollbackCore &core, std::uint32_t frame, std::uint32_t senderFrame,
                   SendBytes send)
    {
        const auto &config = core.Configuration();
        auto packet = Build(core, config.localPlayer == 0 ? 1 : 0, frame, senderFrame);
        if (config.playerCount > 2) packet.ackFrame = INVALID_FRAME;
        std::vector<std::uint8_t> wire;
        if (!EncodeInputPacket(packet, &wire) || !send(wire.data(), wire.size())) return false;
        ++sent_;
        return true;
    }

private:
    InputPacket Build(const RollbackCore &core, std::uint8_t peer, std::uint32_t frame,
                      std::uint32_t senderFrame)
    {
        auto packet = core.BuildInputPacket(peer, frame, sequence_++, received_);
        packet.senderFrame = senderFrame;
        return packet;
    }

    struct Repair
    {
        InputRepairBudget budget;
        std::uint32_t received = 0;
        bool needsAck = false;
    };
    std::array<Repair, MAX_PLAYERS> repairs_{};
    std::uint32_t sequence_ = 1;
    std::uint32_t received_ = 0;
    std::uint32_t sent_ = 0; // Lifetime diagnostic, including earlier sessions.
};
} // namespace Netplay
