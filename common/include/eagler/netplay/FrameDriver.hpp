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

    // Some titles finish a frame after drawing, others step synchronously.
    // Both paths use this cursor and the same contiguous confirmation rules.
    // The core owns simulated history. Only the discarded tail needs saving.
    class Timeline
    {
    public:
        std::uint32_t Next(const RollbackCore &core) const
        {
            const auto last = core.LastSimulatedFrame();
            return last == INVALID_FRAME ? 0 : last + 1;
        }
        std::uint32_t LiveFrame(const RollbackCore &core) const
        {
            return Replaying() ? lastReplay_ + 1 : Next(core);
        }
        std::uint32_t ReplayEnd() const { return Replaying() ? lastReplay_ + 1 : INVALID_FRAME; }
        // Per-frame journals can retire completed records inside a replay
        // slice. Other consumers wait for the entire correction to close.
        std::uint32_t ConfirmedPrefix(const RollbackCore &core) const;
        std::uint32_t Confirmed(const RollbackCore &core) const;
        // A title with a post-presentation repair pass may issue a bounded
        // speculative update before restoring. This never permits publication.
        enum class Recovery { BeforeStep, AfterPresent };
        FrameDecision Prepare(const RollbackCore &core, std::uint32_t frame,
                              bool confirmedOnly = false, Recovery recovery = Recovery::BeforeStep) const;
        bool Finish(RollbackCore &core, std::uint32_t frame, const FrameDecision &decision,
                    bool confirmedOnly = false, Recovery recovery = Recovery::BeforeStep) const;
        bool Rewind(RollbackCore &core, std::uint32_t first,
                    std::uint32_t checkpointSpan = INPUT_HISTORY_SIZE,
                    std::uint32_t auxiliaryMismatch = INVALID_FRAME);
        bool FinishCorrection(const RollbackCore &core, bool lifecycleBoundary = false);
        bool Replaying() const { return lastReplay_ != INVALID_FRAME; }
        std::uint32_t LastReplayFrame() const { return lastReplay_; }

    private:
        std::uint32_t lastReplay_ = INVALID_FRAME;
    };

    explicit FrameDriver(RollbackCore &core) : core_(core) {}
    FrameDriver(const FrameDriver &) = delete;
    FrameDriver &operator=(const FrameDriver &) = delete;

    void Reset();
    bool Reconcile();
    AdvanceResult Advance(std::uint32_t &next, bool confirmedOnly);

    bool Replaying() const { return timeline_.Replaying(); }
    std::uint32_t NextReplayFrame() const { return Replaying() ? timeline_.Next(core_) : INVALID_FRAME; }
    std::uint32_t LastReplayFrame() const { return timeline_.LastReplayFrame(); }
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
    Timeline timeline_;
    std::uint32_t confirmed_ = INVALID_FRAME;
    bool stopped_ = false;
};
} // namespace Netplay
