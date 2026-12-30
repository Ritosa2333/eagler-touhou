#include "rollback.hpp"
#include "../callback-session.hpp"
#include "../../replay/callback-playback.hpp"

namespace Netplay::Th06LanStageProbe
{
using FrameDriver = Scenario::Driver;
using RollbackCore = Scenario::Core;
auto &g_Chain = Scenario::calculation;
}

#include "netplay/Th06CanonicalHash.hpp"
namespace Scenario
{
void PrepareViewer();
namespace ObservedHash
{
using namespace Netplay::Th06CanonicalHash;
Sample Capture()
{
    PrepareViewer();
    return Netplay::Th06CanonicalHash::Capture();
}
}
}
#define Th06CanonicalHash Scenario::ObservedHash
#include "netplay/Th06LanStageProbe.cpp"
#undef Th06CanonicalHash

namespace Scenario
{
using namespace Netplay::Th06LanStageProbe;
constexpr std::uint32_t DEFAULT_TEST_FRAMES = 300;
std::uint32_t g_TestFrames = DEFAULT_TEST_FRAMES;
bool g_IndependentInputSlotsObserved = false;
std::uint8_t g_InputSlotObservedMask = 0;
bool g_PhysicalInputObserved = false;
bool g_PauseObserved = false;
bool g_PauseResumeObserved = false;
std::uint8_t g_HighestStageObserved = 0;
bool g_StageTransitionObserved = false;
bool g_StageTransitionInputResetObserved = false;
bool g_PostTransitionInputObserved = false;
bool g_TestUsePhysicalInput = false;
bool g_TestUseScriptedStressInput = false;
bool g_TestUseEliminationCycle = false;
bool g_TestUseCoopTransferCycle = false;
bool g_TestUseReplayPlaybackCycle = false;
std::uint32_t g_NextReplayAuditFrame = 0;
bool g_ReplayPlaybackAuditInitialized = false;
bool g_TestUsePauseCycle = false;
bool g_TestUseRetryContinueCycle = false;
bool g_TestUseDenseRollbackProfile = false;
bool g_TestUseQuitCycle = false;
bool g_TestUseEndingCycle = false;
bool g_TestUseStageTransition = false;
bool g_TestRollbackAudit = false;
bool g_SingleEliminationObserved = false;
bool g_CoopRevivableObserved = false;
bool g_CoopReviveObserved = false;
bool g_CoopPowerTransferObserved = false;
bool g_TeamWipeObserved = false;
bool g_TeamWipeGraceObserved = false;
bool g_TeamWipeRetryObserved = false;
std::uint32_t g_TeamWipeStartFrame = INVALID_FRAME;
std::uint32_t g_TeamWipeRetryFrame = INVALID_FRAME;
std::uint32_t g_PeakEnemies = 0;
std::uint32_t g_PeakBullets = 0;
std::uint32_t g_PeakLasers = 0;
std::uint32_t g_PeakItems = 0;
struct RestoreAuditEntry
{
    std::uint32_t frame = INVALID_FRAME;
    Th06CanonicalHash::Sample sample{};
    std::uint64_t localDebugHash = 0;
    Th06Rollback::DebugStatePartArray localDebugParts{};
};
std::array<RestoreAuditEntry, 64> g_RestoreAudit{};

bool UsePhysicalInput();
bool UseScriptedStressInput();
bool UseEliminationCycle();
bool UseCoopTransferCycle();
bool UseReplayPlaybackCycle();
bool UsePauseCycle();
bool UseRestartCycle();
bool UseRetryContinueCycle();
bool UseDenseRollbackProfile();
bool UseQuitCycle();
bool UseEndingCycle();
bool UseStageTransitionTest();
bool ProbeMode();
bool RollbackAuditEnabled();
std::uint16_t LocalScript(std::uint8_t player, std::uint32_t frame);
bool UseEliminationCycle()
{
    return g_TestUseEliminationCycle;
}

bool UseCoopTransferCycle()
{
    return g_TestUseCoopTransferCycle;
}

bool UseReplayPlaybackCycle()
{
    return g_TestUseReplayPlaybackCycle;
}

bool RollbackAuditEnabled()
{
    return g_TestRollbackAudit;
}

bool UseScriptedStressInput()
{
    return g_TestUseScriptedStressInput;
}

bool UseRetryContinueCycle()
{
    // Historical test option retained as an adversarial no-Continue probe: it
    // still sends the old Retry-Yes input pattern, but ABI5 must retire to
    // Result before those inputs can ever reach a Continue menu.
    return g_TestUseRetryContinueCycle;
}

bool UseDenseRollbackProfile()
{
    return g_TestUseDenseRollbackProfile;
}

bool UseQuitCycle()
{
    return g_TestUseQuitCycle;
}

bool UseEndingCycle()
{
    return g_TestUseEndingCycle;
}

bool ProbeMode()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({
        return Module.eaglerOptions?.debugHarness === 'netplay-lan-stage1' ? 1 : 0;
    }) != 0;
#else
    return false;
#endif
}

bool UseStageTransitionTest()
{
    return g_TestUseStageTransition;
}

std::uint32_t ReadTestFrames()
{
#ifdef __EMSCRIPTEN__
    const int value = EM_ASM_INT({
        const value = Number(Module.eaglerOptions?.netplayTestFrames ?? 300);
        const maxFrames = Module.eaglerOptions?.netplayStageTransition ? 24000 : 12000;
        return Number.isInteger(value) && value >= 60 && value <= maxFrames ? value : 300;
    });
    return static_cast<std::uint32_t>(value);
#else
    return DEFAULT_TEST_FRAMES;
#endif
}

bool UsePhysicalInput()
{
    return g_TestUsePhysicalInput;
}

bool UsePauseCycle()
{
    return g_TestUsePauseCycle;
}

bool UseRestartCycle()
{
#ifdef __EMSCRIPTEN__
    // Keep the restart-cycle intent across RetireGameplaySession().  The old
    // generation's transient test flags are deliberately cleared there, while
    // Module.eaglerOptions describes the whole browser acceptance run.
    return EM_ASM_INT({ return Module.eaglerOptions?.netplayRestartCycle ? 1 : 0; }) != 0;
#else
    return false;
#endif
}

