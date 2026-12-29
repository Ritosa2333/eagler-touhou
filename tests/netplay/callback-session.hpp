#pragma once

#include <eagler/netplay/FrameDriver.hpp>
#include <emscripten.h>
#include "Chain.hpp"
#include "BulletManager.hpp"
#include <algorithm>
#include <cstring>
#include <deque>
#include <vector>

// Compile the game driver against the real protocol and simulation. Insert
// scripted inputs at the local scheduling boundary, and inspect each real
// step (including replay) while its frame and decision are still available.
namespace Scenario
{
using namespace Netplay;
using Restore = Netplay::FrameDriver::RestoreResult;

void ResetRun();
FrameInput LocalInput(std::uint32_t frame, const FrameInput &physical);
bool BeforeStep(std::uint32_t frame, const FrameDecision &decision, bool replay);
int Calculate(std::uint32_t frame, const FrameDecision &decision, bool replay);
bool AfterStep(std::uint32_t frame, const FrameDecision &decision, bool replay);
bool CheckRestore(std::uint32_t rollback, std::uint32_t last, std::uint32_t replayFrom);
bool CheckConfirmed(std::uint32_t through);
bool Finished();
int FinishRun();

class Core : public Netplay::RollbackCore
{
public:
#ifndef TEST_TH06
    bool Reset(CoreConfig config);
#endif
    bool ScheduleLocalInput(std::uint32_t frame, const FrameInput &input)
    {
        return Netplay::RollbackCore::ScheduleLocalInput(frame, Scenario::LocalInput(frame, input));
    }
};

struct Calculation
{
    const FrameDecision *decision = nullptr;
    std::uint32_t frame = 0;
    bool replay = false;
    int RunCalcChain()
    {
        return decision ? Calculate(frame, *decision, replay) : ::g_Chain.RunCalcChain();
    }
    void Cut(ChainElem *element) { ::g_Chain.Cut(element); }
};
inline Calculation calculation;

class Driver
{
public:
    using AdvanceResult = Netplay::FrameDriver::AdvanceResult;
    using RestoreResult = Netplay::FrameDriver::RestoreResult;
    explicit Driver(Netplay::RollbackCore &core) : observed(*this, core) {}

    void Reset()
    {
        observed.Reset();
#ifdef TEST_TH06
        ResetRun();
#endif
    }
    AdvanceResult Advance(std::uint32_t &next, bool confirmedOnly)
    {
        if (!Finished())
            return observed.Advance(next, confirmedOnly);
        if (!observed.Reconcile() || FinishRun() < 0)
            return AdvanceResult::Failed;
        return AdvanceResult::Waiting;
    }
    bool Reconcile() { return observed.Reconcile(); }
    bool Replaying() const { return observed.Replaying(); }
    std::uint32_t ConfirmedFrame() const { return observed.ConfirmedFrame(); }
    std::uint32_t NextReplayFrame() const { return observed.NextReplayFrame(); }
    std::uint32_t LastReplayFrame() const { return observed.LastReplayFrame(); }

protected:
    virtual bool Step(std::uint32_t, const FrameDecision &, bool) = 0;
    virtual RestoreResult Restore(std::uint32_t, std::uint32_t, std::uint32_t &) = 0;
    virtual bool ContinueReplay(std::uint32_t) const { return true; }
    virtual void CommitCorrection() = 0;
    virtual bool CommitConfirmed(std::uint32_t) = 0;

private:
    class Observed : public Netplay::FrameDriver
    {
    public:
        Observed(Driver &game, Netplay::RollbackCore &core) : FrameDriver(core), game(game) {}
        bool Step(std::uint32_t frame, const FrameDecision &decision, bool replay) override
        {
            if (!BeforeStep(frame, decision, replay))
                return false;
            calculation = {&decision, frame, replay};
            const bool ok = game.Step(frame, decision, replay);
            calculation = {};
            return ok && AfterStep(frame, decision, replay);
        }
        RestoreResult Restore(std::uint32_t frame, std::uint32_t last, std::uint32_t &from) override
        {
            const auto status = game.Restore(frame, last, from);
            if (status == RestoreResult::Restored && !CheckRestore(frame, last, from))
                return RestoreResult::Failed;
            return status;
        }
        bool ContinueReplay(std::uint32_t frame) const override { return game.ContinueReplay(frame); }
        void CommitCorrection() override { game.CommitCorrection(); }
        bool CommitConfirmed(std::uint32_t through) override
        {
            return game.CommitConfirmed(through) && CheckConfirmed(through);
        }
    private:
        Driver &game;
    };
    Observed observed;
};

// Compare complete pool bytes independently of which records the real
// journal chose to capture. Keep enough preceding frames for a correction.
struct PoolSnapshot
{
    std::uint32_t frame;
    std::vector<unsigned char> bytes;
};
inline std::deque<PoolSnapshot> pool;
inline unsigned restores;
inline bool checkPool;

inline void ResetPool()
{
    pool.clear();
    restores = 0;
    checkPool = EM_ASM_INT({ return Module.eaglerOptions?.netplayLiveBulletAudit ? 1 : 0; }) != 0;
    EM_ASM({ globalThis.__eaglerLiveBulletAuditRestores = 0; });
}

inline void CapturePool(std::uint32_t frame)
{
    if (!checkPool) return;
    while (!pool.empty() && pool.back().frame >= frame) pool.pop_back();
    if (pool.size() >= 64) pool.pop_front();
    const auto *bytes = reinterpret_cast<const unsigned char *>(&g_BulletManager.bullets);
    pool.push_back({frame, {bytes, bytes + sizeof(g_BulletManager.bullets)}});
}

inline bool CheckPool(std::uint32_t frame)
{
    if (!checkPool) return true;
    const auto item = std::find_if(pool.begin(), pool.end(), [frame](const auto &it) { return it.frame == frame; });
    if (item == pool.end() || std::memcmp(item->bytes.data(), &g_BulletManager.bullets, item->bytes.size()) != 0)
    {
        std::fprintf(stderr, "Live bullet restore differs at frame %u\n", frame);
        return false;
    }
    ++restores;
    EM_ASM({ globalThis.__eaglerLiveBulletAuditRestores = $0; }, restores);
    return true;
}
} // namespace Scenario
