#include "../callback-session.hpp"
#include "../../replay/callback-playback.hpp"

namespace Netplay::Th07LanStageProbe
{
using FrameDriver = Scenario::Driver;
using RollbackCore = Scenario::Core;
auto &g_Chain = Scenario::calculation;
}

#include "netplay/Th07LanStageProbe.hpp"
namespace Scenario
{
bool RequestedStageFixture(int stage);
bool MatchesRoute(int stage)
{
    return Netplay::Th07LanStageProbe::IsInitialStage(stage) || RequestedStageFixture(stage);
}
}
#define IsInitialStage Scenario::MatchesRoute
#include "netplay/Th07CanonicalHash.hpp"
namespace Scenario
{
void PrepareViewer();
namespace ObservedHash
{
using namespace Netplay::Th07CanonicalHash;
Sample Capture(bool replayStage = false)
{
    PrepareViewer();
    return Netplay::Th07CanonicalHash::Capture(replayStage);
}
}
}
#define Th07CanonicalHash Scenario::ObservedHash
#include "netplay/Th07LanStageProbe.cpp"
#undef Th07CanonicalHash
#undef IsInitialStage

namespace Scenario
{
using namespace Netplay::Th07LanStageProbe;
constexpr std::uint32_t DEFAULT_TEST_FRAMES = 300;
std::uint32_t g_TestFrames = DEFAULT_TEST_FRAMES;
std::uint64_t g_ProbeStartedMs = 0;
int g_TouchWorkload = 0;
bool g_TestIncrementalTouch = false;
bool g_NoRollbackEndpoint = false;
bool g_TestKeepRollbackSnapshots = false;
std::uint32_t g_TestDenseBullets = 0;
bool g_TestDenseCurved = false;
std::uint32_t g_DenseObservedFrames = 0;
std::uint32_t g_DenseMinBullets = 0xffffffffu;
std::uint64_t g_DenseBulletSum = 0;
bool g_IndependentInputSlotsObserved = false;
std::uint8_t g_InputSlotObservedMask = 0;
bool g_PhysicalInputObserved = false;
bool g_PauseObserved = false;
bool g_PauseResumeObserved = false;
bool g_StageTransitionInputResetObserved = false;
bool g_PostTransitionInputObserved = false;
bool g_ReplayPlaybackCycleDispatched = false;
std::uint32_t g_NextReplayAuditFrame = 0;
bool UsePhysicalInput();
bool UseReplayPlaybackCycle();
bool UsePauseCycle();
bool UseRestartCycle();
bool UseStageTransitionTest();
void InjectDenseBulletLoad(std::uint32_t frame)
{
    if (g_TestDenseBullets == 0 || frame != 240)
        return;

    // Test-only moving BulletManager load AFTER the initial respawn grace.
    // The former frame-60 injection was immediately cleared by Player and
    // therefore a peak of 900 did not prove sustained high-density gameplay.
    // Normal movement, ANM, collision, snapshot and drawing remain active.
    // Tests must assert the observed minimum, not just the creation count.
    EnemyBulletShooter shooter;
    shooter.sprite = 0;
    shooter.spriteOffset = 0;
    shooter.count1 = 1;
    shooter.count2 = 1;
    shooter.aimMode = BULLET_AIM_RING_ABSOLUTE;
    shooter.speed1 = 0.0625f;
    shooter.speed2 = 0.0625f;
    shooter.flags = 0;
    if (g_TestDenseCurved)
    {
        // Sustained nontrivial engine command workload. The radius stays in
        // the upper playfield; do not turn off normal ANM/collision processing.
        shooter.speed1 = shooter.speed2 = 1.5f;
        shooter.AddAngleAccelCommand(0, 0, 1000000, 0.06f, 0.0f);
    }
    for (std::uint32_t index = 0; index < g_TestDenseBullets; ++index)
    {
        if (g_TestDenseCurved) shooter.sprite = static_cast<i16>(index % 8u);
        shooter.pos.x = 96.0f + static_cast<float>(index % 24u) * 8.0f;
        shooter.pos.y = 96.0f + static_cast<float>((index / 24u) % 20u) * 8.0f;
        shooter.angle1 = static_cast<float>(index % 4u) * 1.5707963267948966f;
        shooter.pos.z = 0.0f;
        if (g_BulletManager.SpawnBulletPattern(&shooter) != 0)
            break;
    }
}
bool ProbeMode();
std::uint16_t LocalScript(std::uint8_t player, std::uint32_t frame);
bool UseRestartCycle()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return Module.eaglerOptions?.netplayRestartCycle ? 1 : 0; }) != 0;
#else
    return false;