std::uint16_t LocalScript(std::uint8_t player, std::uint32_t frame)
{
    if (UseEndingCycle())
    {
        // Drive the actual final stage. P1's synchronized Skip accelerates
        // skippable Stage 6 dialogue only; it never bypasses Gui/Supervisor.
        std::uint16_t bits = TH_BUTTON_SHOOT;
        if (player == 0)
        {
            bits |= TH_BUTTON_SKIP;
            bits |= ((frame / 45u) & 1u) ? TH_BUTTON_RIGHT : TH_BUTTON_LEFT;
        }
        else if (player == 1)
            bits |= ((frame / 55u) & 1u) ? TH_BUTTON_DOWN : TH_BUTTON_UP;
        else
        {
            bits |= ((frame / 65u) & 1u) ? TH_BUTTON_LEFT : TH_BUTTON_RIGHT;
            bits |= TH_BUTTON_FOCUS;
        }
        return bits;
    }
    if (UseQuitCycle() && frame >= 600u && frame <= 660u)
    {
        // Exercise TH06's real shared pause -> Q -> Quit Yes path. Q selects
        // the affirmative quit state directly once the pause menu owns input;
        // vanilla then spends twenty logical frames closing before MainMenu.
        if (player != 0)
            return 0;
        if (frame == 600u)
            return TH_BUTTON_MENU;
        if (frame == 610u)
            return TH_BUTTON_Q;
        return 0;
    }
    if (UseCoopTransferCycle())
    {
        if (player != 0)
            return 0;
        // P1 holds Focus for exactly 90 committed logical frames while the
        // nearby P2 is REVIVABLE, then later supplies eight clean Shoot edges
        // inside the 24-frame Power-transfer window.
        if (frame >= 301u && frame <= 390u)
            return TH_BUTTON_FOCUS;
        if (frame >= 501u && frame <= 515u && (frame & 1u) != 0)
            return TH_BUTTON_SHOOT;
        return 0;
    }
    if (UseRetryContinueCycle() && frame >= 780u && frame <= 860u)
    {
        // Adversarially send the old Retry-Yes interaction around the exact
        // team-wipe handoff. Multiplayer must still go directly to Result.
        if (player != 0)
            return 0;
        if (frame == 813u)
            return TH_BUTTON_UP;
        if (frame == 819u)
            return TH_BUTTON_SHOOT;
        return 0;
    }
    if (UsePauseCycle() && frame >= 600 && frame <= 700)
    {
        // Exercise the exact shared pause path without gameplay buttons
        // accidentally navigating the menu.  P1 opens at 600 and closes at
        // 680; every peer receives the same synchronized edge through normal
        // rollback/network input.
        return player == 0 && (frame == 600 || frame == 680)
                   ? TH_BUTTON_MENU
                   : 0;
    }
    if (UseRestartCycle() && g_SessionGeneration == 0 && frame >= 600 && frame <= 660)
    {
        // Match TH07's exact shared Pause -> R lifecycle. P1 opens Pause, then
        // requests quick Restart only after the menu is live. Generation 1 is
        // intentionally excluded so the acceptance probe performs one restart.
        if (player != 0)
            return 0;
        if (frame == 600)
            return TH_BUTTON_MENU;
        if (frame == 620)
            return TH_BUTTON_R;
        return 0;
    }

    if (UseScriptedStressInput())
    {
        // Logical-frame equivalent of the browser KeyboardEvent stress case:
        // direction changes happen every ~5-6 fixed ticks, but the sequence is
        // fully deterministic and therefore independent of wall-clock timer
        // scheduling or browser catch-up cadence.
        std::uint16_t bits = TH_BUTTON_SHOOT;
        if (player == 0)
            bits |= ((frame / 5u) & 1u) ? TH_BUTTON_RIGHT : TH_BUTTON_LEFT;
        else if (player == 1)
            bits |= ((frame / 6u) & 1u) ? TH_BUTTON_LEFT : TH_BUTTON_RIGHT;
        else
            bits |= ((frame / 7u) & 1u) ? TH_BUTTON_DOWN : TH_BUTTON_UP;
        return bits;
    }

    // Give every logical player a distinct deterministic pattern so a lane
    // alias or dropped P3 input is observable in both movement and the hash.
    if (player == 0)
    {
        std::uint16_t bits = TH_BUTTON_SHOOT;
        if (UseStageTransitionTest())
            bits |= TH_BUTTON_SKIP;
        const std::uint32_t phase = (frame / 40) & 3u;
        bits |= phase == 0 ? TH_BUTTON_LEFT :
                phase == 1 ? TH_BUTTON_RIGHT :
                phase == 2 ? TH_BUTTON_LEFT : TH_BUTTON_RIGHT;
        return bits;
    }
    if (player == 2)
    {
        std::uint16_t bits = TH_BUTTON_SHOOT;
        const std::uint32_t phase = (frame / 30) & 3u;
        bits |= phase == 0 ? TH_BUTTON_RIGHT :
                phase == 1 ? TH_BUTTON_UP :
                phase == 2 ? TH_BUTTON_LEFT : TH_BUTTON_DOWN;
        if ((frame / 45) & 1u)
            bits |= TH_BUTTON_FOCUS;
        return bits;
    }
    std::uint16_t bits = 0;
    if (UseStageTransitionTest())
        bits |= TH_BUTTON_SHOOT;
    const std::uint32_t phase = (frame / 35) & 3u;
    bits |= phase == 0 ? TH_BUTTON_UP :
            phase == 1 ? TH_BUTTON_DOWN :
            phase == 2 ? TH_BUTTON_UP : TH_BUTTON_DOWN;
    if ((frame / 50) & 1u)
        bits |= TH_BUTTON_FOCUS;
    return bits;
}

#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
void ForceTerminalDeathForEliminationTest(std::uint8_t playerId)
{
    if (playerId >= g_PlayerCount || !g_PlayerActive[playerId])
        return;
    Player &player = g_Players[playerId];
    if (IsPlayerTerminal(playerId))
        return;
    SetPlayerLives(playerId, 0);
    player.playerState = PLAYER_STATE_DEAD;
    player.respawnTimer = 0;
    player.invulnerabilityTimer.SetCurrent(30);
    player.bombInfo.isInUse = 0;
}

void ApplyEliminationCycleEvent(std::uint32_t frame)
{
    if (!UseEliminationCycle() && !UseRetryContinueCycle())
        return;
    if (frame == 300u)
    {
        // Remove one guest first. The room must continue with the remaining
        // participant(s) and must not enter Retry.
        ForceTerminalDeathForEliminationTest(1);
    }
    else if (frame == 600u)
    {
        // Remove every remaining participant in one deterministic logical
        // frame. Player::OnUpdate still performs the real terminal death ->
        // REVIVABLE/terminal transition; this hook only prepares its final
        // vanilla death tick.
        ForceTerminalDeathForEliminationTest(0);
        if (g_PlayerCount >= 3)
            ForceTerminalDeathForEliminationTest(2);
    }
}

