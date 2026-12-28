#pragma once

#include <eagler/netplay/NetplayCore.hpp>

namespace Netplay
{
// One driver per playing endpoint. Network input is drained between calls.
// The public cursor always names the next *live* frame, even while an earlier
// part of the world is being replayed across multiple host callbacks.
class FrameDriver
{
public:
    enum class AdvanceResult { WaitingForPeers, Waiting, Advanced, Stopped, Failed };
    enum class RestoreResult { Restored, RetiredStage, Failed };

    explicit FrameDriver(RollbackCore &core) : core_(core) {}
    FrameDriver(const FrameDriver &) = delete;
    FrameDriver &operator=(const FrameDriver &) = delete;

    void Reset();
    bool Reconcile();
    AdvanceResult Advance(std::uint32_t &next, bool confirmedOnly);

    bool Replaying() const { return nextReplay_ != INVALID_FRAME; }
    std::uint32_t NextReplayFrame() const { return nextReplay_; }
    std::uint32_t LastReplayFrame() const { return lastReplay_; }
    std::uint32_t ConfirmedFrame() const { return confirmed_; }

protected:
    virtual ~FrameDriver() = default;
    virtual bool Step(std::uint32_t frame, const FrameDecision &decision, bool replay) = 0;
    // Restore the world before replayFrom. A checkpoint may be earlier than
    // the first input mismatch. RetiredStage leaves the world untouched.
    virtual RestoreResult Restore(std::uint32_t mismatch, std::uint32_t last,
                                  std::uint32_t &replayFrom) = 0;
    virtual bool ContinueReplay(std::uint32_t) const { return true; }
    virtual void CommitCorrection() = 0;
    // A new, contiguous prefix of completed frames. Retryable network sends
    // keep their own cursor and may also be drained on an idle callback.
    virtual bool CommitConfirmed(std::uint32_t through) = 0;

private:
    bool Commit();
    bool Replay();

    RollbackCore &core_;
    std::uint32_t nextReplay_ = INVALID_FRAME;
    std::uint32_t lastReplay_ = INVALID_FRAME;
    std::uint32_t confirmed_ = INVALID_FRAME;
    bool stopped_ = false;
};
} // namespace Netplay