#endif
}

bool UseReplayPlaybackCycle()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({
        return Module.eaglerOptions?.netplayReplayPlaybackCycle ? 1 : 0;
    }) != 0;
#else
    return false;
#endif
}

bool DetailedCanonicalTelemetry()
{
#ifdef __EMSCRIPTEN__
    if (ProbeMode())
        return true;
    return EM_ASM_INT({ return Module.eaglerOptions?.netplayScriptedInput ? 1 : 0; }) != 0;
#else
    return false;
#endif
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
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return Module.eaglerOptions?.netplayStageTransition ? 1 : 0; }) != 0;
#else
    return false;
#endif
}

bool RollbackAuditEnabled()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return Module.eaglerOptions?.netplayRollbackAudit ? 1 : 0; }) != 0;
#else
    return false;
#endif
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
#ifdef __EMSCRIPTEN__
    if (EM_ASM_INT({ return Module.eaglerOptions?.netplayScriptedInput ? 1 : 0; }) != 0)
        return false;
    return ProductionLanMode() ||
           EM_ASM_INT({ return Module.eaglerOptions?.netplayPhysicalInput ? 1 : 0; }) != 0;
#elif defined(EAGLER_CALLBACK_HOST)
    return ProductionLanMode();
#else
    return false;
#endif
}

bool UsePauseCycle()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return Module.eaglerOptions?.netplayPauseCycle ? 1 : 0; }) != 0;
#else
    return false;
#endif
}

