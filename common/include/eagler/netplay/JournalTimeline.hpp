#pragma once

#include <eagler/netplay/FrameDriver.hpp>

namespace Netplay
{
// The world owns its rollback records. A confirmed input can be released to
// output consumers only once the title has retired the associated records.
class JournalTimeline final : public FrameDriver::Timeline
{
public:
    using Validator = bool (*)(const FrameInput &);
    enum class Output { Live, SealedPrefix };

    bool Reconciled(const RollbackCore &core) const;
    bool WorldReady() const { return ready_; }
    bool SetWorldReady(const RollbackCore &core, bool ready);
    FrameDecision Prepare(const RollbackCore &core, std::uint32_t frame, Validator valid) const;
    bool Finish(RollbackCore &core, std::uint32_t frame, const FrameDecision &decision,
                Validator valid) const;
    bool Rewind(RollbackCore &core, std::uint32_t first);
    bool FinishCorrection(const RollbackCore &core, bool lifecycleBoundary);

    // A sealed prefix is opt-in. The caller has finished both update and
    // semantic draw for that frame and released every owner of the snapshot.
    std::uint32_t OutputLimit(const RollbackCore &core, Output output = Output::Live) const;
    bool Commit(const RollbackCore &core, std::uint32_t through, Output output = Output::Live);
    std::uint32_t CommittedThrough() const { return committed_; }
    bool Read(const RollbackCore &core, std::uint32_t frame,
              std::array<FrameInput, MAX_PLAYERS> &out, Output output = Output::Live) const;

private:
    std::uint32_t committed_ = INVALID_FRAME;
    bool ready_ = false;
};
} // namespace Netplay
