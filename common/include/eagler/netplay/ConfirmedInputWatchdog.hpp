#pragma once

#include <eagler/netplay/NetplayCore.hpp>

#include <array>
#include <cstdint>

namespace Netplay
{
// Per-peer liveness guard for the authoritative confirmed-input frontier.
// The timer only measures progress. An expired clock is not a departure.
class ConfirmedInputWatchdog
{
public:
    static constexpr std::uint64_t DefaultTimeoutMs = 15'000;

    void Disarm()
    {
        armed_ = false;
    }

    bool Observe(std::uint32_t confirmedFrame, std::uint64_t nowMs,
                 std::uint64_t timeoutMs = DefaultTimeoutMs)
    {
        if (!armed_)
        {
            armed_ = true;
            lastConfirmedFrame_ = confirmedFrame;
            lastAdvanceMs_ = nowMs;
            return false;
        }

        if (confirmedFrame != lastConfirmedFrame_)
        {
            lastConfirmedFrame_ = confirmedFrame;
            lastAdvanceMs_ = nowMs;
            return false;
        }

        return nowMs - lastAdvanceMs_ >= timeoutMs;
    }

    bool Armed() const { return armed_; }
    std::uint32_t LastConfirmedFrame() const { return lastConfirmedFrame_; }
    std::uint64_t LastAdvanceMs() const { return lastAdvanceMs_; }

private:
    bool armed_ = false;
    std::uint32_t lastConfirmedFrame_ = 0;
    std::uint64_t lastAdvanceMs_ = 0;
};

// One clock per required seat, outside rollback state. A room keeps sending
// captured input while the host offers a local exit. The frame driver alone
// decides whether an already buffered or predictable frame can advance.
class ConfirmedInputWait
{
public:
    void Reset() { clocks_ = {}; }

    // With no particular frame requested the channel caller decides when
    // input is due. Synchronous drivers know the next required frame.
    bool Observe(const RollbackCore &core, std::uint64_t nowMs, bool expectsInput,
                 std::uint32_t next = INVALID_FRAME, bool recovering = false,
                 std::uint64_t timeoutMs = ConfirmedInputWatchdog::DefaultTimeoutMs)
    {
        const auto &config = core.Configuration();
        bool waiting = false;
        for (std::uint8_t peer = 0; peer < config.playerCount; ++peer)
        {
            if (peer == config.localPlayer) continue;
            auto &clock = clocks_[peer];
            const auto confirmed = core.ConfirmedThrough(peer);
            // A replacement route may temporarily close an already open
            // gate. Do not arm an unstarted game or reset an existing wait.
            // Buffered inputs suppress the prompt only while the stage
            // driver can use them. Route replacement can block capture too.
            if ((!expectsInput && !(recovering && clock.Armed())) ||
                (!recovering && next != INVALID_FRAME && confirmed != INVALID_FRAME && confirmed >= next))
                clock.Disarm();
            else if (clock.Observe(confirmed, nowMs, timeoutMs))
                waiting = true;
        }
        return waiting;
    }

private:
    std::array<ConfirmedInputWatchdog, MAX_PLAYERS> clocks_{};
};
} // namespace Netplay
