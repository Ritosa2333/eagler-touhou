#include <eagler/netplay/FrameDriver.hpp>

namespace Netplay
{
void FrameDriver::Reset()
{
    timeline_ = {};
    confirmed_ = INVALID_FRAME;
    stopped_ = false;
}

bool FrameDriver::Commit()
{
    const auto through = timeline_.Confirmed(core_);
    if (through == INVALID_FRAME || (confirmed_ != INVALID_FRAME && through <= confirmed_))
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
    if (next == INVALID_FRAME || next != timeline_.Next(core_))
        return AdvanceResult::Failed;
    const auto remote = core_.ConfirmedThroughAllRemotes();
    if (!next && remote == INVALID_FRAME)
        return AdvanceResult::WaitingForPeers;
    const auto decision = timeline_.Prepare(core_, next, confirmedOnly);
    if (!decision.canAdvance)
        return AdvanceResult::Waiting;

    // A terminal step may already have modified title state. Never retry it
    // or publish its input as a successfully simulated frame.
    stopped_ = true;
    if (!Step(next, decision, false))
        return AdvanceResult::Stopped;
    if (!timeline_.Finish(core_, next, decision, confirmedOnly))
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
            if (restored != RestoreResult::Restored || !timeline_.Rewind(core_, from))
                return false;
        }
    }

    if (!Replaying())
        return true;
    std::uint32_t count = 0;
    while (timeline_.Next(core_) <= LastReplayFrame())
    {
        if (count && !ContinueReplay(count))
            return true;
        const auto frame = timeline_.Next(core_);
        const auto decision = timeline_.Prepare(core_, frame);
        if (!decision.canAdvance || !Step(frame, decision, true) ||
            !timeline_.Finish(core_, frame, decision))
            return false;
        ++count;
    }
    if (!timeline_.FinishCorrection(core_))
        return false;
    CommitCorrection();
    return true;
}
} // namespace Netplay