void ApplyCoopTransferCycleEvent(std::uint32_t frame)
{
    if (!UseCoopTransferCycle() || g_PlayerCount < 2)
        return;

    Player &giver = g_Players[0];
    Player &receiver = g_Players[1];
    if (frame == 300u)
    {
        SetPlayerLives(0, 2);
        ForceTerminalDeathForEliminationTest(1);
        giver.positionCenter = ZunVec3(192.0f, 360.0f, 0.2f);
        receiver.positionCenter = giver.positionCenter;
        giver.prevPositionCenter = giver.positionCenter;
        receiver.prevPositionCenter = receiver.positionCenter;
    }
    else if (frame >= 301u && frame <= 390u)
    {
        // REVIVABLE players keep their synchronized drift. Follow that drift
        // in this test so all 90 Focus frames exercise the real in-range hold
        // instead of letting the fixed giver fall outside the 20px radius.
        giver.positionCenter = receiver.positionCenter;
        giver.prevPositionCenter = giver.positionCenter;
    }
    else if (frame == 500u)
    {
        giver.positionCenter = ZunVec3(192.0f, 320.0f, 0.2f);
        receiver.positionCenter = giver.positionCenter;
        giver.prevPositionCenter = giver.positionCenter;
        receiver.prevPositionCenter = receiver.positionCenter;
        SetPlayerPower(0, 100);
        SetPlayerPower(1, 0);
    }
}

bool ObserveCoopTransferCycle(std::uint32_t frame)
{
    if (!UseCoopTransferCycle())
        return true;

    if (frame >= 300u && g_Players[1].playerState == PLAYER_STATE_REVIVABLE)
        g_CoopRevivableObserved = true;
    if (frame >= 390u && g_CoopRevivableObserved &&
        g_Players[1].playerState == PLAYER_STATE_INVULNERABLE &&
        GetPlayerLives(0) == 2 && GetPlayerLives(1) == 0)
        g_CoopReviveObserved = true;

    if (frame >= 515u && GetPlayerPower(0) == 80 && GetPlayerPower(1) == 0)
    {
        i32 transferredItems = 0;
        const i32 transferState = GetItemTransferStateForPlayer(1);
        for (const Item &item : g_ItemManager.items)
        {
            if (item.isInUse && item.state == transferState &&
                (item.itemType == ITEM_POWER_BIG || item.itemType == ITEM_POWER_SMALL))
                ++transferredItems;
        }
        if (transferredItems >= 6)
            g_CoopPowerTransferObserved = true;
    }

#ifdef __EMSCRIPTEN__
    if (ProductionLanMode())
    {
        EM_ASM({
            globalThis.__eaglerNetplayCoopRevivableObserved = !!$0;
            globalThis.__eaglerNetplayCoopReviveObserved = !!$1;
            globalThis.__eaglerNetplayCoopPowerTransferObserved = !!$2;
        }, g_CoopRevivableObserved ? 1 : 0,
           g_CoopReviveObserved ? 1 : 0,
           g_CoopPowerTransferObserved ? 1 : 0);
    }
#endif
    return true;
}

bool ObserveEliminationCycle(std::uint32_t frame)
{
    if (!UseEliminationCycle() && !UseRetryContinueCycle())
        return true;

    if (frame >= 300u && frame < 600u && IsPlayerTerminal(1))
    {
        bool survivorActive = !IsPlayerTerminal(0);
        if (g_PlayerCount >= 3)
            survivorActive = survivorActive && !IsPlayerTerminal(2);
        if (survivorActive && !g_GameManager.isInRetryMenu)
            g_SingleEliminationObserved = true;
        if (g_GameManager.isInRetryMenu)
        {
            Fail("single elimination opened Retry");
            return false;
        }
    }

    bool allEliminated = true;
    for (std::uint8_t playerId = 0; playerId < g_PlayerCount; ++playerId)
        allEliminated = allEliminated && IsPlayerTerminal(playerId);
    if (allEliminated)
        g_TeamWipeObserved = true;

    if (g_teamWipeRetryFrames > 0)
    {
        if (g_TeamWipeStartFrame == INVALID_FRAME)
            g_TeamWipeStartFrame = frame;
        if (!g_GameManager.isInRetryMenu && g_teamWipeRetryFrames <= 90)
            g_TeamWipeGraceObserved = true;
    }

    if (g_GameManager.isInRetryMenu)
    {
        Fail("multiplayer exposed Retry/Continue");
        return false;
    }

    if (g_Supervisor.curState == SUPERVISOR_STATE_RESULTSCREEN_FROMGAME &&
        !g_TeamWipeRetryObserved)
    {
        if (!allEliminated || g_TeamWipeStartFrame == INVALID_FRAME)
        {
            Fail("Result requested before synchronized team wipe grace");
            return false;
        }
        g_TeamWipeRetryFrame = frame;
        if (g_TeamWipeRetryFrame - g_TeamWipeStartFrame != 180u)
        {
            Fail("team wipe grace was not 180 logical frames");
            return false;
        }
        // Historical telemetry names retain "Retry" so older harness readers
        // keep working. In ABI5 this means the post-grace direct Result handoff.
        g_TeamWipeRetryObserved = true;
    }

#ifdef __EMSCRIPTEN__
    if (ProductionLanMode())
    {
        EM_ASM({
            globalThis.__eaglerNetplaySingleEliminationObserved = !!$0;
            globalThis.__eaglerNetplayTeamWipeObserved = !!$1;
            globalThis.__eaglerNetplayTeamWipeGraceObserved = !!$2;
            globalThis.__eaglerNetplayTeamWipeRetryObserved = !!$3;
            globalThis.__eaglerNetplayTeamWipeStartFrame = $4;
            globalThis.__eaglerNetplayTeamWipeRetryFrame = $5;
            globalThis.__eaglerNetplayRetryContinueObserved = false;
            globalThis.__eaglerNetplayRetryResourcesResetObserved = false;
            globalThis.__eaglerNetplayRetryContinueFrame = -1;
            globalThis.__eaglerNetplaySecondTeamWipeGraceObserved = false;
            globalThis.__eaglerNetplaySecondTeamWipeRetryFrame = -1;
            globalThis.__eaglerNetplaySecondRetryContinueObserved = false;
            globalThis.__eaglerNetplaySecondRetryContinueFrame = -1;
            globalThis.__eaglerNetplayRetryResetCount = 0;
            globalThis.__eaglerNetplayRetryResetVerifiedCount = 0;
        }, g_SingleEliminationObserved ? 1 : 0,
           g_TeamWipeObserved ? 1 : 0,
           g_TeamWipeGraceObserved ? 1 : 0,
           g_TeamWipeRetryObserved ? 1 : 0,
           g_TeamWipeStartFrame == INVALID_FRAME ? -1 :
               static_cast<int>(g_TeamWipeStartFrame),
           g_TeamWipeRetryFrame == INVALID_FRAME ? -1 :
               static_cast<int>(g_TeamWipeRetryFrame));
    }
#endif
    return true;
}
#endif