bool RequestedStageFixture(int stage)
{
#ifdef __EMSCRIPTEN__
    return ProbeMode() && EM_ASM_INT({
        return Module.eaglerOptions?.netplayTestStage === $0 ? 1 : 0;
    }, stage) != 0;
#else
    (void)stage;
    return false;
#endif
}
std::uint16_t LocalScript(std::uint8_t player, std::uint32_t frame)
{
    if (UseRestartCycle() && g_SessionGeneration == 0 && frame >= 600 && frame <= 660)
    {
        // Exact vanilla Pause -> Reset path.  P1 opens Pause at frame 600 and
        // hits the dedicated Reset edge after the menu is live.  The resulting
        // Supervisor state 10 must retire this rollback session, rebuild the
        // GameManager, then synchronize a fresh generation from frame zero.
        if (player != 0)
            return 0;
        if (frame == 600)
            return TH_BUTTON_MENU;
        if (frame == 620)
            return TH_BUTTON_RESET;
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

void ApplyLifecycleFixtureStart()
{
#if defined(__EMSCRIPTEN__) && defined(TH_DEV_TOOLS)
    if(g_SpectatorMode&&EM_ASM_INT({return Module.eaglerOptions?.netplayReplayFixtureStart?1:0;})){
        for(std::uint8_t player=0;player<g_PlayerCount;++player){
            SetPlayerLives(player,8);g_Players[player].playerState=PLAYER_STATE_INVULNERABLE;
            g_Players[player].invulnerabilityTimer=0x3fffffff;
        }
    }
#endif
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    if (UseStageTransitionTest() || RequestedStageFixture(g_GameManager.currentStage))
    {
        // Upstream's full-run preset is invincible as well: the purpose of
        // this harness is to exercise the real normal-route stage lifecycle,
        // not measure how long a deterministic bot survives. Keep that test
        // policy local to the probe so production Player/GameManager semantics
        // stay untouched.
        for (std::uint8_t player = 0; player < g_PlayerCount; ++player)
        {
            SetPlayerLives(player, 8);
            g_Players[player].playerState = PLAYER_STATE_INVULNERABLE;
            g_Players[player].invulnerabilityTimer = 0x3fffffff;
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
    g_TestIncrementalTouch = ProbeMode() && EM_ASM_INT({
        return Module.eaglerOptions?.netplayTestIncrementalTouch ? 1 : 0;
    }) != 0;
    g_NoRollbackEndpoint = ProbeMode() && EM_ASM_INT({
        return Module.eaglerOptions?.netplayTestNoRollback ? 1 : 0;
    }) != 0;
    g_TestKeepRollbackSnapshots = ProbeMode() && g_NoRollbackEndpoint && EM_ASM_INT({
        return Module.eaglerOptions?.netplayTestKeepRollbackSnapshots ? 1 : 0;
    }) != 0;
    g_TestDenseBullets = ProbeMode() ? static_cast<std::uint32_t>(EM_ASM_INT({
        const value = Module.eaglerOptions?.netplayTestDenseBullets;
        return Number.isInteger(value) && value >= 0 && value <= 960 ? value : 0;
    })) : 0u;
    g_TestDenseCurved = ProbeMode() && g_TestDenseBullets && EM_ASM_INT({
        return Module.eaglerOptions?.netplayTestDenseCurved ? 1 : 0;
    }) != 0;
    EM_ASM({ globalThis.__eaglerNetplayDenseCurved = !!$0; }, g_TestDenseCurved);
    EM_ASM({
        globalThis.__eaglerNetplayNoRollback = !!$0;
        globalThis.__eaglerNetplayKeepRollbackSnapshots = !!$1;
        globalThis.__eaglerNetplayDenseBullets = $2 >>> 0;
    }, g_NoRollbackEndpoint ? 1 : 0, g_TestKeepRollbackSnapshots ? 1 : 0,
       g_TestDenseBullets);
    g_TouchWorkload = ProbeMode() ? EM_ASM_INT({
        return Math.max(0, ['default', 'steady', 'variable', 'stop', 'reverse', 'burst']
            .indexOf(Module.eaglerOptions?.netplayTouchWorkload));
    }) : 0;
    g_ProbeStartedMs = SDL_GetTicks();
    g_DenseObservedFrames = 0;
    g_DenseMinBullets = 0xffffffffu;
    g_DenseBulletSum = 0;
    g_ReplayPlaybackCycleDispatched = false;
    g_NextReplayAuditFrame = 0;
#ifdef TH_DEV_TOOLS
    if (UseReplayPlaybackCycle())
        ReplayExtension::DebugResetMultiplayerPlaybackAudit();
#endif

    g_IndependentInputSlotsObserved = g_PhysicalInputObserved = false;
    g_StageTransitionInputResetObserved = g_PostTransitionInputObserved = false;
    g_PauseObserved = g_PauseResumeObserved = false;
    g_InputSlotObservedMask = 0;
    if (g_NoRollbackEndpoint) g_DemandSnapshots = !g_TestKeepRollbackSnapshots;
    ApplyLifecycleFixtureStart();
}

bool Core::Reset(CoreConfig coreConfig)
{
    ResetRun();
    // Keep explicit displacement extrapolation in the old benchmark only.
    if (ProbeMode())
        coreConfig.maxDirectTouchDeltaPredictionFrames = static_cast<std::uint8_t>(EM_ASM_INT({
            const value = Module.eaglerOptions?.netplayTouchDeltaPredictionFrames;
            return Number.isInteger(value) && value >= 0 && value <= 6 ? value : 0;
        }));
    if (coreConfig.maxDirectTouchDeltaPredictionFrames)
    {
        coreConfig.maxDirectionPredictionFrames = 3;
        coreConfig.prediction = InputPrediction::RecentSample;
    }
    else coreConfig.prediction = InputPrediction::ConfirmedHold;
    coreConfig.allowPrediction = !g_NoRollbackEndpoint;
    EM_ASM({ globalThis.__eaglerNetplayTouchDeltaPredictionFrames = $0; },
           coreConfig.maxDirectTouchDeltaPredictionFrames);
    return Netplay::RollbackCore::Reset(coreConfig);
}

FrameInput LocalInput(std::uint32_t frame, const FrameInput &physical)
{
    // Deterministic restart smoke uses the real production BrowserPeerTransport
    // but scripted gameplay/menu edges so both browser instances exercise the
    // same Pause -> Reset lifecycle without host-window focus races.
    if (UseRestartCycle())
        return FrameInput(LocalScript(g_LocalPlayer, frame));
    if (!UsePhysicalInput())
    {
        FrameInput input(LocalScript(g_LocalPlayer, frame));
        // Controlled test-only traces. Production touch samples are unmodified.
        if (g_TouchWorkload != 0)
        {
            input.analogMode = AnalogMode::DirectTouch;
            input.touchUsed = true;
            const auto phase = (frame + g_LocalPlayer * 13u) % 300u;
            input.x = g_LocalPlayer == 0 ? 0.5f : -0.5f;
            input.y = 0.125f;
            if (g_TouchWorkload == 2)
            {
                input.x += (static_cast<int>(phase % 17) - 8) * 0.015625f;
                input.y = (static_cast<int>(phase % 11) - 5) * 0.03125f;
            }
            if (g_TouchWorkload == 3 && phase >= 120)
                input.x = input.y = 0.0f;
            if (g_TouchWorkload == 4 && phase >= 150)
            {
                input.x = -input.x;
                input.y = -input.y;
            }
            if (g_TouchWorkload == 5)
            {
                input.x = phase % 3 == 0 ? input.x * 3 : 0.0f;
                input.y = phase % 3 == 0 ? input.y * 3 : 0.0f;
            }
            if (g_TestIncrementalTouch)
            {
                input.analogMode = frame % 300 == 0 ? AnalogMode::DirectTouchBegin : AnalogMode::DirectTouchDelta;
                if (g_TouchWorkload == 3 && phase >= 120) input.analogMode = AnalogMode::None;
            }
            return input;
        }
        if (UseReplayPlaybackCycle() || EM_ASM_INT({ return Module.eaglerOptions?.netplayAnalogInput ? 1 : 0; }))
        {
            // Match TH06's hidden Replay profile and cover the complete input
            // record while keeping Stage 1 movement deliberately small.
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
                if (g_TestIncrementalTouch)
                    input.analogMode = frame % 20 == 0 ? AnalogMode::DirectTouchBegin : AnalogMode::DirectTouchDelta;
                input.x = g_LocalPlayer == 0 ? 0.5f : -0.5f;
                input.y = (frame & 1u) != 0 ? 0.25f : -0.25f;
                input.unlimited = ((frame / 20u) & 1u) != 0;
                input.touchUsed = true;
            }
            input.touchBomb = frame == 173u + g_LocalPlayer;
        }
        return input;
    }

    if (g_PerfTelemetry)
        EM_ASM({ globalThis.__th07InputLatencyProbe?.capture($0, $1, !!$2); },
               frame, g_Core.LocalFrameForCapture(frame),
               (physical.x != 0.0f || physical.y != 0.0f) ? 1 : 0);
    if (physical.buttons || physical.analogMode != AnalogMode::None)
        g_PhysicalInputObserved = true;
    return physical;
}

bool BeforeStep(std::uint32_t frame, const FrameDecision &, bool)
{
    CapturePool(frame);
    return true;
}

int Calculate(std::uint32_t frame, const FrameDecision &decision, bool resimulation)
{
    InjectDenseBulletLoad(frame);
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    if (UseStageTransitionTest() && frame >= 3000u &&
        (g_GameManager.currentStage == 1 ||
         (g_GameManager.currentStage == 5 && RequestedStageFixture(5))))
    {
        // Stage-transition smoke fixture: once the real boss can take
        // damage, deplete its remaining life and let the normal ECL death,
        // results, Supervisor, and GameManager::RegisterChain flow advance.
        // This never writes currentStage or the GUI completion flags.
        for (Enemy *boss : g_EnemyManager.bosses)
        {
            if (!boss || !boss->active || !boss->isBoss || !boss->canBeDamaged ||
                boss->life <= 0)
                continue;
            boss->life = 0;
            std::printf(
                "netplay lan stage: FIXTURE stage-transition frame=%u confirmed=%u predictedMask=0x%x\n",
                frame,
                static_cast<unsigned>(g_Core.ConfirmedThroughAllRemotes()),
                static_cast<unsigned>(decision.predictedMask));
        }
    }
#endif
    const std::uint8_t stageBeforeCalc =
        static_cast<std::uint8_t>(g_GameManager.currentStage);
    const int result = ::g_Chain.RunCalcChain();
    if (g_TestDenseBullets != 0 && !resimulation && frame >= 300u)
    {
        const auto bullets = static_cast<std::uint32_t>(std::max(0, g_BulletManager.bulletCount));
        ++g_DenseObservedFrames;
        g_DenseMinBullets = std::min(g_DenseMinBullets, bullets);
        g_DenseBulletSum += bullets;
    }
    const bool stageChangedDuringCalc =
        static_cast<std::uint8_t>(g_GameManager.currentStage) != stageBeforeCalc;
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    if (UsePauseCycle())
    {
        if (g_GameManager.isInPauseMenu || g_GameManager.isPaused)
            g_PauseObserved = true;
        else if (g_PauseObserved && frame > 680)
            g_PauseResumeObserved = true;
    }
#endif

    bool allInputSlotsMatch = true;
    for (std::uint8_t player = 0; player < g_PlayerCount; ++player)
    {
        allInputSlotsMatch &= g_CurFrameGameInputs[player] == decision.inputs[player].buttons;
        if (decision.inputs[player].buttons != 0 ||
            decision.inputs[player].analogMode != AnalogMode::None)
            g_InputSlotObservedMask |= static_cast<std::uint8_t>(1u << player);
    }
    if (stageChangedDuringCalc)
        g_StageTransitionInputResetObserved = std::all_of(g_CurFrameGameInputs, g_CurFrameGameInputs + g_PlayerCount,
                                                         [](auto input) { return input == 0; });
    if (g_StageTransitionObserved && !stageChangedDuringCalc && allInputSlotsMatch)
        g_PostTransitionInputObserved = true;
    if (decision.inputs[0] != decision.inputs[1] ||
        (g_PlayerCount >= 3 && decision.inputs[2] != decision.inputs[0]))
        g_IndependentInputSlotsObserved = true;
    if (UseStageTransitionTest() && !resimulation && (frame % 1800u) == 0u)
    {
        const i32 msg = g_Gui.impl ? g_Gui.impl->msg.currentMsgIdx : -999;
        const i32 msgTime = g_Gui.impl ? g_Gui.impl->msg.timer.GetCurrent() : -1;
        const i32 finishedStage = g_Gui.impl ? g_Gui.impl->finishedStage : -1;
        const i32 scoreTransition = g_Gui.impl ? g_Gui.impl->transitionToScoreScreen : -1;
        EclTimeline &timeline = g_EnemyManager.timelines[0];
        const i32 timelineTime = timeline.timelineTime.GetCurrent();
        const i32 timelineInstrTime = timeline.timelineInstr ? timeline.timelineInstr->time : -999;
        const i32 timelineOpcode = timeline.timelineInstr ? timeline.timelineInstr->opcode : -999;
        Enemy *boss = g_EnemyManager.bosses[0];
        std::printf(
            "netplay lan stage: PROGRESS player=%u frame=%u stage=%d stageFrames=%d msg=%d msgTime=%d finished=%d scoreTransition=%d enemies=%d timeline=%d/%d/%d boss=%d bossLife=%d/%d bossTimer=%d bossDamage=%d bossPos=%.1f/%.1f playerX=%.1f/%.1f/%.1f playerState=%d/%d/%d lives=%d/%d/%d\n",
            static_cast<unsigned>(g_LocalPlayer), frame,
            g_GameManager.currentStage, g_GameManager.framesThisStage,
            msg, msgTime, finishedStage, scoreTransition,
            g_EnemyManager.enemyCountReal, timelineTime, timelineInstrTime, timelineOpcode,
            boss ? 1 : 0, boss ? boss->life : -1, boss ? boss->maxLife : -1,
            boss ? boss->timer.GetCurrent() : -1, boss ? boss->canBeDamaged : 0,
            boss ? boss->pos.x : -999.0f, boss ? boss->pos.y : -999.0f,
            g_Players[0].pos.x, g_Players[1].pos.x,
            g_Players[2].pos.x,
            g_Players[0].playerState, g_Players[1].playerState, g_Players[2].playerState,
            GetPlayerLives(0), GetPlayerLives(1), GetPlayerLives(2));
    }
    return result;
}

bool AfterStep(std::uint32_t frame, const FrameDecision &, bool resimulation)
{
    if (g_PerfTelemetry && !resimulation)
        EM_ASM({ globalThis.__th07InputLatencyProbe?.simulate($0); }, frame);
    if (g_DenseObservedFrames)
    {
        EM_ASM({
            const perf = globalThis.__eaglerNetplayPerf ||= {};
            perf.denseObservedFrames = $0;
            perf.denseMinBullets = $1;
            perf.denseMeanBullets = $2;
        }, g_DenseObservedFrames, g_DenseMinBullets, static_cast<double>(g_DenseBulletSum) / g_DenseObservedFrames);
    }
    const std::uint32_t canonicalInterval =
        (UseStageTransitionTest() || RollbackAuditEnabled()) ? 20u : 300u;
    if (ProductionLanMode() && ((frame + 1u) % canonicalInterval) == 0u)
    {
        EM_ASM({
            globalThis.__eaglerNetplayLanReplayResources ||= Object.create(null);
            globalThis.__eaglerNetplayLanReplayResources[String($0)]=Array.of($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13);
        },frame+1u,g_GameManager.globals->score, g_GameManager.globals->guiScore,g_GameManager.currentStage,g_GameManager.rank.rank,
           GetPlayerLives(0),GetPlayerBombs(0),GetPlayerPower(0),
           GetPlayerLives(1),GetPlayerBombs(1),GetPlayerPower(1),
           GetPlayerLives(2),GetPlayerBombs(2),GetPlayerPower(2));
        const auto sample = Th07CanonicalHash::Capture(true);
        char total[17];
        HashToHex(sample.composite, total);
        EM_ASM({
            const hash = UTF8ToString($0);
            globalThis.__eaglerNetplayLanHash = hash;
            globalThis.__eaglerNetplayLanHashes[String($1)] = hash;
        }, total, frame + 1u);
        if (DetailedCanonicalTelemetry())
        {
            char meta[17], multiplayer[17], stage[17], player[17];
            char metaRng[17], metaGame[17], metaInput[17], metaSupervisor[17];
            char enemies[17], bullets[17], items[17];
            char player0[17], player1[17], player2[17];
            HashToHex(sample.meta, meta);
            HashToHex(sample.metaRng, metaRng);
            HashToHex(sample.metaGame, metaGame);
            HashToHex(sample.metaInput, metaInput);
            HashToHex(sample.metaSupervisor, metaSupervisor);
            HashToHex(sample.multiplayer, multiplayer);
            HashToHex(sample.stage, stage);
            HashToHex(sample.player, player);
            HashToHex(sample.enemies, enemies);
            HashToHex(sample.bullets, bullets);
            HashToHex(sample.items, items);
            HashToHex(sample.player0, player0);
            HashToHex(sample.player1, player1);
            HashToHex(sample.player2, player2);
            EM_ASM({
                globalThis.__eaglerNetplayLanCanonical ||= Object.create(null);
                const entry = Object.create(null);
                entry.meta = UTF8ToString($0);
                entry.multiplayer = UTF8ToString($1);
                entry.stage = UTF8ToString($2);
                entry.player = UTF8ToString($3);
                entry.enemies = UTF8ToString($4);
                entry.bullets = UTF8ToString($5);
                entry.items = UTF8ToString($6);
                entry.counts = [];
                entry.counts[0] = $7;
                entry.counts[1] = $8;
                entry.counts[2] = $9;
                entry.counts[3] = $10;
                globalThis.__eaglerNetplayLanCanonical[String($11)] = entry;
            }, meta, multiplayer, stage, player, enemies, bullets, items,
               sample.enemyCount, sample.bulletCount, sample.laserCount, sample.itemCount,
               frame + 1u);
            EM_ASM({
                globalThis.__eaglerNetplayLanCanonicalPlayers ||= Object.create(null);
                const players = [];
                players[0] = UTF8ToString($0);
                players[1] = UTF8ToString($1);
                players[2] = UTF8ToString($2);
                globalThis.__eaglerNetplayLanCanonicalPlayers[String($3)] = players;
            }, player0, player1, player2, frame + 1u);
            EM_ASM({
                globalThis.__eaglerNetplayLanCanonicalMeta ||= Object.create(null);
                const detail = [];
                detail[0] = UTF8ToString($0);
                detail[1] = UTF8ToString($1);
                detail[2] = UTF8ToString($2);
                detail[3] = UTF8ToString($3);
                globalThis.__eaglerNetplayLanCanonicalMeta[String($4)] = detail;
            }, metaRng, metaGame, metaInput, metaSupervisor, frame + 1u);
        }
    }
    return true;
}

bool CheckRestore(std::uint32_t, std::uint32_t, std::uint32_t replayFrom)
{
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
    return ProbeMode() && g_SimFrame >= g_TestFrames;
}

int FinishRun()
{
    if (ProbeMode() && g_Done)
    {
        // A finished test endpoint still owes the slower endpoint its final
        // input/ACK. Do not strand it behind the last redundant packet window.
        if (g_Initialized && !g_SpectatorMode && g_SimFrame >= g_TestFrames && TransportIsOpen())
        {
            ++g_DriverTicks;
            if ((g_DriverTicks % 3u) == 0u)
            {
                (void)DrainPackets();
                (void)SendTailKeepalive();
            }
        }
        return CHAIN_CALLBACK_RESULT_CONTINUE;
    }
    if (!DrainPackets() || !ReconcileRollback())
    {
        Fail("final reconcile");
        return -1;
    }
    if (g_ReconcileShouldYield)
        return CHAIN_CALLBACK_RESULT_CONTINUE;
    // A low-rate tail keepalive is part of the protocol behavior, not a
    // transport retransmission. It closes the otherwise unavoidable hole where
    // the very last input or its ACK is the packet that gets lost.
    if ((g_DriverTicks % 3u) == 0 && !SendTailKeepalive())
    {
        Fail("tail keepalive");
        return -1;
    }

#if defined(__EMSCRIPTEN__) && defined(TH_ENABLE_MULTIPLAYER_GAMEPLAY) && defined(TH_DEV_TOOLS)
    if (UseReplayPlaybackCycle() && !g_ReplayPlaybackCycleDispatched &&
        g_SimFrame >= g_TestFrames &&
        g_Core.ConfirmedThroughAllRemotes() >= g_TestFrames - 1 &&
        !g_Core.HasRollbackRequest())
    {
        // Test-only short end-to-end gate. Save only after every input in the
        // recording window is authoritative, then use TH07's established
        // gameplay-quit Supervisor transition to reach the real Replay menu.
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
        std::filesystem::create_directory(
            std::filesystem::u8path(FileSystem::GetPrefPath("replay")));
        const std::string replayPath =
            FileSystem::GetPrefPath("replay/th7_01.rpy");
        ReplayManager::SaveReplay(replayPath.c_str(), replayName);
        EM_ASM({ Module.eaglerOptions.replayViewer = true; });
        g_ReplayPlaybackCycleDispatched = true;
        g_Supervisor.curState = 7;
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
        const auto sample = Th07CanonicalHash::Capture(true);
        PrintHash("FINAL", sample);
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
        if (g_PlayerCount >= 3)
        {
            std::printf(
                "netplay lan stage: PLAYERS p1=(%.2f,%.2f) p2=(%.2f,%.2f) p3=(%.2f,%.2f) independentInputs=1 physicalInput=%d\n",
                g_Players[0].pos.x, g_Players[0].pos.y,
                g_Players[1].pos.x, g_Players[1].pos.y,
                g_Players[2].pos.x, g_Players[2].pos.y,
                UsePhysicalInput() ? 1 : 0);
        }
        else
        {
            std::printf(
                "netplay lan stage: PLAYERS p1=(%.2f,%.2f) p2=(%.2f,%.2f) independentInputs=1 physicalInput=%d\n",
                g_Players[0].pos.x, g_Players[0].pos.y,
                g_Players[1].pos.x, g_Players[1].pos.y,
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
    // Driver callbacks are display-paced and can retry without advancing a
    // frame. Counting them as 60 Hz seconds prematurely failed 120/165 Hz
    // peers while the slower endpoint was still delivering the final inputs.
    // Keep a bounded six-times-real-time test deadline; the independent
    // 15-second missing-input watchdog remains unchanged.
    if (ProbeMode() && SDL_GetTicks() - g_ProbeStartedMs >=
        std::max<std::uint64_t>(30000, static_cast<std::uint64_t>(g_TestFrames) * 100u))
    {
        Fail("timeout");
        return -1;
    }
    return CHAIN_CALLBACK_RESULT_CONTINUE;
}
} // namespace Scenario
