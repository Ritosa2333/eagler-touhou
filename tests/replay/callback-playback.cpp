#include "callback-playback.hpp"
#include "FileSystem.hpp"
#include "multiplayer/GameplaySession.hpp"
#include <emscripten.h>
#include <vector>

namespace ReplayExtension
{
namespace
{
struct ExpectedMultiplayerFrame
{
    bool valid = false;
    u8 playerCount = 0;
    eagler::input::FrameInput players[3]{};
};
std::vector<ExpectedMultiplayerFrame> g_ExpectedMultiplayerPlayback[7];
u32 g_ExpectedMultiplayerPlaybackFrames = 0;
u32 g_ComparedMultiplayerPlaybackFrames = 0;
bool g_MultiplayerPlaybackMismatch = false;
u32 g_ExpectedMultiplayerPlaybackCoverage = 0;

} // namespace

void DebugResetMultiplayerPlaybackAudit()
{
    for (auto &stage : g_ExpectedMultiplayerPlayback)
        stage.clear();
    g_ExpectedMultiplayerPlaybackFrames = 0;
    g_ComparedMultiplayerPlaybackFrames = 0;
    g_MultiplayerPlaybackMismatch = false;
    g_ExpectedMultiplayerPlaybackCoverage = 0;
}

void DebugExpectMultiplayerPlaybackFrame(i32 stage, i32 frame,
                                         const eagler::input::FrameInput *inputs,
                                         std::size_t count)
{
    if (!inputs || stage < 0 || stage >= 7 || frame < 0 || count < 2 || count > 3)
        return;
    auto &frames = g_ExpectedMultiplayerPlayback[stage];
    if (frames.size() <= static_cast<std::size_t>(frame))
        frames.resize(static_cast<std::size_t>(frame) + 1);
    ExpectedMultiplayerFrame &expected = frames[frame];
    if (!expected.valid)
        ++g_ExpectedMultiplayerPlaybackFrames;
    expected.valid = true;
    expected.playerCount = static_cast<u8>(count);
    for (std::size_t player = 0; player < count; ++player)
    {
        expected.players[player] = inputs[player];
        if (inputs[player].analogMode == eagler::input::AnalogMode::Joystick)
            g_ExpectedMultiplayerPlaybackCoverage |= 1u;
        if (inputs[player].analogMode == eagler::input::AnalogMode::DirectTouch ||
            inputs[player].analogMode == eagler::input::AnalogMode::DirectTouchDelta ||
            inputs[player].analogMode == eagler::input::AnalogMode::DirectTouchBegin)
            g_ExpectedMultiplayerPlaybackCoverage |= 2u;
        if (inputs[player].unlimited)
            g_ExpectedMultiplayerPlaybackCoverage |= 4u;
        if (inputs[player].touchUsed)
            g_ExpectedMultiplayerPlaybackCoverage |= 8u;
        if (inputs[player].touchBomb)
            g_ExpectedMultiplayerPlaybackCoverage |= 16u;
    }
}

int DebugAuditMultiplayerPlaybackFrame(i32 stage, i32 frame,
                                       const eagler::input::FrameInput *inputs,
                                       std::size_t count)
{
    if (!inputs || stage < 0 || stage >= 7 || frame < 0)
        return -1;
    const auto &frames = g_ExpectedMultiplayerPlayback[stage];
    if (static_cast<std::size_t>(frame) >= frames.size() || !frames[frame].valid)
        return -1;
    const ExpectedMultiplayerFrame &expected = frames[frame];
    bool match = count >= expected.playerCount;
    for (u8 player = 0; match && player < expected.playerCount; ++player)
        match = inputs[player] == expected.players[player];
    ++g_ComparedMultiplayerPlaybackFrames;
    g_MultiplayerPlaybackMismatch = g_MultiplayerPlaybackMismatch || !match;
    return match ? 1 : 0;
}

u32 DebugExpectedMultiplayerPlaybackFrames()
{
    return g_ExpectedMultiplayerPlaybackFrames;
}

u32 DebugComparedMultiplayerPlaybackFrames()
{
    return g_ComparedMultiplayerPlaybackFrames;
}

bool DebugMultiplayerPlaybackMismatch()
{
    return g_MultiplayerPlaybackMismatch;
}

u32 DebugExpectedMultiplayerPlaybackCoverage()
{
    return g_ExpectedMultiplayerPlaybackCoverage;
}


bool ObservePlayback(i32 stage, i32 frame, eagler::input::FrameInput *inputs, std::size_t count)
{
    if (!GetMultiplayerPlaybackFrame(stage, frame, inputs, count))
        return false;
    const auto players = MultiplayerGameplay::GetPlayerCount();
    const int audit = DebugAuditMultiplayerPlaybackFrame(stage, frame, inputs, players);
    bool independent = false;
    for (u8 player = 1; player < players; ++player)
        independent |= inputs[player] != inputs[0];
    EM_ASM({
        globalThis.__eaglerNetplayReplayPlaybackObserved = true;
        globalThis.__eaglerNetplayReplayPlaybackFrame = $0;
        globalThis.__eaglerNetplayReplayPlaybackPlayerCount = $1;
        globalThis.__eaglerNetplayReplayPlaybackIndependentInputs ||= !!$2;
        globalThis.__eaglerNetplayReplayPlaybackInput0 = $3;
        globalThis.__eaglerNetplayReplayPlaybackInput1 = $4;
        globalThis.__eaglerNetplayReplayPlaybackInput2 = $5;
        globalThis.__eaglerNetplayReplayPlaybackStage = $6;
        if ($7 >= 0) {
            globalThis.__eaglerNetplayReplayComparedFrames = $8;
            globalThis.__eaglerNetplayReplayInputMismatch = !!$9;
        }
    }, frame, players, independent, inputs[0].buttons, inputs[1].buttons,
       players == 3 ? inputs[2].buttons : 0, stage + 1, audit,
       DebugComparedMultiplayerPlaybackFrames(), DebugMultiplayerPlaybackMismatch());
    return true;
}

bool ObserveRecording(const char *path)
{
    if (!AppendRecording(path))
        return false;
#ifdef TEST_TH06
    const auto storage = FileSystem::GetPrefPath(path);
#else
    const std::string storage(path);
#endif
    EM_ASM({
        globalThis.__eaglerNetplayReplaySaved = true;
        globalThis.__eaglerNetplayReplaySavedPath = UTF8ToString($0);
        globalThis.__eaglerNetplayReplaySavedStoragePath = UTF8ToString($1);
    }, path, storage.c_str());
    return true;
}
} // namespace ReplayExtension