void PrintHash(const char *label, std::uint64_t sample)
{
    char total[17];
    HashToHex(sample, total);
    std::printf("netplay lan stage: %s player=%u localDebugHash=%s\n",
                label, static_cast<unsigned>(g_LocalPlayer), total);
}

void ApplyLifecycleFixtureStart()
{
#if defined(__EMSCRIPTEN__) && defined(TH_DEV_TOOLS)
    if(g_SpectatorMode&&EM_ASM_INT({return Module.eaglerOptions?.netplayReplayFixtureStart?1:0;})){
        for(std::uint8_t player=0;player<g_PlayerCount;++player){
            SetPlayerLives(player,8);g_Players[player].playerState=PLAYER_STATE_INVULNERABLE;
            g_Players[player].invulnerabilityTimer.SetCurrent(0x3fffffff);
        }
    }
#endif
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    if (UseStageTransitionTest() || UseEndingCycle() ||
        UseEliminationCycle() || UseRetryContinueCycle() || UseCoopTransferCycle())
    {
        // Lifecycle harnesses isolate the state transition under test from
        // incidental bullet hits. The elimination cycle explicitly replaces
        // this state at its deterministic terminal-death frames below.
        for (std::uint8_t player = 0; player < g_PlayerCount; ++player)
        {
            SetPlayerLives(player, 8);
            g_Players[player].playerState = PLAYER_STATE_INVULNERABLE;
            g_Players[player].invulnerabilityTimer.SetCurrent(0x3fffffff);
        }
    }
#endif
}

bool SendTailKeepalive()
{
    if (!TransportIsOpen() || g_SimFrame < g_TestFrames)
        return true;

    return SendScheduledLocalFrame(g_TestFrames - 1);
}


// A seek rebuilds the native world independently from the player driver.
// Mirror fixture state before the freshly restored initial checkpoint is read.
void PrepareViewer()
{
    if (g_SpectatorMode && g_SpectatorNativeStageReady && g_SimFrame == 0)
        ApplyLifecycleFixtureStart();
}

void ResetRun()
{
    ResetPool();
    g_TestFrames = ProbeMode() ? ReadTestFrames() : 0xffffffffu;
    const int testFlags = EM_ASM_INT({
        const o = Module.eaglerOptions || {};
        return (o.netplayScriptedInput ? 1 : 0) |
               (o.netplayScriptedStressInput ? 2 : 0) |
               (o.netplayEliminationCycle ? 4 : 0) |
               (o.netplayPauseCycle ? 8 : 0) |
               (o.netplayRetryContinueCycle ? 16 : 0) |
               (o.netplayStageTransition ? 32 : 0) |
               (o.netplayRollbackAudit ? 64 : 0) |
               (o.netplayPhysicalInput ? 128 : 0) |
               (o.netplayQuitCycle ? 256 : 0) |
               (o.netplayEndingCycle ? 512 : 0) |
               (o.netplayRestartCycle ? 1024 : 0) |
               (o.netplayDenseRollbackProfile ? 2048 : 0) |
               (o.netplayCoopTransferCycle ? 4096 : 0) |
               (o.netplayReplayPlaybackCycle ? 8192 : 0);
    });
    g_TestUseScriptedStressInput = (testFlags & 2) != 0;
    g_TestUseEliminationCycle = (testFlags & 4) != 0;
    g_TestUseCoopTransferCycle = (testFlags & 4096) != 0;
    g_TestUseReplayPlaybackCycle = (testFlags & 8192) != 0;
    if (g_TestUseReplayPlaybackCycle)
        g_TestFrames = ReadTestFrames();
    g_NextReplayAuditFrame = 0;
#ifdef TH_DEV_TOOLS
    if (g_TestUseReplayPlaybackCycle && !g_ReplayPlaybackAuditInitialized)
    {
        ReplayExtension::DebugResetMultiplayerPlaybackAudit();
        g_ReplayPlaybackAuditInitialized = true;
    }
#endif
    g_TestUsePauseCycle = (testFlags & 8) != 0;
    g_TestUseRetryContinueCycle = (testFlags & 16) != 0;
    g_TestUseDenseRollbackProfile = (testFlags & 2048) != 0;
    g_TestUseQuitCycle = (testFlags & 256) != 0;
    g_TestUseEndingCycle = (testFlags & 512) != 0;
    g_TestUseStageTransition = (testFlags & 32) != 0;
    g_TestRollbackAudit = (testFlags & 64) != 0;
    // Production rooms use physical input by default. Deterministic harness
    // modes that define logical-frame menu/gameplay edges must all route
    // through LocalScript; do not special-case individual lifecycle tests.
    constexpr int scriptedTestMask = 1 | 2 | 8 | 16 | 32 | 256 | 512 | 1024 | 4096 | 8192;
    g_TestUsePhysicalInput = (testFlags & scriptedTestMask) == 0 &&
                             (ProductionLanMode() || (testFlags & 128) != 0);
    for (RestoreAuditEntry &entry : g_RestoreAudit)
        entry = RestoreAuditEntry{};
    g_SingleEliminationObserved = false;
    g_CoopRevivableObserved = false;
    g_CoopReviveObserved = false;
    g_CoopPowerTransferObserved = false;
    g_TeamWipeObserved = false;
    g_TeamWipeGraceObserved = false;
    g_TeamWipeRetryObserved = false;
    g_PeakEnemies = 0;
    g_PeakBullets = 0;
    g_PeakLasers = 0;
    g_PeakItems = 0;
    g_TeamWipeStartFrame = INVALID_FRAME;
    g_TeamWipeRetryFrame = INVALID_FRAME;

    g_IndependentInputSlotsObserved = g_PhysicalInputObserved = false;
    g_StageTransitionObserved = g_StageTransitionInputResetObserved = g_PostTransitionInputObserved = false;
    g_PauseObserved = g_PauseResumeObserved = false;
    g_InputSlotObservedMask = g_HighestStageObserved = 0;
    ApplyLifecycleFixtureStart();
}

