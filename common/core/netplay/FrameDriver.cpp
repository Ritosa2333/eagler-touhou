#include <eagler/netplay/FrameDriver.hpp>

#include <algorithm>

namespace Netplay
{
void FrameDriver::Reset()
{
    nextReplay_ = lastReplay_ = confirmed_ = INVALID_FRAME;
    stopped_ = false;
}

bool FrameDriver::Commit()
{
    const auto remote = core_.ConfirmedThroughAllRemotes();
    const auto local = core_.ConfirmedThrough(core_.Configuration().localPlayer);
    const auto last = core_.LastSimulatedFrame();
    if (remote == INVALID_FRAME || local == INVALID_FRAME || last == INVALID_FRAME)
        return true;
    const auto through = std::min({remote, local, last});
    if (confirmed_ != INVALID_FRAME && through <= confirmed_)
        return true;
    if (!CommitConfirmed(through))
        return false;
    confirmed_ = through;
    return true;
}

FrameDriver::AdvanceResult FrameDriver::Advance(std::uint32_t &next, bool confirmedOnly)
{
    if (stopped_)
        return AdvanceResult::Stopped;
    if (Replaying() || core_.HasRollbackRequest())
        return AdvanceResult::Waiting;
    const auto last = core_.LastSimulatedFrame();
    if (next == INVALID_FRAME || next != (last == INVALID_FRAME ? 0 : last + 1))
        return AdvanceResult::Failed;
    const auto remote = core_.ConfirmedThroughAllRemotes();
    if (!next && remote == INVALID_FRAME)
        return AdvanceResult::WaitingForPeers;
    if (confirmedOnly && (remote == INVALID_FRAME || remote < next))
        return AdvanceResult::Waiting;
    const auto decision = core_.PrepareFrame(next);
    if (!decision.canAdvance)
        return AdvanceResult::Waiting;

    // A terminal step may already have modified title state. Never retry it
    // or publish its input as a successfully simulated frame.
    stopped_ = true;
    if (!Step(next, decision, false))
        return AdvanceResult::Stopped;
    if (!core_.MarkSimulated(next, decision))
        return AdvanceResult::Failed;
    ++next;
    if (!Commit())
        return AdvanceResult::Failed;
    stopped_ = false;
    return AdvanceResult::Advanced;
}

bool FrameDriver::Reconcile()
{
    if (stopped_)
        return false;
    stopped_ = true;
    if (!Replay() || (!Replaying() && !Commit()))
        return false;
    stopped_ = false;
    return true;
}

bool FrameDriver::Replay()
{
    const auto mismatch = core_.RollbackFrame();
    if (mismatch != INVALID_FRAME)
    {
        const auto last = core_.LastSimulatedFrame();
        if (last == INVALID_FRAME || mismatch > last)
            core_.ClearRollbackRequest();
        else
        {
            auto from = mismatch;
            const auto restored = Restore(mismatch, last, from);
            if (restored == RestoreResult::RetiredStage && !Replaying())
            {
                // Preserve the titles' stage transition policy. A partial
                // replay, in contrast, can never be accepted as live state.
                core_.ClearRollbackRequest();
                return true;
            }
            if (restored != RestoreResult::Restored || !core_.RewindSimulationTo(from))
                return false;
            // An earlier correction can arrive between slices. Restart from
            // its checkpoint but keep the original end of the discarded tail.
            if (!Replaying())
                lastReplay_ = last;
            nextReplay_ = from;
        }
    }

    if (!Replaying())
        return true;
    std::uint32_t count = 0;
    while (nextReplay_ <= lastReplay_)
    {
        if (count && !ContinueReplay(count))
            return true;
        const auto decision = core_.PrepareFrame(nextReplay_);
        if (!decision.canAdvance || !Step(nextReplay_, decision, true) ||
            !core_.MarkSimulated(nextReplay_, decision))
            return false;
        ++nextReplay_;
        ++count;
    }
    nextReplay_ = lastReplay_ = INVALID_FRAME;
    CommitCorrection();
    return true;
}
} // namespace Netplay