// Observe the exact input returned to the game, including the first playback
// frame. The unmodified reader and writer above remain the only codec.
#define GetMultiplayerPlaybackFrame ObservePlayback
#define AppendRecording ObserveRecording
#ifndef TEST_TH06
#include "ReplayManager.hpp"
#include "GameManager.hpp"
#include "Chain.hpp"
#include "../netplay/th07/Th07DeterminismProbe.hpp"

// Demo fast-forward can restart the chain several times per visible tick.
// Keep the probe at the original replay callbacks, not at window cadence.
namespace
{
struct ReplayChain
{
    ChainElem *CreateElem(ChainCallback callback)
    {
        if (callback == reinterpret_cast<ChainCallback>(ReplayManager::OnUpdateDemoHighPrio))
            callback = [](void *arg) {
                if (g_GameManager.notInMenu && !g_GameManager.defaultCfg->slowMode)
                    Netplay::Th07DeterminismProbe::BeforeDemoReplayFrame();
                return ReplayManager::OnUpdateDemoHighPrio(static_cast<ReplayManager *>(arg));
            };
        else if (callback == reinterpret_cast<ChainCallback>(ReplayManager::OnUpdateDemoLowPrio))
            callback = [](void *arg) {
                if (g_GameManager.notInMenu)
                    Netplay::Th07DeterminismProbe::AfterDemoReplayFrame();
                return ReplayManager::OnUpdateDemoLowPrio(static_cast<ReplayManager *>(arg));
            };
        return g_Chain.CreateElem(callback);
    }
    void Cut(ChainElem *elem) { g_Chain.Cut(elem); }
    auto AddToCalcChain(ChainElem *elem, i32 priority) { return g_Chain.AddToCalcChain(elem, priority); }
    auto AddToDrawChain(ChainElem *elem, i32 priority) { return g_Chain.AddToDrawChain(elem, priority); }
} replayChain;
}
#define g_Chain replayChain
#endif
#include "ReplayManager.cpp"