FrameInput LocalInput(std::uint32_t frame, const FrameInput &physical)
{
    if (!UsePhysicalInput())
    {
        FrameInput input(LocalScript(g_LocalPlayer, frame));
        if (UseReplayPlaybackCycle())
        {
            // Exercise every field carried by multiplayer Replay input while
            // keeping this hidden Stage 1 profile deliberately playable.
            const std::uint32_t phase = (frame / 20u + g_LocalPlayer) % 3u;
            if (phase == 1u)
            {
                input.analogMode = AnalogMode::Joystick;
                input.x = g_LocalPlayer == 0 ? 0.25f : -0.25f;
                input.y = (frame & 1u) != 0 ? 0.125f : -0.125f;
                input.touchUsed = true;
            }
            else if (phase == 2u)
            {
                input.analogMode = AnalogMode::DirectTouch;
                input.x = g_LocalPlayer == 0 ? 0.5f : -0.5f;
                input.y = (frame & 1u) != 0 ? 0.25f : -0.25f;
                input.unlimited = ((frame / 20u) & 1u) != 0;
                input.touchUsed = true;
            }
            input.touchBomb = frame == 173u + g_LocalPlayer;
        }
        return input;
    }

    if (physical.buttons || physical.analogMode != AnalogMode::None)
        g_PhysicalInputObserved = true;
    return physical;
}

bool BeforeStep(std::uint32_t frame, const FrameDecision &, bool)
{
    CapturePool(frame);
    if (RollbackAuditEnabled())
    {
        RestoreAuditEntry &entry = g_RestoreAudit[frame % g_RestoreAudit.size()];
        entry.frame = frame;
        entry.sample = Th06CanonicalHash::Capture();
        const auto debugState = Th06Rollback::CaptureDebugState();
        entry.localDebugHash = debugState.aggregate;
        entry.localDebugParts = debugState.parts;
    }
    return true;
}

int Calculate(std::uint32_t frame, const FrameDecision &decision, bool resimulation)
{
    const bool captureRollback = Th06Rollback::IsCapturing();
    if (captureRollback && UseDenseRollbackProfile())
    {
        // Hidden rollback-budget stress only. Touch every reusable enemy,
        // bullet and item slot without mutating gameplay state. This exercises
        // the exact first-write journal copy/index path (including rollback
        // resimulation) at a density well above ordinary Stage 1 while leaving
        // the game's ECL/object lifecycle untouched.
        for (Enemy &enemy : g_EnemyManager.enemies)
            if (!Th06Rollback::TouchEnemy(&enemy))
                return -1;
        // The generic-journal stress lane deliberately forces every Bullet
        // slot through Touch(). Specialized Bullet snapshot backends instead
        // keep their production sparse policy: live state is captured by
        // BeginFrame(), while inactive/reused slots are touched by their
        // mutation paths. Forcing TouchBullet(AllParts) here would defeat the
        // live-part backend and turn this test hook into a different workload.
        if (!Th06Rollback::SpecializedBulletSnapshotsEnabled())
            for (Bullet &bullet : g_BulletManager.bullets)
                if (!Th06Rollback::TouchBullet(&bullet))
                    return -1;
        for (Item &item : g_ItemManager.items)
            if (!Th06Rollback::TouchItem(&item))
                return -1;
    }
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    ApplyEliminationCycleEvent(frame);
    ApplyCoopTransferCycleEvent(frame);
    if (UseStageTransitionTest() && frame >= 3000u &&
        g_GameManager.currentStage == 1)
    {
        // The browser stage-transition smoke should exercise the actual native
        // boss-death, results-message, and next-stage registration path without
        // requiring a full manual clear. Wait for Stage 1's real boss to become
        // interactable, then deterministically deplete its remaining life. This
        // does not change currentStage or skip the native ECL/GUI lifecycle.
        for (Enemy *boss : g_EnemyManager.bosses)
        {
            if (boss == nullptr || !boss->flags.isSlotOccupied ||
                !boss->flags.isBoss)
                continue;
            if (boss->flags.isInteractable && boss->life > 0)
            {
                boss->life = 0;
                std::printf(
                    "netplay lan stage: FIXTURE stage-transition frame=%u confirmed=%u predictedMask=0x%x\n",
                    frame,
                    static_cast<unsigned>(g_Core.ConfirmedThroughAllRemotes()),
                    static_cast<unsigned>(decision.predictedMask));
            }
            if (boss->timerCallbackThreshold >= 0 &&
                boss->bossTimer.AsFrames() < boss->timerCallbackThreshold)
            {
                boss->bossTimer.SetCurrent(boss->timerCallbackThreshold);
            }
        }
    }
    if (UseEndingCycle() && frame >= 3000u)
    {
        // Test-only lifecycle acceleration. Do not jump scene state or set
        // Gui::finishedStage directly: keep every real ECL death callback,
        // stage-end message, Gui transition and Supervisor Ending handoff.
        // Once Stage 6 has naturally reached a killable boss phase, collapse
        // only that phase's remaining HP so the smoke does not spend several
        // minutes replaying the full final-boss fight on every run. Because
        // this executes after BeginFrame and on resimulation as well, rollback
        // sees the same deterministic mutation on every peer.
        for (Enemy *boss : g_EnemyManager.bosses)
        {
            if (boss == nullptr || !boss->flags.isSlotOccupied || !boss->flags.isBoss)
                continue;
            if (boss->flags.isInteractable && boss->life > 0)
                boss->life = 0;
            if (boss->timerCallbackThreshold >= 0 &&
                boss->bossTimer.AsFrames() < boss->timerCallbackThreshold)
            {
                boss->bossTimer.SetCurrent(boss->timerCallbackThreshold);
            }
        }
    }
#endif
    const std::uint8_t stageBeforeCalc =
        static_cast<std::uint8_t>(g_GameManager.currentStage);
    const int result = ::g_Chain.RunCalcChain();
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    if (!ObserveEliminationCycle(frame))
        return -1;
    if (!ObserveCoopTransferCycle(frame))
        return -1;
#endif
    const bool stageChangedDuringCalc =
        static_cast<std::uint8_t>(g_GameManager.currentStage) != stageBeforeCalc;
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    if (UsePauseCycle())
    {
        if (g_GameManager.isInGameMenu)
            g_PauseObserved = true;
        else if (g_PauseObserved && frame > 680)
            g_PauseResumeObserved = true;
    }
#endif

    g_HighestStageObserved = std::max(g_HighestStageObserved, static_cast<std::uint8_t>(g_GameManager.currentStage));
    g_StageTransitionObserved |= g_HighestStageObserved >= 2;
    if (stageChangedDuringCalc)
        g_StageTransitionInputResetObserved = std::all_of(g_CurFrameGameInputs, g_CurFrameGameInputs + g_PlayerCount,
                                                         [](auto input) { return input == 0; });
    for (std::uint8_t player = 0; player < g_PlayerCount; ++player)
    {
        if (decision.inputs[player].buttons != 0 ||
            decision.inputs[player].analogMode != AnalogMode::None)
            g_InputSlotObservedMask |= static_cast<std::uint8_t>(1u << player);
    }
    if (g_StageTransitionObserved && !stageChangedDuringCalc)
        g_PostTransitionInputObserved = true;
    if (decision.inputs[0] != decision.inputs[1] ||
        (g_PlayerCount >= 3 && decision.inputs[2] != decision.inputs[0]))
        g_IndependentInputSlotsObserved = true;
    g_PeakEnemies = std::max(
        g_PeakEnemies, static_cast<std::uint32_t>(g_EnemyManager.enemyCount));
    g_PeakBullets = std::max(
        g_PeakBullets, static_cast<std::uint32_t>(g_BulletManager.bulletCount));
    g_PeakItems = std::max(
        g_PeakItems, static_cast<std::uint32_t>(g_ItemManager.itemCount));
    std::uint32_t activeLasers = 0;
    for (const auto &laser : g_BulletManager.lasers)
        activeLasers += laser.inUse ? 1u : 0u;
    g_PeakLasers = std::max(g_PeakLasers, activeLasers);
    if ((UseStageTransitionTest() || UseEndingCycle()) && !resimulation &&
        (frame % 1800u) == 0u)
    {
        const i32 msg = g_Gui.impl ? g_Gui.impl->msg.currentMsgIdx : -999;
        const i32 msgTime = g_Gui.impl ? g_Gui.impl->msg.timer.AsFrames() : -1;
        const i32 finishedStage = g_Gui.impl ? g_Gui.impl->finishedStage : -1;
        std::printf(
            "netplay lan stage: PROGRESS player=%u frame=%u stage=%d gameFrames=%u msg=%d msgTime=%d finished=%d enemies=%d bullets=%d items=%u playerX=%.1f/%.1f/%.1f playerState=%d/%d/%d lives=%d/%d/%d\n",
            static_cast<unsigned>(g_LocalPlayer), frame,
            g_GameManager.currentStage, g_GameManager.gameFrames,
            msg, msgTime, finishedStage,
            g_EnemyManager.enemyCount, g_BulletManager.bulletCount, g_ItemManager.itemCount,
            g_Players[0].positionCenter.x, g_Players[1].positionCenter.x,
            g_Players[2].positionCenter.x,
            g_Players[0].playerState, g_Players[1].playerState, g_Players[2].playerState,
            GetPlayerLives(0), GetPlayerLives(1), GetPlayerLives(2));
    }
    return result;
}

bool AfterStep(std::uint32_t frame, const FrameDecision &, bool)
{
#ifdef __EMSCRIPTEN__
    if (ProductionLanMode() && UseDenseRollbackProfile())
    {
        EM_ASM({
            globalThis.__eaglerNetplayDenseRollback = true;
            globalThis.__eaglerNetplayMaxSnapshotBytes = $0;
            globalThis.__eaglerNetplayMaxSnapshotBlocks = $1;
            globalThis.__eaglerNetplayRestoreCopiedBytes = $2;
            globalThis.__eaglerNetplayRestoreSkippedBytes = $3;
            globalThis.__eaglerNetplayJournalArenaGrowths = $4;
            globalThis.__eaglerNetplaySnapshotTicks = $5;
            globalThis.__eaglerNetplayConfirmedOnlyTicks = $6;
        }, static_cast<double>(g_MaxSnapshotBytes),
           static_cast<double>(g_MaxSnapshotBlocks),
           static_cast<double>(Th06Rollback::RestoreCopiedBytes()),
           static_cast<double>(Th06Rollback::RestoreSkippedBytes()),
           static_cast<double>(Th06Rollback::ArenaGrowths()),
           g_SnapshotTicks, g_ConfirmedOnlyTicks);
    }
#endif
    if (RollbackAuditEnabled() && (frame + 1u) % 20u == 0)
    {
        EM_ASM({
            globalThis.__eaglerNetplayLanReplayResources ||= Object.create(null);
            globalThis.__eaglerNetplayLanReplayResources[String($0)]=Array.of($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13);
        },frame+1u,g_GameManager.score, g_GameManager.guiScore,g_GameManager.currentStage,g_GameManager.rank,
           GetPlayerLives(0),GetPlayerBombs(0),GetPlayerPower(0),
           GetPlayerLives(1),GetPlayerBombs(1),GetPlayerPower(1),
           GetPlayerLives(2),GetPlayerBombs(2),GetPlayerPower(2));
        // This lives inside SimulateFrame rather than the outer driver so a
        // rollback resimulation overwrites the sample for the same logical
        const auto sample = Th06CanonicalHash::Capture();
        char total[17];
        HashToHex(sample.composite, total);
        EM_ASM({
            const hash = UTF8ToString($0);
            globalThis.__eaglerNetplayLanHash = hash;
            globalThis.__eaglerNetplayLanHashes[String($1)] = hash;
        }, total, frame + 1u);
        if (RollbackAuditEnabled())
        {
            const auto localDebugSample = Th06Rollback::DebugStateHash();
            char meta[17];
            char stage[17];
            char player[17];
            char enemies[17];
            char bullets[17];
            char items[17];
            char localDebug[17];
            char rng[17];
            char game[17];
            char input[17];
            char supervisor[17];
            char player0[17];
            char player1[17];
            char player2[17];
            HashToHex(sample.meta, meta);
            HashToHex(sample.stage, stage);
            HashToHex(sample.player, player);
            HashToHex(sample.enemies, enemies);
            HashToHex(sample.bullets, bullets);
            HashToHex(sample.items, items);
            HashToHex(localDebugSample, localDebug);
            HashToHex(sample.metaRng, rng);
            HashToHex(sample.metaGame, game);
            HashToHex(sample.metaInput, input);
            HashToHex(sample.metaSupervisor, supervisor);
            HashToHex(sample.player0, player0);
            HashToHex(sample.player1, player1);
            HashToHex(sample.player2, player2);
            EM_ASM({
                const detail = Object.create(null);
                detail.composite = UTF8ToString($0);
                detail.meta = UTF8ToString($1);
                detail.stage = UTF8ToString($2);
                detail.player = UTF8ToString($3);
                detail.enemies = UTF8ToString($4);
                detail.bullets = UTF8ToString($5);
                detail.items = UTF8ToString($6);
                detail.counts = [];
                detail.counts[0] = $7;
                detail.counts[1] = $8;
                detail.counts[2] = $9;
                detail.counts[3] = $10;
                globalThis.__eaglerNetplayLanCanonical[String($11)] = detail;
                globalThis.__eaglerNetplayLanLocalDebugHashes[String($11)] = UTF8ToString($12);
            }, total, meta, stage, player, enemies, bullets, items,
               sample.enemyCount, sample.bulletCount, sample.laserCount, sample.itemCount,
               frame + 1u, localDebug);
            EM_ASM({
                const detail = [];
                detail[0] = UTF8ToString($0);
                detail[1] = UTF8ToString($1);
                detail[2] = UTF8ToString($2);
                detail[3] = UTF8ToString($3);
                detail[4] = UTF8ToString($4);
                detail[5] = UTF8ToString($5);
                detail[6] = UTF8ToString($6);
                globalThis.__eaglerNetplayLanCanonicalDetail[String($7)] = detail;
            }, rng, game, input, supervisor, player0, player1, player2, frame + 1u);
            const Player &p0 = g_Players[0];
            EM_ASM({
                const detail = [];
                detail[0] = $0;
                detail[1] = $1;
                detail[2] = $2;
                detail[3] = $3;
                detail[4] = $4;
                detail[5] = $5;
                detail[6] = $6;
                detail[7] = $7;
                detail[8] = $8;
                detail[9] = $9;
                globalThis.__eaglerNetplayLanPlayer0Detail = detail;
            },
               p0.positionCenter.x, p0.positionCenter.y,
               p0.prevPositionCenter.x, p0.prevPositionCenter.y,
               static_cast<int>(p0.playerState), static_cast<int>(p0.isFocus),
               static_cast<int>(p0.playerDirection),
               p0.previousHorizontalSpeed, p0.previousVerticalSpeed,
               static_cast<int>(p0.previousFrameInput));
            EM_ASM({
                const detail = globalThis.__eaglerNetplayLanPlayer0Detail || [];
                detail[10] = $0;
                detail[11] = $1;
                detail[12] = $2;
                detail[13] = $3;
                globalThis.__eaglerNetplayLanPlayer0Detail = detail;
            }, p0.fireBulletTimer.AsFrames(), p0.invulnerabilityTimer.AsFrames(),
               static_cast<int>(p0.orbState), static_cast<int>(p0.bombInfo.isInUse));
        }
    }
    return true;
}

bool CheckRestore(std::uint32_t rollback, std::uint32_t last, std::uint32_t replayFrom)
{
    if (RollbackAuditEnabled())
    {
        const RestoreAuditEntry &expected =
            g_RestoreAudit[replayFrom % g_RestoreAudit.size()];
        const auto actual = Th06CanonicalHash::Capture();
        const auto actualLocalDebug = Th06Rollback::CaptureDebugState();
        if (expected.frame != replayFrom ||
            expected.sample.composite != actual.composite ||
            expected.localDebugHash != actualLocalDebug.aggregate)
        {
            std::printf(
                "netplay rollback audit: FAIL requested=%u restored=%u last=%u tag=%u "
                "local=%016llx/%016llx "
                "composite=%016llx/%016llx meta=%016llx/%016llx "
                "stage=%016llx/%016llx player=%016llx/%016llx "
                "enemies=%016llx/%016llx bullets=%016llx/%016llx "
                "items=%016llx/%016llx counts=%u/%u/%u/%u:%u/%u/%u/%u\n",
                rollback, replayFrom, last, expected.frame,
                static_cast<unsigned long long>(expected.localDebugHash),
                static_cast<unsigned long long>(actualLocalDebug.aggregate),
                static_cast<unsigned long long>(expected.sample.composite),
                static_cast<unsigned long long>(actual.composite),
                static_cast<unsigned long long>(expected.sample.meta),
                static_cast<unsigned long long>(actual.meta),
                static_cast<unsigned long long>(expected.sample.stage),
                static_cast<unsigned long long>(actual.stage),
                static_cast<unsigned long long>(expected.sample.player),
                static_cast<unsigned long long>(actual.player),
                static_cast<unsigned long long>(expected.sample.enemies),
                static_cast<unsigned long long>(actual.enemies),
                static_cast<unsigned long long>(expected.sample.bullets),
                static_cast<unsigned long long>(actual.bullets),
                static_cast<unsigned long long>(expected.sample.items),
                static_cast<unsigned long long>(actual.items),
                expected.sample.enemyCount, expected.sample.bulletCount,
                expected.sample.laserCount, expected.sample.itemCount,
                actual.enemyCount, actual.bulletCount,
                actual.laserCount, actual.itemCount);
            std::printf("netplay rollback audit local-owner differences frame=%u", replayFrom);
            bool anyLocalOwnerDifference = false;
            for (std::size_t i = 0; i < actualLocalDebug.parts.size(); ++i)
            {
                const auto &before = expected.localDebugParts[i];
                const auto &after = actualLocalDebug.parts[i];
                if (before.hash == after.hash)
                    continue;
                anyLocalOwnerDifference = true;
                std::printf(" %s=%016llx/%016llx", after.owner ? after.owner : "unknown",
                            static_cast<unsigned long long>(before.hash),
                            static_cast<unsigned long long>(after.hash));
            }
            if (!anyLocalOwnerDifference)
                std::printf(" none");
            std::printf("\n");
            return false;
        }
    }
    return CheckPool(replayFrom);
}

bool CheckConfirmed(std::uint32_t through)
{
    if (!UseReplayPlaybackCycle() || g_SimFrame == 0)
        return true;
    while (g_NextReplayAuditFrame <= through)
    {
        const ReplayFrameBinding &binding =
            g_ReplayFrameBindings[g_NextReplayAuditFrame % g_ReplayFrameBindings.size()];
        const FrameDecision authoritative = g_Core.PrepareFrame(g_NextReplayAuditFrame);
        if (binding.simFrame != g_NextReplayAuditFrame || binding.stage < 0 ||
            binding.replayFrame < 0 || !authoritative.canAdvance ||
            authoritative.predictedMask != 0)
            return false;
        ReplayExtension::DebugExpectMultiplayerPlaybackFrame(
            binding.stage, binding.replayFrame,
            authoritative.inputs.data(), g_PlayerCount);
        ++g_NextReplayAuditFrame;
    }
    return true;
}

bool Finished()
{
    return (ProbeMode() || UseReplayPlaybackCycle()) && g_SimFrame >= g_TestFrames;
}

int FinishRun()
{
    if (g_Done) return CHAIN_CALLBACK_RESULT_CONTINUE;
    // A low-rate tail keepalive is part of the protocol behavior, not a
    // transport retransmission. It closes the otherwise unavoidable hole where
    // the very last input or its ACK is the packet that gets lost.
    if ((g_DriverTicks % 3u) == 0 && !SendTailKeepalive())
    {
        Fail("tail keepalive");
        return -1;
    }

#if defined(__EMSCRIPTEN__) && defined(TH_ENABLE_MULTIPLAYER_GAMEPLAY) && defined(TH_DEV_TOOLS)
    if (UseReplayPlaybackCycle() && g_SimFrame >= g_TestFrames &&
        g_Core.ConfirmedThroughAllRemotes() >= g_TestFrames - 1 &&
        !g_Core.HasRollbackRequest())
    {
        // Hidden short end-to-end Replay gate. Save only after every input in
        // the recording window is confirmed, outside SimulateFrame and its
        // rollback journal, then return through the real Supervisor/MainMenu
        // Replay path. The default LAN runtime never enables this option.
        if (ReplayExtension::DebugExpectedMultiplayerPlaybackFrames() != g_TestFrames)
        {
            Fail("Replay confirmed input audit incomplete");
            return -1;
        }
        EM_ASM({
            globalThis.__eaglerNetplayReplayExpectedFrames = $0;
            globalThis.__eaglerNetplayReplayInputCoverage = $1;
            globalThis.__eaglerNetplayReplayComparedFrames = 0;
            globalThis.__eaglerNetplayReplayInputMismatch = false;
        }, ReplayExtension::DebugExpectedMultiplayerPlaybackFrames(),
           ReplayExtension::DebugExpectedMultiplayerPlaybackCoverage());
        char replayName[] = "SMOKE";
        FileSystem::CreateDir("./replay");
        ReplayManager::SaveReplay("./replay/th6_01.rpy", replayName);
        EM_ASM({ Module.eaglerOptions.replayViewer = true; });
        g_Supervisor.curState = SUPERVISOR_STATE_MAINMENU;
        return CHAIN_CALLBACK_RESULT_CONTINUE;
    }
#endif

    if (ProbeMode() && g_SimFrame >= g_TestFrames &&
        g_Core.ConfirmedThroughAllRemotes() >= g_TestFrames - 1 &&
        !g_Core.HasRollbackRequest())
    {
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
        const std::uint8_t expectedInputMask =
            static_cast<std::uint8_t>((1u << g_PlayerCount) - 1u);
        if (!g_IndependentInputSlotsObserved ||
            (g_InputSlotObservedMask & expectedInputMask) != expectedInputMask)
        {
            Fail("per-player input slots not exercised");
            return -1;
        }
        if (UsePhysicalInput() && !g_PhysicalInputObserved)
        {
            Fail("physical input not observed");
            return -1;
        }
        if (UsePauseCycle() && (!g_PauseObserved || !g_PauseResumeObserved))
        {
            Fail("pause cycle not completed");
            return -1;
        }
        if (UseRestartCycle() && g_SessionGeneration == 0)
        {
            Fail("restart cycle did not create a new session generation");
            return -1;
        }
        if (UseStageTransitionTest() &&
            (!g_StageTransitionObserved || !g_StageTransitionInputResetObserved ||
             !g_PostTransitionInputObserved))
        {
            Fail("stage transition input lifecycle not completed");
            return -1;
        }
#endif
        const auto sample = Th06Rollback::DebugStateHash();
        PrintHash("FINAL", sample);
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
        if (g_PlayerCount >= 3)
        {
            std::printf(
                "netplay lan stage: PLAYERS p1=(%.2f,%.2f) p2=(%.2f,%.2f) p3=(%.2f,%.2f) independentInputs=1 physicalInput=%d\n",
                g_Players[0].positionCenter.x, g_Players[0].positionCenter.y,
                g_Players[1].positionCenter.x, g_Players[1].positionCenter.y,
                g_Players[2].positionCenter.x, g_Players[2].positionCenter.y,
                UsePhysicalInput() ? 1 : 0);
        }
        else
        {
            std::printf(
                "netplay lan stage: PLAYERS p1=(%.2f,%.2f) p2=(%.2f,%.2f) independentInputs=1 physicalInput=%d\n",
                g_Players[0].positionCenter.x, g_Players[0].positionCenter.y,
                g_Players[1].positionCenter.x, g_Players[1].positionCenter.y,
                UsePhysicalInput() ? 1 : 0);
        }
#endif
        std::printf(
            "netplay lan stage: PASS player=%u players=%u frames=%u sent=%u recv=%u session=%u/%u rollback=%u resim=%u maxRollback=%u predicted=%u confirmed=%u maxSnapshot=%llu buffered=%llu peak=%u/%u/%u/%u pause=%d/%d restart=%u stageMax=%u\n",
            static_cast<unsigned>(g_LocalPlayer), static_cast<unsigned>(g_PlayerCount),
            g_TestFrames, g_InputSender.PacketsSent(),
            g_ReceivedPackets, g_SessionPacketsSent, g_SessionPacketsReceived,
            g_RollbackCount, g_ResimulatedFrames, g_MaxRollbackSpan, g_PredictedFrames,
            static_cast<unsigned>(g_Core.ConfirmedThroughAllRemotes()),
            static_cast<unsigned long long>(g_MaxSnapshotBytes),
            static_cast<unsigned long long>(TransportBufferedAmount()),
            g_PeakEnemies, g_PeakBullets, g_PeakLasers, g_PeakItems,
            g_PauseObserved ? 1 : 0, g_PauseResumeObserved ? 1 : 0,
            static_cast<unsigned>(g_SessionGeneration),
            static_cast<unsigned>(g_HighestStageObserved));
        g_Done = true;
#ifdef __EMSCRIPTEN__
        EM_ASM({ globalThis.__eaglerNetplayLanStageDone = true; });
#endif
        return CHAIN_CALLBACK_RESULT_CONTINUE;
    }
    if (ProbeMode() && g_DriverTicks >= g_TestFrames * 6u)
    {
        Fail("timeout");
        return -1;
    }
    return CHAIN_CALLBACK_RESULT_CONTINUE;
}
} // namespace Scenario
