#include "Th06LanStageProbe.hpp"

#include <eagler/audio/ReplayMusicScope.hpp>
#include <eagler/netplay/FrameDriver.hpp>
#include <eagler/netplay/NetplayInput.hpp>
#include <eagler/netplay/NetplayProtocol.hpp>
#include <eagler/netplay/NetplaySession.hpp>
#include "NetplaySideEffects.hpp"
#include <eagler/netplay/SnapshotPolicy.hpp>
#include "Th06CanonicalHash.hpp"
#include "Th06RollbackState.hpp"
#include "NetplayTransportConfig.hpp"
#ifdef EAGLER_CALLBACK_HOST
#include <eagler/netplay/SdlCallbackRoom.hpp>
#else
#include <eagler/netplay/BrowserPeerTransport.hpp>
#endif
#include <eagler/netplay/InputRepairBudget.hpp>
#include <eagler/netplay/FrameAdvantageWindow.hpp>
#include <eagler/netplay/FramePacingPolicy.hpp>
#include <eagler/netplay/ConfirmedInputWatchdog.hpp>
#include <eagler/netplay/SpectatorStagePlayback.hpp>
#include <eagler/netplay/SpectatorStagePublisher.hpp>
#include <eagler/netplay/SpectatorPublicationTail.hpp>
#include "ReplayStageStart.hpp"
#include <eagler/netplay/SpectatorStageView.hpp>

#include "BulletManager.hpp"
#include "AsciiManager.hpp"
#include "Chain.hpp"
#include "Controller.hpp"
#include "EnemyManager.hpp"
#include "EnemyEclInstr.hpp"
#include "FileSystem.hpp"
#include "GameManager.hpp"
#include "Gui.hpp"
#include "ItemManager.hpp"
#include "MainMenu.hpp"
#include "Player.hpp"
#include "ReplayExtension.hpp"
#include "ReplayManager.hpp"
#include "Rng.hpp"
#include "SoundPlayer.hpp"
#include "Stage.hpp"
#include "Supervisor.hpp"
#include "Touch.hpp"
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
#include "multiplayer/GameplaySession.hpp"
#endif

#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <utility>
#include <vector>

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#endif

namespace Netplay::Th06LanStageProbe
{
namespace
{
constexpr std::uint64_t SESSION_ID = 0x5448364c414e5331ull; // TH6LANS1
constexpr std::uint32_t GAME_ID_TH06 = 6;
// TH06 starts with the first gameplay ABI: synchronized stable player lanes,
// rollback, stage transitions and shared pause/retry state.
// ABI 2 adds the synchronized TH06 gameplay lifecycle and isolates
// multiplayer Result persistence from ordinary score.dat progression.
// Confirmed gameplay retires before vanilla local Ending/Result take over.
// ABI 4 adds the cross-frame ExInsShootStarPattern ECL sidecar to rollback.
// Older peers must fail the room gate before a rollback through that pattern
// can silently reuse future player-position/random-angle state.
// ABI 5 removes multiplayer Continue: total team wipe keeps the deterministic
// 180-logical-frame grace, then requests Result directly. Retry/Continue is a
// forbidden fallback path rather than part of the synchronized run lifecycle.
static std::uint32_t GameplayAbi() { return TH06_MULTI_GAMEPLAY_ABI | (MultiplayerGameplay::IsChallengeMode() ? 0x10000u : 0u) | (MultiplayerGameplay::KeepBulletsOnMiss() ? 0x20000u : 0u); }

#ifdef EAGLER_CALLBACK_HOST
using eagler::netplay::callbackRoom;
NativeStagePeerTransport g_StageTransport{Netplay::TransportConfig::Profile};
#else
BrowserPeerTransport g_StageTransport{Netplay::TransportConfig::Profile};
#endif
RollbackCore g_Core;
class StageDriver final : public FrameDriver
{
public:
    using FrameDriver::FrameDriver;
    int result = -1;
    bool Step(std::uint32_t frame, const FrameDecision &decision, bool replay) override;
    RestoreResult Restore(std::uint32_t mismatch, std::uint32_t last,
                          std::uint32_t &replayFrom) override;
    void CommitCorrection() override;
    bool CommitConfirmed(std::uint32_t through) override;
};
StageDriver g_Driver(g_Core);
SessionGate g_Session;
bool g_Initialized = false;
bool g_Active = false;
bool g_Done = false;
bool g_ProductionTransportStarted = false;
bool g_LastTickAdvanced = false;
std::uint32_t g_SessionGeneration = 0;
std::uint32_t g_RoomRunGenerationBase = 0;
std::uint16_t g_GameplayStartSeed = 0;
std::uint8_t g_LocalPlayer = 0;
std::uint8_t g_PlayerCount = 2;
std::uint32_t g_SimFrame = 0;
std::uint32_t g_DriverTicks = 0;
std::uint32_t g_UiCaptureFrame = 0;
std::uint64_t g_NextUiCaptureNs = 0;
FrameInput g_LastUiCapture;
bool g_HaveLastUiCapture = false;
std::uint32_t g_Sequence = 1;
std::uint32_t g_LastReceivedSequence = 0;
std::uint32_t g_SentPackets = 0;
std::uint32_t g_ReceivedPackets = 0;
std::uint32_t g_SessionPacketsSent = 0;
std::uint32_t g_SessionPacketsReceived = 0;
std::uint32_t g_LastHelloSendTick = 0;
std::uint32_t g_LastReadySendTick = 0;
std::uint32_t g_PredictedFrames = 0;
std::uint32_t g_RollbackCount = 0;
std::uint32_t g_ResimulatedFrames = 0;
std::uint32_t g_MaxRollbackSpan = 0;
std::uint32_t g_SnapshotTicks = 0;
std::uint32_t g_ConfirmedOnlyTicks = 0;
std::size_t g_MaxSnapshotBytes = 0;
std::size_t g_MaxSnapshotBlocks = 0;
bool g_FrontierSnapshots = false;
bool g_DemandSnapshots = false;

struct ReplayFrameBinding
{
    std::uint32_t simFrame = INVALID_FRAME;
    i32 stage = -1;
    i32 replayFrame = -1;
};
std::array<ReplayFrameBinding, INPUT_HISTORY_SIZE> g_ReplayFrameBindings{};
std::array<ConfirmedInputWatchdog, MAX_PLAYERS> g_RemoteInputWatchdogs{};
std::uint32_t g_DirectTouchBeginCaptures = 0;
std::uint32_t g_DirectTouchDeltaCaptures = 0;
bool g_SpectatorMode = false;
bool g_SpectatorRunRetired = false;
std::uint32_t g_NextSpectatorPublishFrame = 0;
std::uint32_t g_NextSpectatorReceiveFrame = 0;
SpectatorStagePublisher g_SpectatorPublisher;
SpectatorStagePlayback g_SpectatorPlayback;
SpectatorStageView g_SpectatorView;
SpectatorStageEvent g_PendingSpectatorBootstrap{};
bool g_HavePendingSpectatorBootstrap = false;
std::uint8_t g_SpectatorBossSlotsThisFrame = 0;
bool g_SpectatorNativeStageReady = false;
bool g_SpectatorPublisherReady = false;
SpectatorPublicationTail g_SpectatorPublicationTail;
bool g_SpectatorPublisherEligible = false;
bool g_SpectatorLaneStopped = false;
std::array<std::uint32_t, MAX_PLAYERS> g_LastRemoteSenderFrame{};
std::array<FrameAdvantageWindow, MAX_PLAYERS> g_PeerTimeSync{};
std::array<std::uint32_t, MAX_PLAYERS> g_PredictionDepth{};
std::array<std::uint32_t, MAX_PLAYERS> g_RollbackByPlayer{};
std::array<InputRepairBudget, MAX_PLAYERS> g_InputRepairBudgets{};
bool g_ReliableInputRepair = false;
double g_RecommendedLead = 0.0;
double g_SimulationIntervalScale = 1.0;

bool ProductionLanMode();
void DisableSpectatorPublisher(std::uint32_t frame, const char *reason);
void ClearTransientModes();
void PublishConfirmedSpectatorFrames();
void PresentConfirmedMisses(std::uint32_t confirmedFrame, bool audible = true);
void Fail(const char *reason);

std::uint64_t CurrentSessionId()
{
    // Leaving gameplay and later starting a new run creates a new rollback
    // session even if the browser keeps the same RTC/DataChannel transport
    // alive. Generation 0 preserves the initial wire id; later generations
    // reject late packets from a retired run.
    return SESSION_ID ^
           (static_cast<std::uint64_t>(g_SessionGeneration - g_RoomRunGenerationBase) *
            0x9e3779b97f4a7c15ull);
}

constexpr std::uint32_t SPECTATOR_REPLAY_SCHEMA = SpectatorReplayStart::Schema;


bool EncodeSpectatorReplayStart(std::vector<std::uint8_t>* bytes) {
    return SpectatorReplayStart::Encode(bytes);
}

void ReportSpectatorReplayBoundary(std::uint32_t frame,std::uint8_t predictedMask=0);

bool RestoreSpectatorReplayStart(const SpectatorStageEvent& event) {
    if(event.game!='6'||event.schema!=SPECTATOR_REPLAY_SCHEMA||
       !SpectatorReplayStart::Prepare(event.state,event.stage,event.playerCount))return false;
    SideEffects::SetSpeculative(true);
    // Spectator restore bypasses the title's normal transition and must retire
    // its calc, draw and texture owners before the new stage claims their slots.
    g_Chain.Cut(g_MainMenu.chainCalc);
    GameManager::CutChain();
    ReplayManager::SaveReplay(nullptr,nullptr);
    SpectatorReplayStart::prepared.setup.spectator=true;
    if(!MultiplayerGameplay::Configure(SpectatorReplayStart::prepared.setup)){
        SpectatorReplayStart::Finish();SideEffects::SetSpeculative(false);return false;
    }
    g_GameManager.currentStage=static_cast<i32>(event.stage)-1;
    g_GameManager.difficulty=static_cast<decltype(g_GameManager.difficulty)>(SpectatorReplayStart::prepared.difficulty);
    g_GameManager.character=SpectatorReplayStart::prepared.setup.players[0].character;
    g_GameManager.shotType=SpectatorReplayStart::prepared.setup.players[0].shot;
    g_GameManager.isInPracticeMode = 0; g_GameManager.isInMenu = 0; g_GameManager.isInGameMenu = 0; g_GameManager.isInRetryMenu = 0;
    g_GameManager.isInReplay = 1;
    g_Supervisor.curState=SUPERVISOR_STATE_MAINMENU;
    g_Supervisor.wantedState=SUPERVISOR_STATE_GAMEMANAGER;
    const bool constructed=GameManager::RegisterChain()==ZUN_SUCCESS;
    const bool initialized=SpectatorReplayStart::Finish();
    g_GameManager.isInReplay = 0;
    SideEffects::SetSpeculative(false);
    if(!constructed||!initialized)return false;
    g_Supervisor.wantedState2=event.frame==0?SUPERVISOR_STATE_MAINMENU:SUPERVISOR_STATE_GAMEMANAGER;
    g_Supervisor.curState=SUPERVISOR_STATE_GAMEMANAGER;
    g_Supervisor.wantedState=SUPERVISOR_STATE_GAMEMANAGER;
    SideEffects::SetSpeculative(true);
    for(u32 f=0;f<SpectatorReplayStart::prepared.leadInFrames;++f){
        const auto& inputs=SpectatorReplayStart::prepared.leadIn[f];u16 buttons=0;
        for(unsigned seat=0;seat<event.playerCount;++seat)buttons|=inputs[seat].buttons;
        Input::SetReplayOverride(buttons);Input::SetPlayerInputOverrides(inputs.data(),event.playerCount);
        const int result=g_Chain.RunCalcChain();
        Input::ClearPlayerButtonOverrides();Input::ClearReplayOverride();
        if(result==0||result==-1){SideEffects::SetSpeculative(false);return false;}
    }
    SideEffects::SetSpeculative(false);
    if(event.frame==0){
        g_CurFrameInput=g_LastFrameInput=g_IsEigthFrameOfHeldInput=g_NumOfFramesInputsWereHeld=0;
        for(unsigned seat=0;seat<3;++seat)g_CurFrameGameInputs[seat]=g_LastFrameGameInputs[seat]=0;
    }
    g_SpectatorNativeStageReady=true;g_SimFrame=event.frame;
    ReportSpectatorReplayBoundary(event.frame);
    return true;
}

bool TryPendingSpectatorBootstrap()
{
    if (!g_HavePendingSpectatorBootstrap)
        return true;
    const auto received = g_SpectatorPlayback.History().Received();
    if (received > g_PendingSpectatorBootstrap.frame)
        return false;
    if (!g_SpectatorPlayback.History().BootstrapMatches(g_PendingSpectatorBootstrap))
        return true;
    const bool accepted = g_SpectatorPlayback.Receive(g_PendingSpectatorBootstrap);
    g_HavePendingSpectatorBootstrap = false;
    return accepted;
}

void RetireGameplaySession()
{
    if(g_Initialized&&g_SimFrame&&!g_SpectatorMode&&g_Supervisor.curState!=SUPERVISOR_STATE_GAMEMANAGER_RESTART)
        {ReplayManager::ShareSpectatorReplay();g_SpectatorRunRetired=true;}
    if(!g_SpectatorMode&&g_Initialized&&g_SimFrame&&ProductionLanMode()&&g_ProductionTransportStarted){
        for(std::uint8_t peer=0;peer<g_PlayerCount;++peer)if(peer!=g_LocalPlayer){
            auto packet=g_Core.BuildInputPacket(peer,g_SimFrame-1,g_Sequence++,g_LastReceivedSequence);
            packet.senderFrame=g_SimFrame;std::vector<std::uint8_t> wire;
            if(EncodeInputPacket(packet,&wire)){
                g_StageTransport.SendTo(peer,wire.data(),wire.size());
                g_StageTransport.SendRepairTo(peer,wire.data(),wire.size());
            }
        }
    }
    if (!g_SpectatorMode && g_LocalPlayer == 0 && g_SpectatorPublisherReady &&
        g_ProductionTransportStarted && g_StageTransport.IsOpen())
    {
        const bool ended = g_SimFrame && g_SpectatorPublicationTail.Freeze(
            g_SpectatorPublisher, g_Driver.ConfirmedFrame(), g_SimFrame - 1,
            [](std::uint32_t frame, std::array<FrameInput, MAX_PLAYERS>& inputs) {
                const auto decision = g_Core.PrepareFrame(frame);
                if (!decision.canAdvance || decision.predictedMask) return false;
                inputs = decision.inputs; return true;
            }, SDL_GetTicks(), {},
            g_Supervisor.curState != SUPERVISOR_STATE_GAMEMANAGER_RESTART);
        if (!ended) g_StageTransport.StopSpectators(false);
        g_SpectatorPublisherReady = false;
    }
    ClearTransientModes();
    Th06Rollback::Clear();
    if (g_SpectatorMode)
    {
        // A spectator admission belongs to exactly one relay run. The
        // Launcher explicitly rearms the retained Runtime for its next launch;
        // never reinterpret the old read-only socket as
        // a second gameplay generation from the local post-game MainMenu.
        g_SpectatorRunRetired = true;
        if (ProductionLanMode() && g_ProductionTransportStarted)
        {
            g_StageTransport.Close();
            g_ProductionTransportStarted = false;
        }
    }
    g_Initialized = false;
    g_Active = false;
    g_Done = false;
    g_SimFrame = 0;
    g_UiCaptureFrame = 0;
    g_NextUiCaptureNs = 0;
    g_HaveLastUiCapture = false;
    g_DriverTicks = 0;
    g_Sequence = 1;
    g_LastReceivedSequence = 0;
    g_LastHelloSendTick = 0;
    g_LastReadySendTick = 0;
    g_InputRepairBudgets = {};
    ++g_SessionGeneration;
#ifdef __EMSCRIPTEN__
    if (ProductionLanMode())
    {
        EM_ASM({
            globalThis.__eaglerNetplayLanActive = false;
            globalThis.__eaglerNetplayLanFrame = 0;
            globalThis.__eaglerNetplayLanGeneration = $0;
        }, g_SessionGeneration);
    }
#endif
}

bool TransportConnect(const char *url)
{
    return g_StageTransport.Connect(url, g_LocalPlayer, g_PlayerCount, true);
}

bool TransportIsOpen()
{
    return g_StageTransport.IsOpen();
}

bool TransportFailed()
{
    return g_StageTransport.Failed();
}

bool TransportSend(const std::uint8_t *data, std::size_t size, bool control = false)
{
#ifdef EAGLER_CALLBACK_HOST
    if (control) return g_StageTransport.SendControl(data, size);
    for (std::uint8_t peer = 0; peer < g_PlayerCount; ++peer)
        if (peer != g_LocalPlayer && !g_StageTransport.SendTo(peer, data, size)) return false;
    return true;
#else
    return control ? g_StageTransport.SendControl(data, size)
                   : g_StageTransport.Send(data, size);
#endif
}

bool TransportSendTo(std::uint8_t peer, const std::uint8_t *data, std::size_t size)
{
    return ProductionLanMode() && g_StageTransport.SendTo(peer, data, size);
}

bool TransportPoll(std::vector<std::uint8_t> *packet)
{
    return g_StageTransport.Poll(packet);
}

std::size_t TransportBufferedAmount()
{
    return g_StageTransport.BufferedAmount();
}

const std::string &TransportLastError()
{
    return g_StageTransport.LastError();
}

void RecordTimeSyncSample(const InputPacket &packet)
{
    // GGPO/GGRS maintain time-sync state per endpoint.  A 3P room must not
    // average two unrelated links into one sample stream: update the sender's
    // window, then use the largest local lead as the room wait recommendation.
    if (!ProductionLanMode() || packet.senderFrame == INVALID_FRAME ||
        packet.senderPlayer >= g_PlayerCount || packet.senderPlayer == g_LocalPlayer)
        return;

    std::uint32_t &lastRemoteFrame = g_LastRemoteSenderFrame[packet.senderPlayer];
    if (lastRemoteFrame != INVALID_FRAME && packet.senderFrame <= lastRemoteFrame)
        return;
    lastRemoteFrame = packet.senderFrame;

    const std::int32_t inferredLead = FramePacingPolicy::InferLead(
        g_SimFrame, packet.senderFrame, packet.frameAdvantage);
    if (!FramePacingPolicy::AcceptLead(inferredLead))
        return;

    FrameAdvantageWindow &state = g_PeerTimeSync[packet.senderPlayer];
    if (!state.AddSample(inferredLead))
        return;

    bool haveRecommendation = false;
    double recommendedLead = 0.0;
    for (std::uint8_t player = 0; player < g_PlayerCount; ++player)
    {
        if (player == g_LocalPlayer || !g_PeerTimeSync[player].ready)
            continue;
        if (!haveRecommendation || g_PeerTimeSync[player].averageLead > recommendedLead)
            recommendedLead = g_PeerTimeSync[player].averageLead;
        haveRecommendation = true;
    }
    if (!haveRecommendation)
        return;
    g_RecommendedLead = recommendedLead;

    g_SimulationIntervalScale =
        FramePacingPolicy::UpdateScale(g_SimulationIntervalScale, recommendedLead);
#ifdef __EMSCRIPTEN__
    EM_ASM({
        globalThis.__eaglerNetplayLanFrameAdvantage = $0;
        globalThis.__eaglerNetplayLanPacingScale = $1;
        globalThis.__eaglerNetplayLanPeerAdvantages ||= [];
        globalThis.__eaglerNetplayLanPeerAdvantages[$2] = $3;
    }, recommendedLead, g_SimulationIntervalScale,
       static_cast<int>(packet.senderPlayer), state.averageLead);
#endif
}

bool ProductionLanMode()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({
        return !Module.eaglerRoomPreview && Module.eaglerOptions?.netplayMode === 'lan' ? 1 : 0;
    }) != 0;
#elif defined(EAGLER_CALLBACK_HOST)
    return callbackRoom.launch != nullptr;
#else
    return false;
#endif
}

bool RequestedInternal()
{
    return ProductionLanMode();
}

bool StageDriver::CommitConfirmed(std::uint32_t through)
{
    PresentConfirmedMisses(through);
    return true;
}

void PublishConfirmedSpectatorFrames()
{
#ifdef __EMSCRIPTEN__
    if (ProductionLanMode())
        EM_ASM({
            const state = globalThis.__eaglerNetplaySpectatorPublish ||= {};
            state.cursor = $0 >>> 0;
            state.simFrame = $1 >>> 0;
            state.confirmed = $2 >>> 0;
        }, g_NextSpectatorPublishFrame, g_SimFrame,
            g_Core.ConfirmedThroughAllRemotes());
#endif
    if (!g_SpectatorPublisherReady || g_SpectatorMode || g_LocalPlayer != 0 || g_SimFrame == 0)
        return;
    SpectatorStagePublisher::PublishFailure failure =
        SpectatorStagePublisher::PublishFailure::None;
    const bool sent = g_SpectatorPublisher.Publish(
        g_Driver.ConfirmedFrame(), g_SimFrame - 1,
        [](std::uint32_t frame, std::array<FrameInput, MAX_PLAYERS> &inputs) {
            const auto decision = g_Core.PrepareFrame(frame);
            if (!decision.canAdvance || decision.predictedMask != 0)
                return false;
            inputs = decision.inputs;
            return true;
        },
        [](const std::vector<std::uint8_t> &wire) {
            return g_StageTransport.SendSpectator(wire.data(), wire.size());
        }, &failure);
    g_NextSpectatorPublishFrame = g_SpectatorPublisher.Published();
    if (!sent)
    {
        const char *reason = SpectatorStagePublisher::FailureName(failure);
        const bool permanent =
            failure == SpectatorStagePublisher::PublishFailure::InvalidPublisher ||
            failure == SpectatorStagePublisher::PublishFailure::MissingRecord ||
            failure == SpectatorStagePublisher::PublishFailure::StageCheckpointMissing ||
            failure == SpectatorStagePublisher::PublishFailure::CheckpointEncode ||
            failure == SpectatorStagePublisher::PublishFailure::InputUnavailable ||
            failure == SpectatorStagePublisher::PublishFailure::InputEncode ||
            failure == SpectatorStagePublisher::PublishFailure::BossNodeEncode;
        std::printf("netplay spectator TH06: publish %s frame=%u permanent=%u cursor=%u confirmed=%u simFrame=%u\n",
                    reason, g_NextSpectatorPublishFrame, permanent ? 1u : 0u,
                    g_NextSpectatorPublishFrame, g_Core.ConfirmedThroughAllRemotes(), g_SimFrame);
#ifdef __EMSCRIPTEN__
        EM_ASM({
            const state = globalThis.__eaglerNetplaySpectatorPublish ||= {};
            state.lastPublishFailure = UTF8ToString($1);
            state.lastPublishFailureFrame = $0 >>> 0;
            state.lastPublishPermanent = !!$2;
            if ($2) globalThis.__eaglerNetplaySpectatorPublishFailed = $0 >>> 0;
        }, g_NextSpectatorPublishFrame, reason, permanent ? 1 : 0);
#endif
        if (permanent)
            DisableSpectatorPublisher(g_NextSpectatorPublishFrame, reason);
    }
}

void DisableSpectatorPublisher(std::uint32_t frame, const char *reason)
{
    // Spectator publication is an optional P0 lane; retire it without failing
    // the player transport or ending the multiplayer session.
    if (!g_SpectatorPublisherEligible || g_SpectatorLaneStopped || g_SpectatorMode ||
        g_LocalPlayer != 0 || !ProductionLanMode())
        return;
    g_SpectatorPublisherReady = false;
    g_SpectatorLaneStopped = true;
    if (!reason)
        reason = "unknown";
    g_StageTransport.StopSpectators(false);
    std::printf("netplay spectator TH06: publisher stopped frame=%u reason=%s\n",
                frame, reason);
#ifdef __EMSCRIPTEN__
    EM_ASM({
        const state = globalThis.__eaglerNetplaySpectatorPublish ||= {};
        state.publisherReady = false;
        state.failureFrame = $0 >>> 0;
        state.failureReason = UTF8ToString($1);
        globalThis.__eaglerNetplaySpectatorPublishFailed = $0 >>> 0;
    }, frame, reason);
#endif
}

bool DrainSpectatorFrames()
{
    std::uint64_t session;std::uint32_t seed;
    if(g_StageTransport.TakeSpectatorSession(&session,&seed)){
        g_SpectatorPlayback.Clear();g_HavePendingSpectatorBootstrap=false;
        g_PendingSpectatorBootstrap={};g_SpectatorNativeStageReady=false;g_NextSpectatorReceiveFrame=0;
        g_GameplayStartSeed=static_cast<std::uint16_t>(seed);
    }
    std::vector<std::uint8_t> wire;
    while (TransportPoll(&wire))
    {
        if (IsSpectatorStageEvent(wire.data(), wire.size()))
        {
            SpectatorStageEvent event;
            if (!DecodeSpectatorStageEvent(wire.data(), wire.size(), &event, '6'))
                return false;
            if (event.kind == SpectatorEventKind::Bootstrap)
            {
                if (g_HavePendingSpectatorBootstrap)
                    return false;
                g_PendingSpectatorBootstrap = std::move(event);
                g_HavePendingSpectatorBootstrap = true;
            }
            else if (!g_SpectatorPlayback.Receive(event))
                return false;
        }
        else
        {
            SpectatorFramePacket packet;
            if (!DecodeSpectatorFramePacket(wire.data(), wire.size(), &packet) ||
                !g_SpectatorPlayback.Receive(packet))
                return false;
            ++g_NextSpectatorReceiveFrame;
        }
        if (!TryPendingSpectatorBootstrap())
            return false;
    }
    return true;
}

void PublishPeerDiagnostics(std::uint8_t predictedMask)
{
#ifdef __EMSCRIPTEN__
    if (!ProductionLanMode())
        return;
    for (std::uint8_t player = 0; player < g_PlayerCount; ++player)
    {
        if (player == g_LocalPlayer)
            continue;
        const std::uint32_t confirmed = g_Core.ConfirmedThrough(player);
        const std::uint32_t gap = confirmed == INVALID_FRAME
                                      ? g_SimFrame + 1
                                      : confirmed < g_SimFrame ? g_SimFrame - confirmed : 0;
        g_PredictionDepth[player] =
            (predictedMask & static_cast<std::uint8_t>(1u << player)) != 0 ? gap : 0;
        EM_ASM({
            globalThis.__eaglerNetplayLanPeers ||= [];
            const entry = globalThis.__eaglerNetplayLanPeers[$0] ||= {};
            entry.player = $0;
            entry.confirmed = $1 >>> 0;
            entry.gap = $2 >>> 0;
            entry.predicted = $3 >>> 0;
            entry.rollbacks = $4 >>> 0;
        }, static_cast<int>(player), confirmed, gap,
           g_PredictionDepth[player], g_RollbackByPlayer[player]);
    }
#else
    (void)predictedMask;
#endif
}

std::uint8_t ReadPlayerCount()
{
#ifdef __EMSCRIPTEN__
    const int value = EM_ASM_INT({
        const count = Number(Module.eaglerOptions?.netplayPlayerCount ?? 2);
        return count === 3 ? 3 : 2;
    });
    return static_cast<std::uint8_t>(value);
#elif defined(EAGLER_CALLBACK_HOST)
    return callbackRoom.launch->count;
#else
    return 2;
#endif
}

FrameInput CaptureLocalInput(std::uint32_t)
{
    // Sample the local browser/controller exactly once when this logical
    // frame is first scheduled. The simulation pass below replays a
    // deterministic aggregate raw word, so Supervisor never consumes the
    // device a second time for prediction or rollback resimulation.
    Input::ClearReplayOverride();
    Input::BeginCapture();
    (void)Controller::GetInput();
    float x = 0.0f;
    float y = 0.0f;
    bool beginGesture = false;
    if (Touch::GetFreeJoystickVector(&x, &y))
        Input::CaptureJoystick(x, y);
    else if (Touch::TakePlayerDelta(&x, &y, &beginGesture))
        Input::CaptureDirectTouchDelta(x, y, Touch::IsUnlimited(), beginGesture);
    FrameInput input = Input::EndCapture();
    if (input.analogMode == AnalogMode::DirectTouchBegin)
        ++g_DirectTouchBeginCaptures;
    else if (input.analogMode == AnalogMode::DirectTouchDelta)
        ++g_DirectTouchDeltaCaptures;
#ifdef __EMSCRIPTEN__
        EM_ASM({
            globalThis.__eaglerNetplayDirectTouchBeginCaptures = $0;
            globalThis.__eaglerNetplayDirectTouchDeltaCaptures = $1;
        }, g_DirectTouchBeginCaptures, g_DirectTouchDeltaCaptures);
#endif
    input.touchUsed = Touch::WasUsedThisRun();
    input.touchBomb = Touch::UsedTouchToBomb();
    return input;
}

std::uint16_t CombinedButtons(const FrameDecision &decision)
{
    std::uint16_t bits = 0;
    for (std::uint8_t player = 0; player < g_PlayerCount; ++player)
        bits = static_cast<std::uint16_t>(bits | decision.inputs[player].buttons);
    return bits;
}

bool EligibleForInitialNetplayStart()
{
    const int stage = g_GameManager.currentStage;
    const bool validInitialStage = stage >= 1 && stage <= 7;
    return g_GameManager.isInMenu && !g_GameManager.isInReplay &&
           !g_GameManager.isInGameMenu &&
           !g_GameManager.isInRetryMenu && !g_GameManager.isTimeStopped &&
           validInitialStage && g_ReplayManager != nullptr &&
           g_Supervisor.curState == SUPERVISOR_STATE_GAMEMANAGER &&
           g_Supervisor.wantedState == g_Supervisor.curState;
}

bool InitialNetplayBootstrapInProgress()
{
    // The dangerous input window starts one tick before curState actually
    // becomes GameManager: Supervisor has already requested the gameplay
    // scene, then that same vanilla calc pass constructs Player and can let
    // P1 consume machine-local input. Gate from wantedState instead of waiting
    // for curState/currentStage to catch up. On the way out to Result/Ending,
    // wantedState is no longer GameManager, so post-game UI keeps vanilla
    // input as intended.
    const bool enteringGameplay =
        g_Supervisor.wantedState == SUPERVISOR_STATE_GAMEMANAGER ||
        g_Supervisor.wantedState == SUPERVISOR_STATE_GAMEMANAGER_REINIT;
    return !g_GameManager.isInReplay && enteringGameplay;
}

bool SessionStillOwnsStageState()
{
    // Once the session gate has taken ownership, pause/retry/message time-stop
    // are part of the synchronized stage state as well.  Dropping back to a
    // local g_Chain.RunCalcChain() here would re-sample each machine's hardware
    // and make the first pause the first desync.
    const bool gameplayScene =
        (g_Supervisor.curState == SUPERVISOR_STATE_GAMEMANAGER ||
         g_Supervisor.curState == SUPERVISOR_STATE_GAMEMANAGER_REINIT) &&
        (g_Supervisor.wantedState == SUPERVISOR_STATE_GAMEMANAGER ||
         g_Supervisor.wantedState == SUPERVISOR_STATE_GAMEMANAGER_REINIT);
    return !g_GameManager.isInReplay && g_GameManager.currentStage >= 1 &&
           g_GameManager.currentStage <= 7 && g_ReplayManager != nullptr &&
           gameplayScene;
}

bool SharedUiNeedsConfirmedInputs()
{
    return (g_GameManager.isInGameMenu && g_AsciiManager.gameMenu.NeedsConfirmedGameMenuInput()) ||
           g_GameManager.isInRetryMenu ||
           (g_Gui.impl && g_Gui.impl->finishedStage) ||
           g_Supervisor.curState != SUPERVISOR_STATE_GAMEMANAGER ||
           g_Supervisor.wantedState != SUPERVISOR_STATE_GAMEMANAGER;
}

void NormalizeMultiplayerEndingSkipHistory()
{
    // TH06 retires rollback ownership when gameplay leaves GameManager.
    // Ending is a local post-game scene, so unlike TH07 there is no shared
    // score.dat/skip-history branch to normalize inside the rollback session.
}

bool RemoteInputsTimedOut()
{
    // Native sbrik can contract a 3P UDP session around an absent guest by
    // announcing host-authored lifecycle controls and relaying synthesized
    // inputs. The browser relay has no equivalent authority protocol. Do not
    // guess that simulation behavior locally: end the room visibly if any
    // required WebSocket lane stops advancing instead of leaving every canvas
    // in an unbounded silent stall.
    const std::uint64_t timeoutMs = 15000u;
    const std::uint64_t now = SDL_GetTicks();
    for (std::uint8_t player = 0; player < g_PlayerCount; ++player)
    {
        if (player == g_LocalPlayer)
            continue;
        const std::uint32_t confirmed = g_Core.ConfirmedThrough(player);
        if (!g_Session.CanStart())
        {
            g_RemoteInputWatchdogs[player].Disarm();
            continue;
        }
        if (g_RemoteInputWatchdogs[player].Observe(confirmed, now, timeoutMs))
        {
            std::printf(
                "netplay lan stage: ERROR remote input timeout player=%u confirmed=%u sim=%u\n",
                static_cast<unsigned>(player), confirmed, g_SimFrame);
            return true;
        }
    }
    return false;
}

std::uint8_t ReadPlayer()
{
#ifdef __EMSCRIPTEN__
    const int value = EM_ASM_INT({ return Module.eaglerOptions?.netplayPlayer ?? -1; });
    return value >= 0 && value < g_PlayerCount ? static_cast<std::uint8_t>(value) : 0xff;
#elif defined(EAGLER_CALLBACK_HOST)
    return callbackRoom.launch->seat;
#else
    return 0xff;
#endif
}

bool ReadUrl(char *out, std::size_t capacity)
{
#ifdef __EMSCRIPTEN__
    if (!out || capacity == 0)
        return false;
    EM_ASM({ stringToUTF8(Module.eaglerOptions?.netplayUrl || "", $0, $1); }, out, capacity);
    return out[0] != '\0';
#elif defined(EAGLER_CALLBACK_HOST)
    return SDL_strlcpy(out, callbackRoom.launch->relay.c_str(), capacity) < capacity;
#else
    (void)out;
    (void)capacity;
    return false;
#endif
}

bool ReadSpectatorId(char *out, std::size_t capacity)
{
#ifdef __EMSCRIPTEN__
    if (!out || capacity == 0)
        return false;
    EM_ASM({ stringToUTF8(Module.eaglerOptions?.netplaySpectatorId || "", $0, $1); }, out, capacity);
    return out[0] != '\0';
#elif defined(EAGLER_CALLBACK_HOST)
    return SDL_strlcpy(out, callbackRoom.launch->client.c_str(), capacity) < capacity;
#else
    (void)out; (void)capacity;
    return false;
#endif
}

bool SpectatorModeRequested()
{
#ifdef __EMSCRIPTEN__
    return ProductionLanMode() &&
           EM_ASM_INT({ return Module.eaglerOptions?.netplaySpectator ? 1 : 0; }) != 0;
#elif defined(EAGLER_CALLBACK_HOST)
    return callbackRoom.launch->spectator;
#else
    return false;
#endif
}

bool StartProductionTransportEarly()
{
    if (!ProductionLanMode() || g_ProductionTransportStarted)
        return true;

    // ICE/DataChannel setup is asynchronous and can take several seconds on a
    // real public route. Start it while the vanilla title/loading chain is
    // still presenting frames; waiting until the first Stage 1 deterministic
    // tick can freeze the frame-zero gate before HELLO has a transport.
    g_PlayerCount = ReadPlayerCount();
    g_SpectatorMode = SpectatorModeRequested();
    g_LocalPlayer = g_SpectatorMode ? 0 : ReadPlayer();
    char url[512] = {};
    char spectatorId[65] = {};
    if (g_LocalPlayer >= g_PlayerCount || !ReadUrl(url, sizeof(url)))
        return false;
    const bool connected = g_SpectatorMode
        ? ReadSpectatorId(spectatorId, sizeof(spectatorId)) &&
          g_StageTransport.ConnectSpectator(url, spectatorId, g_PlayerCount, true)
        : TransportConnect(url);
    if (!connected)
        return false;
    g_ProductionTransportStarted = true;
    std::printf("netplay lan stage: PRECONNECT player=%u players=%u url=%s\n",
                static_cast<unsigned>(g_LocalPlayer),
                static_cast<unsigned>(g_PlayerCount), url);
    return true;
}

void ReportSpectatorReplayBoundary(std::uint32_t frame,std::uint8_t predictedMask){
#ifdef __EMSCRIPTEN__
    char hash[17];std::snprintf(hash,sizeof(hash),"%016llx",static_cast<unsigned long long>(Th06CanonicalHash::Capture().composite));
    EM_ASM({
        globalThis.__eaglerNetplayLanCheckpointFrame=$0>>>0;
        globalThis.__eaglerNetplayLanCheckpointHash=UTF8ToString($1);
        globalThis.__eaglerNetplayLanCheckpointStage=$2;
        globalThis.__eaglerNetplayLanCheckpointConfirmed=$3;
        globalThis.__eaglerNetplayLanCheckpointPredictedMask=$4;
        globalThis.__eaglerNetplayLanCheckpointCaptureFrame=$0>>>0;
        globalThis.__eaglerNetplayLanCheckpointCaptureHash=UTF8ToString($1);
        globalThis.__eaglerNetplayLanCheckpointCaptureConfirmed=$3;
        globalThis.__eaglerNetplayLanCheckpointCapturePredictedMask=$4;
    },frame,hash,g_GameManager.currentStage,g_Core.ConfirmedThroughAllRemotes(),predictedMask);
#else
    (void)frame;(void)predictedMask;
#endif
}

void HashToHex(std::uint64_t value, char out[17])
{
    std::snprintf(out, 17, "%016llx", static_cast<unsigned long long>(value));
}

void ClearTransientModes()
{
    Input::ClearReplayOverride();
    Input::ClearPlayerButtonOverrides();
    Input::ResetDirectTouchStates();
    if (Input::CaptureActive())
        (void)Input::EndCapture();
    SideEffects::SetSpeculative(false);
}

void Fail(const char *reason)
{
    if (g_Done)
        return;
    ClearTransientModes();
    g_Done = true;
#ifdef __EMSCRIPTEN__
    if (ProductionLanMode())
    {
        EM_ASM({
            globalThis.__eaglerNetplayFailed = true;
            globalThis.__eaglerNetplayError = UTF8ToString($0);
        }, reason);
    }
#endif
    std::printf(
        "netplay lan stage: FAIL player=%u reason=%s sim=%u sent=%u recv=%u rollback=%u resim=%u predicted=%u confirmed=%u buffered=%llu error=%s\n",
        static_cast<unsigned>(g_LocalPlayer), reason, g_SimFrame, g_SentPackets,
        g_ReceivedPackets, g_RollbackCount, g_ResimulatedFrames, g_PredictedFrames,
        static_cast<unsigned>(g_Core.ConfirmedThroughAllRemotes()),
        static_cast<unsigned long long>(TransportBufferedAmount()),
        TransportLastError().c_str());
}

bool Initialize()
{
    g_PlayerCount = ReadPlayerCount();
    g_SpectatorMode = SpectatorModeRequested();
    g_LocalPlayer = g_SpectatorMode ? 0 : ReadPlayer();
#ifdef __EMSCRIPTEN__
    g_ReliableInputRepair = !g_SpectatorMode &&
        EM_ASM_INT({ return Module.eaglerOptions?.netplayReliableInputRepair ? 1 : 0; }) != 0;
    g_InputRepairBudgets = {};
#else
    g_ReliableInputRepair = false;
    g_InputRepairBudgets = {};
#endif

    char url[512] = {};
    if (g_LocalPlayer >= g_PlayerCount || !ReadUrl(url, sizeof(url)))
        return false;

    CoreConfig coreConfig;
    coreConfig.sessionId = CurrentSessionId();
    coreConfig.playerCount = g_PlayerCount;
    coreConfig.localPlayer = g_LocalPlayer;
    coreConfig.inputDelay = 0;
    coreConfig.maxRollbackFrames = 12;
    coreConfig.predictableButtons =
        TH_BUTTON_DIRECTION | TH_BUTTON_FOCUS | TH_BUTTON_SHOOT | TH_BUTTON_SKIP;
    coreConfig.directionButtons = TH_BUTTON_DIRECTION;
    coreConfig.prediction = InputPrediction::ConfirmedHold;
    g_Driver.Reset();
    if (!g_SpectatorMode && !g_Core.Reset(coreConfig))
        return false;

    // The vanilla title/stage bootstrap may have run a different number of
    // outer browser ticks on each peer before the netplay gate takes
    // ownership. None of that pre-session input-repeat phase belongs to the
    // synchronized gameplay timeline. Establish one common frame-zero
    // baseline before the first real FrameInput is scheduled.
    g_CurFrameInput = 0;
    g_LastFrameInput = 0;
    g_IsEigthFrameOfHeldInput = 0;
    g_NumOfFramesInputsWereHeld = 0;
    g_Supervisor.calcCount = 0;
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    for (u8 playerId = 0; playerId < TH06_MULTI_MAX_PLAYERS; ++playerId)
    {
        g_CurFrameGameInputs[playerId] = 0;
        g_LastFrameGameInputs[playerId] = 0;
    }
#endif

    Th06Rollback::Config stateConfig;
    stateConfig.maxFrames = 16;
    stateConfig.maxBytesPerFrame = 8 * 1024 * 1024;
    stateConfig.maxBlocksPerFrame = 4096;
#ifdef __EMSCRIPTEN__
    stateConfig.coalesceBulletRuns = EM_ASM_INT({
        const value = Module.eaglerOptions?.netplayCoalesceBulletRuns;
        return value == null ? 1 : (value ? 1 : 0);
    }) != 0;
    stateConfig.fastBulkCopy = EM_ASM_INT({
        return Module.eaglerOptions?.netplayFastBulkCopy ? 1 : 0;
    }) != 0;
    stateConfig.coalesceRestore = EM_ASM_INT({
        return Module.eaglerOptions?.netplayCoalesceRestore ? 1 : 0;
    }) != 0;
    stateConfig.liveBulletSnapshots = EM_ASM_INT({
        return Module.eaglerOptions?.netplayLiveBulletSnapshots ? 1 : 0;
    }) != 0;
    g_DemandSnapshots = EM_ASM_INT({
        const policy = Module.eaglerOptions?.netplaySnapshotPolicy;
        return policy == null || policy === 'demand' || policy === 'frontier' ? 1 : 0;
    }) != 0;
    g_FrontierSnapshots = EM_ASM_INT({
        const policy = Module.eaglerOptions?.netplaySnapshotPolicy;
        return policy == null || policy === 'frontier' ? 1 : 0;
    }) != 0;
    EM_ASM({
        globalThis.__eaglerNetplaySnapshotPolicy = $0 ? 'frontier' : ($1 ? 'demand' : 'always');
    }, g_FrontierSnapshots ? 1 : 0, g_DemandSnapshots ? 1 : 0);
#else
    g_DemandSnapshots = false;
    g_FrontierSnapshots = false;
#endif
    if (!Th06Rollback::Reset(stateConfig))
        return false;
    g_SnapshotTicks = 0;
    g_ConfirmedOnlyTicks = 0;


    SessionConfig sessionConfig;
    sessionConfig.sessionId = CurrentSessionId();
    sessionConfig.seed = static_cast<std::uint32_t>(g_Rng.seed);
    sessionConfig.gameplayAbi = GameplayAbi();
    sessionConfig.gameId = GAME_ID_TH06;
    sessionConfig.playerCount = g_PlayerCount;
    sessionConfig.localPlayer = g_LocalPlayer;
    if (g_SpectatorMode)
    {
        char spectatorId[65] = {};
        if (!g_ProductionTransportStarted &&
            (!ReadSpectatorId(spectatorId, sizeof(spectatorId)) ||
             !g_StageTransport.ConnectSpectator(url, spectatorId, g_PlayerCount, true)))
            return false;
    }
    else if (!g_Session.Reset(sessionConfig) ||
             (!g_ProductionTransportStarted && !TransportConnect(url)))
        return false;
    g_ProductionTransportStarted = true;

    g_LastRemoteSenderFrame.fill(INVALID_FRAME);
    g_RemoteInputWatchdogs = {};
    for (FrameAdvantageWindow &state : g_PeerTimeSync)
        state = FrameAdvantageWindow{};
    g_PredictionDepth.fill(0);
    g_RollbackByPlayer.fill(0);
    g_DirectTouchBeginCaptures = 0;
    g_DirectTouchDeltaCaptures = 0;
    g_RecommendedLead = 0.0;
    g_SimulationIntervalScale = 1.0;
    g_MaxSnapshotBytes = 0;
    g_MaxSnapshotBlocks = 0;
    g_NextSpectatorPublishFrame = 0;
    g_NextSpectatorReceiveFrame = 0;
    g_SpectatorPlayback.Clear();
    g_SpectatorView.Clear();
    g_HavePendingSpectatorBootstrap = false;
    g_PendingSpectatorBootstrap = {};
    g_SpectatorNativeStageReady = false;
    g_SpectatorPublisherEligible = !g_SpectatorMode && g_LocalPlayer == 0 &&
                                   ProductionLanMode();
    g_SpectatorLaneStopped = false;
    g_SpectatorPublisherReady = g_SpectatorPublisherEligible &&
                                g_SpectatorPublisher.Reset('6', g_PlayerCount,
                                                           CurrentSessionId(), GameplayAbi());
    if(g_SpectatorPublisherReady){
        g_SpectatorPublicationTail.Clear();
        g_StageTransport.BeginSpectatorSession(CurrentSessionId(),sessionConfig.seed);
    }
    g_SpectatorBossSlotsThisFrame = 0;
    g_Active = true;
#ifdef __EMSCRIPTEN__
    if (ProductionLanMode())
    {
        EM_ASM({
            globalThis.__eaglerNetplayRuntimeBuild = "th06mp-20260831-abi6-pause-restart";
            globalThis.__eaglerNetplayFailed = false;
            globalThis.__eaglerNetplayError = "";
            globalThis.__eaglerNetplayLanActive = true;
            globalThis.__eaglerNetplayLanFrame = 0;
            globalThis.__eaglerNetplayDirectTouchBeginCaptures = 0;
            globalThis.__eaglerNetplayDirectTouchDeltaCaptures = 0;
            globalThis.__eaglerNetplayLanGeneration = $0;
            globalThis.__eaglerNetplayLanHighestStage = 0;
            globalThis.__eaglerNetplayLanStageTransitionObserved = false;
            globalThis.__eaglerNetplayLanCheckpointFrame = -1;
            globalThis.__eaglerNetplayLanCheckpointHash = "";
            globalThis.__eaglerNetplayLanCheckpointStage = -1;
            globalThis.__eaglerNetplayLanCheckpointConfirmed = -1;
            globalThis.__eaglerNetplayLanCheckpointPredictedMask = -1;
            globalThis.__eaglerNetplayLanCheckpointCaptureFrame = -1;
            globalThis.__eaglerNetplayLanCheckpointCaptureHash = "";
            globalThis.__eaglerNetplayLanCheckpointCaptureConfirmed = -1;
            globalThis.__eaglerNetplayLanCheckpointCapturePredictedMask = -1;
            globalThis.__eaglerNetplayEndingEntered = false;
            globalThis.__eaglerNetplayEndingCompleted = false;
            globalThis.__eaglerNetplayResultEntered = false;
            globalThis.__eaglerNetplayResultCompleted = false;
            globalThis.__eaglerNetplayResultState = -1;
            globalThis.__eaglerNetplayReplaySaved = false;
            globalThis.__eaglerNetplayReplaySavedPath = "";
            globalThis.__eaglerNetplaySingleEliminationObserved = false;
            globalThis.__eaglerNetplayTeamWipeObserved = false;
            globalThis.__eaglerNetplayTeamWipeGraceObserved = false;
            globalThis.__eaglerNetplayTeamWipeRetryObserved = false;
            globalThis.__eaglerNetplayTeamWipeStartFrame = -1;
            globalThis.__eaglerNetplayTeamWipeRetryFrame = -1;
            globalThis.__eaglerNetplaySecondTeamWipeGraceObserved = false;
            globalThis.__eaglerNetplaySecondTeamWipeRetryFrame = -1;
            globalThis.__eaglerNetplaySecondRetryContinueObserved = false;
            globalThis.__eaglerNetplaySecondRetryContinueFrame = -1;
            globalThis.__eaglerNetplayRetryResetCount = 0;
            globalThis.__eaglerNetplayRetryResetVerifiedCount = 0;
            globalThis.__eaglerNetplayLanHash = "";
            globalThis.__eaglerNetplayLanHashes = Object.create(null);
            globalThis.__eaglerNetplayLanCanonical = Object.create(null);
            globalThis.__eaglerNetplayLanCanonicalDetail = Object.create(null);
            globalThis.__eaglerNetplayLanLocalDebugHashes = Object.create(null);
            globalThis.__eaglerNetplayLanPeerAdvantages = [];
            globalThis.__eaglerNetplayLanPeers = [];
            const spectatorPublish = globalThis.__eaglerNetplaySpectatorPublish = {};
            spectatorPublish.cursor = 0;
            spectatorPublish.simFrame = 0;
            spectatorPublish.confirmed = -1;
            spectatorPublish.publisherReady = !!$1;
            spectatorPublish.failureFrame = -1;
            spectatorPublish.failureReason = "";
            spectatorPublish.lastPublishFailure = "";
            spectatorPublish.lastPublishFailureFrame = -1;
            spectatorPublish.lastPublishPermanent = false;
            globalThis.__eaglerNetplaySpectatorPublishFailed = -1;
        }, g_SessionGeneration, g_SpectatorPublisherReady ? 1 : 0);
    }
#endif
    if (g_SpectatorPublisherEligible && !g_SpectatorPublisherReady)
        DisableSpectatorPublisher(0, "publisher-reset-failed");
    std::printf("netplay lan stage: CONNECT player=%u players=%u url=%s seed=%u rngGeneration=%u sessionGeneration=%u\n",
                static_cast<unsigned>(g_LocalPlayer), static_cast<unsigned>(g_PlayerCount), url,
                static_cast<unsigned>(g_Rng.seed),
                static_cast<unsigned>(g_Rng.generationCount),
                static_cast<unsigned>(g_SessionGeneration));
    return true;
}

bool DrainPackets()
{
    std::vector<std::uint8_t> wire;
    while (TransportPoll(&wire))
    {
        ++g_ReceivedPackets;
        PacketType type;
        if (!PeekPacketType(wire.data(), wire.size(), &type))
            return false;
        if (type == PacketType::Session)
        {
            SessionPacket packet;
            if (!DecodeSessionPacket(wire.data(), wire.size(), &packet))
                return false;
            if (packet.sessionId != CurrentSessionId())
                continue;
            ++g_SessionPacketsReceived;
            const SessionPacketResult result = g_Session.Apply(packet);
            if (result == SessionPacketResult::InvalidPeer ||
                result == SessionPacketResult::ContractMismatch)
                return false;
            // Browser production uses a separate reliable/ordered RTC control
            // channel. The periodic session packets remain useful for the
            // fallback transport and reconnect-safe startup logic.
            continue;
        }

        InputPacket packet;
        if (!DecodeInputPacket(wire.data(), wire.size(), &packet))
            return false;
        if (packet.sessionId != CurrentSessionId())
            continue;
        if (packet.senderPlayer == g_LocalPlayer)
            return false;
        RecordTimeSyncSample(packet);
        g_LastReceivedSequence = std::max(g_LastReceivedSequence, packet.sequence);
        RemoteInputResult result = RemoteInputResult::Duplicate;
        if (!g_Core.ApplyInputPacket(packet, &result))
            return false;
        if (result == RemoteInputResult::RollbackRequired)
            ++g_RollbackByPlayer[packet.senderPlayer];
    }
    return true;
}

bool SendSessionControl(bool forceReady = false)
{
    if (!TransportIsOpen() || (g_Session.CanStart() && !forceReady))
        return true;

    // The RTC control DataChannel is reliable and ordered. Re-sending the
    // same HELLO/READY on every driver tick only creates a large backlog when
    // one browser is temporarily busy rebuilding GameManager during Restart.
    // Keep a conservative 250 ms retry cadence for loss/reconnect tolerance;
    // phase changes still send immediately because HELLO and READY track
    // separate clocks.
    constexpr std::uint32_t SESSION_RETRY_TICKS = 15;
    const auto due = [](std::uint32_t lastTick) {
        return lastTick == 0 || g_DriverTicks - lastTick >= SESSION_RETRY_TICKS;
    };

    const auto sendPhase = [&](SessionPhase phase, std::uint32_t *lastTick) {
        if (!due(*lastTick))
            return true;
        const SessionPacket packet = g_Session.BuildPacket(phase);
        std::vector<std::uint8_t> wire;
        if (!EncodeSessionPacket(packet, &wire) ||
            !TransportSend(wire.data(), wire.size(), true))
            return false;
        *lastTick = g_DriverTicks;
        ++g_SessionPacketsSent;
        return true;
    };

    if (forceReady)
        return sendPhase(SessionPhase::Ready, &g_LastReadySendTick);
    if (!g_Session.CanSendReady())
        return sendPhase(SessionPhase::Hello, &g_LastHelloSendTick);

    // A slower peer can receive our HELLO before its own Stage 1 gate starts.
    // Its first packet would then be READY, which the earlier peer must reject
    // until it has seen that slower peer's HELLO. Keep HELLO retransmission in
    // the READY phase so asymmetric loading can always complete the ordered
    // session contract, then send READY on the reliable control channel.
    if (!sendPhase(SessionPhase::Hello, &g_LastHelloSendTick))
        return false;
    g_Session.MarkLocalReady();
    return sendPhase(SessionPhase::Ready, &g_LastReadySendTick);
}

bool SendScheduledLocalFrame(std::uint32_t frame);

bool PumpConfirmedUiInput()
{
    constexpr std::uint64_t interval = 1000000000ull / 60ull;
    constexpr std::uint32_t maxLead = 8;
    const bool sharedUi = SharedUiNeedsConfirmedInputs();
    if (!sharedUi)
    {
        g_NextUiCaptureNs = 0;
        g_HaveLastUiCapture = false;
        return g_UiCaptureFrame <= g_SimFrame || (g_DriverTicks % 3u) != 0u ||
            SendScheduledLocalFrame(g_Core.LocalFrameForCapture(g_UiCaptureFrame - 1u));
    }
    const std::uint64_t now = SDL_GetTicksNS();
    if (g_NextUiCaptureNs == 0)
    {
        g_UiCaptureFrame = std::max(g_UiCaptureFrame, g_SimFrame);
        g_NextUiCaptureNs = now;
    }
    const std::uint32_t last = g_SimFrame < INVALID_FRAME - maxLead
        ? g_SimFrame + maxLead : g_SimFrame;
    const unsigned due = now >= g_NextUiCaptureNs ? BoundedCaptureBatch(
        (now - g_NextUiCaptureNs) / interval + 1u, g_UiCaptureFrame, last,
        INVALID_FRAME, 8) : 0;
    for (unsigned i = 0; i < due; ++i)
    {
        if (!g_Core.HasLocalCapture(g_UiCaptureFrame))
        {
            FrameInput input;
            if (i + 1u == due || !g_HaveLastUiCapture)
            {
                input = CaptureLocalInput(g_UiCaptureFrame);
                g_LastUiCapture = input;
                g_HaveLastUiCapture = true;
            }
            else
            {
                // Missed physical slots may continue held buttons, but never
                // repeat a menu/Bomb edge or a consumed touch displacement.
                input = g_LastUiCapture;
                input.buttons &= TH_BUTTON_DIRECTION | TH_BUTTON_FOCUS |
                    TH_BUTTON_SHOOT | TH_BUTTON_SKIP;
                input.touchBomb = false;
                if (input.analogMode == AnalogMode::DirectTouchBegin ||
                    input.analogMode == AnalogMode::DirectTouchDelta)
                {
                    input.analogMode = AnalogMode::DirectTouchDelta;
                    input.x = input.y = 0;
                }
            }
            if (!g_Core.ScheduleLocalInput(g_UiCaptureFrame, input) ||
                !SendScheduledLocalFrame(g_Core.LocalFrameForCapture(g_UiCaptureFrame)))
                return false;
        }
        ++g_UiCaptureFrame;
        g_NextUiCaptureNs += interval;
    }
    return g_UiCaptureFrame == 0 || (g_DriverTicks % 3u) != 0u ||
        SendScheduledLocalFrame(g_Core.LocalFrameForCapture(g_UiCaptureFrame - 1u));
}

bool SendLocalFrame(std::uint32_t captureFrame)
{
    const FrameInput input = CaptureLocalInput(captureFrame);
    if (!g_Core.ScheduleLocalInput(captureFrame, input))
        return false;
    return SendScheduledLocalFrame(g_Core.LocalFrameForCapture(captureFrame));
}

bool SendScheduledLocalFrame(std::uint32_t frame)
{
    // Rebuild only the redundant wire packet. The logical FrameInput was
    // captured and stored exactly once by SendLocalFrame, so a startup/stall
    // retry never samples keyboard, controller or touch displacement again.
    for (std::uint8_t peer = 0; peer < g_PlayerCount; ++peer)
    {
        if (peer == g_LocalPlayer)
            continue;
        InputPacket packet = g_Core.BuildInputPacket(
            peer, frame, g_Sequence++, g_LastReceivedSequence);
        packet.senderFrame = g_SimFrame;
        if (g_LastRemoteSenderFrame[peer] != INVALID_FRAME)
        {
            packet.frameAdvantage = static_cast<std::int16_t>(
                FramePacingPolicy::SignedFrameDelta(
                    g_SimFrame, g_LastRemoteSenderFrame[peer]));
        }
        std::vector<std::uint8_t> wire;
        if (!EncodeInputPacket(packet, &wire) ||
            !TransportSendTo(peer, wire.data(), wire.size()))
            return false;
        if (g_ReliableInputRepair && g_InputRepairBudgets[peer].ShouldRepair(
                packet.firstInputFrame, packet.inputCount != 0, SDL_GetTicks()))
            (void)g_StageTransport.SendRepairTo(peer, wire.data(), wire.size());
        ++g_SentPackets;
    }
    return true;
}

void PresentConfirmedMisses(std::uint32_t confirmedFrame, bool audible)
{
    if (SideEffects::ConsumeConfirmedMisses(g_SessionGeneration, confirmedFrame) && audible)
        g_SoundPlayer.PlaySoundByIdx(SOUND_PICHUN);
}

int SimulateFrame(std::uint32_t frame, const FrameDecision &decision, bool resimulation)
{
    g_SpectatorBossSlotsThisFrame = 0;
    std::vector<std::uint8_t> spectatorInitializer;
    std::uint32_t spectatorSchema = 0;
    ReplayFrameBinding replayBinding{};
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    if (MultiplayerGameplay::IsMultiplayer() && !g_GameManager.isInReplay && g_ReplayManager)
    {
        ReplayFrameBinding &slot = g_ReplayFrameBindings[frame % g_ReplayFrameBindings.size()];
        if (!resimulation)
        {
            slot.simFrame = frame;
            slot.stage = std::clamp(g_GameManager.currentStage - 1, 0, 6);
            slot.replayFrame = g_ReplayManager->frameId;
        }
        if (slot.simFrame == frame)
            replayBinding = slot;
    }
#endif
    const bool snapshotAllowed = !g_SpectatorMode;
    const bool captureRollback = snapshotAllowed &&
        (!g_DemandSnapshots || NeedsRollbackSnapshot(
            frame, g_Core.ConfirmedThroughAllRemotes(), decision.predictedMask,
            resimulation, g_FrontierSnapshots));
    if (snapshotAllowed && !captureRollback)
    {
        Th06Rollback::DiscardBefore(frame);
        ++g_ConfirmedOnlyTicks;
    }
    if (captureRollback && !Th06Rollback::BeginFrame(frame))
        return -1;
    if (captureRollback)
        ++g_SnapshotTicks;
    SideEffects::SimulationFrameScope sideEffectFrame(g_SessionGeneration, frame, resimulation);
    NormalizeMultiplayerEndingSkipHistory();
    // Legacy/global raw-input owners still need one deterministic word. Use
    // the synchronized union on every peer while Player consumes its own
    // slot below. This also prevents Supervisor from re-sampling hardware
    // during rollback resimulation.
    Input::SetReplayOverride(CombinedButtons(decision));
    Input::SetPlayerInputOverrides(decision.inputs.data(), g_PlayerCount);
    const std::uint8_t stageBeforeCalc =
        static_cast<std::uint8_t>(g_GameManager.currentStage);
    static std::uint8_t lastReplayStage=0;
    if(!g_SpectatorMode&&(frame==0||stageBeforeCalc!=lastReplayStage)){
        ReportSpectatorReplayBoundary(frame,decision.predictedMask);lastReplayStage=stageBeforeCalc;
    }
    const auto checkpointRequirement = g_SpectatorPublisherReady
        ? g_SpectatorPublisher.NeedsCheckpoint(frame, stageBeforeCalc)
        : SpectatorStagePublisher::CheckpointRequirement::NotRequired;
    const bool publisherCheckpointDue = checkpointRequirement ==
        SpectatorStagePublisher::CheckpointRequirement::Required;
    if (g_SpectatorPublisherReady && checkpointRequirement ==
            SpectatorStagePublisher::CheckpointRequirement::MissingPredecessor)
    {
        std::printf("netplay spectator TH06: publisher checkpoint predecessor unavailable frame=%u stage=%u\n",
                    frame, static_cast<unsigned>(stageBeforeCalc));
        DisableSpectatorPublisher(frame, "checkpoint-predecessor-missing");
    }
    if (g_SpectatorPublisherReady && publisherCheckpointDue)
    {
        if (EncodeSpectatorReplayStart(&spectatorInitializer))
        {
            spectatorSchema = SPECTATOR_REPLAY_SCHEMA;
        }
        else
        {
            // Spectator history is an optional publication lane. If a title
            // checkpoint cannot be represented, keep the player session alive
            // and stop advertising a stream with an unrecoverable gap.
            DisableSpectatorPublisher(frame, "checkpoint-capture-failed");
        }
    }
    const int result = g_Chain.RunCalcChain();
#ifdef __EMSCRIPTEN__
    if (ProductionLanMode() && !resimulation &&
        (frame == 0u || ((frame + 1u) % 15u) == 0u))
    {
        EM_ASM({
            globalThis.__eaglerNetplayTeamWipeTimer = $0;
            const playerStates = globalThis.__eaglerNetplayPlayerStates ||= new Array(3);
            playerStates[0] = $1;
            playerStates[1] = $2;
            playerStates[2] = $3;
            const pauseState = globalThis.__eaglerNetplayPauseState ||= new Array(3);
            pauseState[0] = $4;
            pauseState[1] = $5;
            pauseState[2] = $6;
        }, g_teamWipeRetryFrames,
           static_cast<int>(g_Players[0].playerState),
           static_cast<int>(g_Players[1].playerState),
           static_cast<int>(g_Players[2].playerState),
           g_GameManager.isInGameMenu ? 1 : 0,
           g_GameManager.isInRetryMenu ? 1 : 0,
           g_GameManager.isTimeStopped ? 1 : 0);
        EM_ASM({
            const contributionKills = globalThis.__eaglerNetplayContributionKills ||= new Array(3);
            contributionKills[0] = $0;
            contributionKills[1] = $1;
            contributionKills[2] = $2;
            const contributionDamage = globalThis.__eaglerNetplayContributionDamage ||= new Array(3);
            contributionDamage[0] = $3;
            contributionDamage[1] = $4;
            contributionDamage[2] = $5;
        }, GetPlayerEnemiesDefeated(0), GetPlayerEnemiesDefeated(1),
           GetPlayerEnemiesDefeated(2), GetPlayerDamageDealt(0),
           GetPlayerDamageDealt(1), GetPlayerDamageDealt(2));
    }
#endif
    const bool stageChangedDuringCalc =
        static_cast<std::uint8_t>(g_GameManager.currentStage) != stageBeforeCalc;
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    if (frame == 0 || stageChangedDuringCalc)
    {
        std::printf("netplay lan stage: STAGE player=%u stage=%u frame=%u resim=%d\n",
                    static_cast<unsigned>(g_LocalPlayer),
                    static_cast<unsigned>(g_GameManager.currentStage), frame,
                    resimulation ? 1 : 0);
#ifdef __EMSCRIPTEN__
        if (ProductionLanMode())
        {
            EM_ASM({
                globalThis.__eaglerNetplayLanHighestStage = $0;
                if ($0 >= 2) globalThis.__eaglerNetplayLanStageTransitionObserved = true;
            }, static_cast<unsigned>(g_GameManager.currentStage));
        }
#endif
    }
#endif
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    for (std::uint8_t player = 0; player < g_PlayerCount; ++player)
    {
        if (g_CurFrameGameInputs[player] != decision.inputs[player].buttons)
        {
            // The original ReplayManager::RegisterChain contract clears both
            // input words while the next stage is installed. Accept only that
            // exact all-zero lifecycle boundary; the following frame must
            // prove that synchronized per-player input resumed.
            bool stageTransitionReset = stageChangedDuringCalc;
            for (std::uint8_t slot = 0; slot < g_PlayerCount; ++slot)
            {
                if (g_CurFrameGameInputs[slot] != 0 ||
                    g_LastFrameGameInputs[slot] != 0)
                    stageTransitionReset = false;
            }
            if (stageTransitionReset)
            {
                continue;
            }
            std::printf(
                "netplay lan stage: INPUT_MISMATCH frame=%u local=%u slot=%u expected=0x%04x actual=0x%04x raw=0x%04x lastRaw=0x%04x inGameplay=%d gameMenu=%d retryMenu=%d resim=%d\n",
                frame, static_cast<unsigned>(g_LocalPlayer),
                static_cast<unsigned>(player),
                static_cast<unsigned>(decision.inputs[player].buttons),
                static_cast<unsigned>(g_CurFrameGameInputs[player]),
                static_cast<unsigned>(g_CurFrameInput),
                static_cast<unsigned>(g_LastFrameInput),
                g_GameManager.isInMenu ? 1 : 0,
                g_GameManager.isInGameMenu ? 1 : 0,
                g_GameManager.isInRetryMenu ? 1 : 0,
                resimulation ? 1 : 0);
            Fail("per-player input slot mismatch");
            return -1;
        }
    }
#endif
    Input::ClearPlayerButtonOverrides();
    Input::ClearReplayOverride();
    sideEffectFrame.Finish();
    if (captureRollback && !Th06Rollback::EndFrame())
        return -1;
    if (g_SpectatorPublisherReady)
    {
        SpectatorStagePublisher::Frame record;
        record.frame = frame;
        record.stage = stageBeforeCalc;
        record.schema = spectatorSchema;
        record.initializer = std::move(spectatorInitializer);
        record.inputs = decision.inputs;
        record.hasInputs = true;
        record.bossSlots = g_SpectatorBossSlotsThisFrame;
        if (!g_SpectatorPublisher.Record(std::move(record)))
        {
            std::printf("netplay spectator TH06: record failed frame=%u cursor=%u confirmed=%u resim=%d stage=%u gameFrames=%u\n",
                        frame, g_SpectatorPublisher.Published(),
                        static_cast<unsigned>(g_Core.ConfirmedThroughAllRemotes()),
                        resimulation ? 1 : 0, stageBeforeCalc,
                        static_cast<unsigned>(g_GameManager.gameFrames));
            // Recording is intentionally not coupled to player simulation
            // success: observers can lose their optional stream independently.
            DisableSpectatorPublisher(frame, "record-rejected");
        }
    }
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    if (replayBinding.simFrame == frame && replayBinding.stage >= 0 &&
        replayBinding.replayFrame >= 0)
    {
        ReplayExtension::RecordMultiplayerFrame(
            replayBinding.stage, replayBinding.replayFrame,
            decision.inputs.data(), g_PlayerCount);
    }
#endif
    if (captureRollback)
    {
        const std::size_t snapshotBytes = Th06Rollback::CapturedBytes(frame);
        const std::size_t snapshotBlocks = Th06Rollback::CapturedBlocks(frame);
        g_MaxSnapshotBytes = std::max(g_MaxSnapshotBytes, snapshotBytes);
        g_MaxSnapshotBlocks = std::max(g_MaxSnapshotBlocks, snapshotBlocks);
    }
#ifdef __EMSCRIPTEN__
    if (ProductionLanMode() && ((frame + 1u) % 300u) == 0u)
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
        // frame. Consumers only trust a sample once that frame is confirmed.
        const auto sample = Th06CanonicalHash::Capture();
        char total[17];
        HashToHex(sample.composite, total);
        EM_ASM({
            const hash = UTF8ToString($0);
            globalThis.__eaglerNetplayLanHash = hash;
            globalThis.__eaglerNetplayLanHashes[String($1)] = hash;
        }, total, frame + 1u);
    }
#endif
    if (resimulation)
        ++g_ResimulatedFrames;
    return result;
}

bool StageDriver::Step(std::uint32_t frame, const FrameDecision &decision, bool replay)
{
    if (!replay)
    {
        PublishPeerDiagnostics(decision.predictedMask);
        if (decision.predictedMask)
            ++g_PredictedFrames;
    }
    result = SimulateFrame(frame, decision, replay);
    return result != 0 && result != -1;
}

FrameDriver::RestoreResult StageDriver::Restore(std::uint32_t rollback, std::uint32_t last,
                                                std::uint32_t &replayFrom)
{
    if (!Th06Rollback::RestoreTo(rollback, &replayFrom))
    {
        if (Th06Rollback::Failed())
            return RestoreResult::Failed;
        // A stage transition retires the previous stage's journal.
        std::printf(
            "netplay lan stage: WARN rollback correction abandoned pending=%u last=%u\n",
            rollback, last);
        return RestoreResult::RetiredStage;
    }
    ++g_RollbackCount;
    g_MaxRollbackSpan = std::max(g_MaxRollbackSpan, last - rollback + 1);
    return RestoreResult::Restored;
}

void StageDriver::CommitCorrection()
{
    // Ordinary resimulation SFX remain suppressed. Replay only the SFX IDs
    // produced by a corrected player Bomb's initial calc that were not already
    // heard on the original forward pass.
    const std::uint32_t correctedBombStartSounds = SideEffects::ConsumeCorrectedBombStartSounds();
    for (std::uint32_t soundId = 0; soundId < 32; ++soundId)
    {
        if ((correctedBombStartSounds & (std::uint32_t{1} << soundId)) != 0)
            g_SoundPlayer.PlaySoundByIdx(static_cast<SoundIdx>(soundId));
    }
    char correctedBgmPath[256];
    if (SideEffects::ConsumeCorrectedBgmPlay(correctedBgmPath, sizeof(correctedBgmPath)))
        g_Supervisor.PlayAudio(correctedBgmPath);
}
} // namespace

bool Active()
{
    return RequestedInternal() && g_Active;
}

void RecordBossRegistration(std::uint8_t slot)
{
    if (g_SpectatorPublisherReady && slot < 8)
        g_SpectatorBossSlotsThisFrame |= static_cast<std::uint8_t>(1u << slot);
}

bool SpectatorViewing()
{
    return g_SpectatorMode;
}

const char *SpectatorStageLabel(std::uint32_t stage)
{
    switch (stage)
    {
    case 1: return "Stage 1";
    case 2: return "Stage 2";
    case 3: return "Stage 3";
    case 4: return "Stage 4";
    case 5: return "Stage 5";
    case 6: return "Stage 6";
    case 7: return "Extra";
    default: return nullptr;
    }
}

const char *SpectatorState()
{
    return g_SpectatorView.State(g_SpectatorPlayback, SpectatorStageLabel);
}

int SpectatorControl(const char *run, const char *action, std::uint32_t frame)
{
    return g_SpectatorView.Control(g_SpectatorPlayback, run, action, frame) ? 1 : 0;
}

#ifdef EAGLER_CALLBACK_HOST
SDL_AppResult PumpRoom()
{
    return callbackRoom.Pump(g_StageTransport, TransportReady(), Active(), g_SimFrame, g_Driver.ConfirmedFrame());
}
#endif

bool TransportReady()
{
    return !ProductionLanMode() ||
           (g_ProductionTransportStarted && TransportIsOpen());
}

bool LastTickAdvanced()
{
    return !RequestedInternal() || g_LastTickAdvanced;
}

void SetGameplayStartSeed(std::uint16_t seed)
{
    g_GameplayStartSeed = seed;
}

bool Requested()
{
    return RequestedInternal();
}

void ReturnToRoom()
{
    g_SpectatorPublicationTail.Clear();
    g_StageTransport.Close();
    g_ProductionTransportStarted = false;
    RetireGameplaySession();
    g_SpectatorRunRetired = true;
    g_SpectatorPlayback.Clear();
    g_SpectatorView.Clear();
    if (g_Supervisor.wantedState == SUPERVISOR_STATE_MAINMENU &&
        g_Supervisor.curState == SUPERVISOR_STATE_GAMEMANAGER)
        g_Supervisor.wantedState = SUPERVISOR_STATE_INIT;
    g_Supervisor.curState = SUPERVISOR_STATE_MAINMENU;
}

void BeginRoomRun()
{
    g_SpectatorPublicationTail.Clear();
    // Wire generations start together for each relay run. Keep the local
    // lifetime generation monotonic for audio and other confirmed side effects.
    g_RoomRunGenerationBase = g_SessionGeneration;
    g_SpectatorRunRetired = false;
    g_SpectatorMode = false;
    g_Initialized = g_Active = g_Done = false;
    g_SpectatorPlayback.Clear();
    g_SpectatorView.Clear();
}

double SimulationIntervalScale()
{
    return ProductionLanMode() ? g_SimulationIntervalScale : 1.0;
}

int RunCalcChain()
{
    const auto tail = g_SpectatorPublicationTail.Drain(SDL_GetTicks(),
        g_StageTransport.SpectatorState() < 0,
        [](const std::vector<std::uint8_t>& wire) {
            return g_StageTransport.SendSpectator(wire.data(), wire.size());
        }, []() {return SDL_GetTicksNS() / 1000;});
    if (tail == SpectatorPublicationTail::Result::Complete || tail == SpectatorPublicationTail::Result::Failed)
        g_StageTransport.StopSpectators(tail == SpectatorPublicationTail::Result::Complete);
    g_LastTickAdvanced = false;
    if (!RequestedInternal())
    {
        g_LastTickAdvanced = true;
        return g_Chain.RunCalcChain();
    }
    if (!g_Initialized && g_SpectatorRunRetired)
    {
        // Result/Ending/MainMenu remain usable locally, but this Runtime's
        // one-shot spectator admission may not start another netplay session.
        g_LastTickAdvanced = true;
        return g_Chain.RunCalcChain();
    }
    if (!g_Initialized && ProductionLanMode() &&
        !StartProductionTransportEarly())
    {
        Fail("transport preconnect");
        return -1;
    }
    if (g_Initialized && !g_SpectatorMode && !SessionStillOwnsStageState())
    {
        // Gameplay ownership is one deterministic rollback session.
        // TH06 retires that session as soon as the confirmed gameplay state
        // requests a post-game scene (Ending/Result/MainMenu). A later new run
        // starts again from frame zero while reusing only the established
        // browser transport. TH06 multiplayer never exposes Continue; a team
        // wipe retires this generation directly into Result after its grace.
        RetireGameplaySession();
    }
    if (!g_Initialized && !g_SpectatorMode && !EligibleForInitialNetplayStart())
    {
        if (!InitialNetplayBootstrapInProgress())
        {
            // LAN mode intentionally remains active after gameplay so the
            // Launcher room survives. ResultScreen/Ending/MainMenu are local
            // post-game scenes and must regain ordinary UI input; neutral
            // lanes are only for the real pre-frame-zero GameManager window.
            g_LastTickAdvanced = true;
            return g_Chain.RunCalcChain();
        }
        // The Launcher has already committed this run to LAN play, but TH06
        // still needs a few vanilla calc ticks to finish constructing the
        // Stage/Player/ReplayManager objects before the deterministic gate can
        // take ownership. Do not let machine-local keyboard/touch state leak
        // into those bootstrap ticks: otherwise the local player can move a
        // frame or two before HELLO/READY while the same slot stays still on
        // every remote peer, so rollback begins from different world states.
        // Keep the initialization callbacks running, but feed them neutral
        // logical lanes until synchronized frame zero is ready.
        std::array<FrameInput, TH06_MULTI_MAX_PLAYERS> neutralInputs{};
        Input::SetReplayOverride(0);
        Input::SetPlayerInputOverrides(neutralInputs.data(), g_PlayerCount);
        const int result = g_Chain.RunCalcChain();
        Input::ClearPlayerButtonOverrides();
        Input::ClearReplayOverride();
        g_LastTickAdvanced = true;
        return result;
    }
    if (!g_Initialized)
    {
        g_Initialized = true;
        if (!Initialize())
        {
            Fail("initialize");
            return -1;
        }
    }

    ++g_DriverTicks;
    if (g_SpectatorMode)
    {
        if (!DrainSpectatorFrames())
        {
            Fail("invalid spectator stream");
            return -1;
        }
        if (TransportFailed())
        {
            Fail("spectator transport");
            return -1;
        }
        const bool fastForwarding = g_SpectatorPlayback.FastForwarding();
        const std::uint64_t catchUpStartedNs = fastForwarding ? SDL_GetTicksNS() : 0;
        const eagler::audio::ReplayMusicScope musicTimeline;
        const bool stepped = g_SpectatorPlayback.Step(
            [](const SpectatorStageEvent &checkpoint) {
                return RestoreSpectatorReplayStart(checkpoint);
            },
            [&](const SpectatorFramePacket &packet, bool) {
                if (packet.frame != g_SimFrame)
                    return false;
                FrameDecision decision;
                decision.canAdvance = true;
                decision.inputs = packet.inputs;
                const int result = SimulateFrame(packet.frame, decision, fastForwarding);
                if (result == 0 || result == -1)
                    return false;
                ++g_SimFrame;
                PresentConfirmedMisses(packet.frame, !fastForwarding);
                return true;
            },
            [&] {
                return fastForwarding && SDL_GetTicksNS() - catchUpStartedNs >= 4000000u;
            }, fastForwarding ? 32u : 1u);
        if (!stepped)
        {
            Fail("spectator native restore or tick failed");
            return -1;
        }
#ifdef __EMSCRIPTEN__
        EM_ASM({
            globalThis.__eaglerNetplayLanFrame = $0;
            globalThis.__eaglerNetplaySpectator = true;
        }, g_SimFrame);
#endif
        g_LastTickAdvanced = g_SpectatorPlayback.Ready() && !g_SpectatorPlayback.Paused();
        return CHAIN_CALLBACK_RESULT_CONTINUE;
    }
    if (!DrainPackets())
    {
        Fail("invalid packet");
        return -1;
    }
    if (TransportFailed())
    {
        Fail("transport");
        return -1;
    }
    if (RemoteInputsTimedOut())
    {
        Fail("remote input timeout");
        return -1;
    }

    if (!g_Session.CanStart())
    {
        if (g_DriverTicks == 120)
        {
            std::printf(
                "netplay lan stage: GATE player=%u sent=%u recv=%u localReady=%d peer1=%d/%d peer2=%d/%d\n",
                static_cast<unsigned>(g_LocalPlayer), g_SessionPacketsSent,
                g_SessionPacketsReceived, g_Session.LocalReady() ? 1 : 0,
                g_Session.PeerHello(1) ? 1 : 0,
                g_Session.PeerReady(1) ? 1 : 0,
                g_Session.PeerHello(2) ? 1 : 0,
                g_Session.PeerReady(2) ? 1 : 0);
        }
        if (!SendSessionControl())
        {
            Fail("session control");
            return -1;
        }
        // Control packets are deliberately separated from game inputs. Frame
        // zero is not scheduled until both peers have verified the complete
        // deterministic session contract and exchanged READY.
        return CHAIN_CALLBACK_RESULT_CONTINUE;
    }
    if (!g_Driver.Reconcile())
    {
        Fail("rollback reconcile");
        return -1;
    }
    PublishConfirmedSpectatorFrames();
#ifdef __EMSCRIPTEN__
    if (ProductionLanMode())
    {
        const std::uint32_t confirmed = g_Core.ConfirmedThroughAllRemotes();
        EM_ASM({
            globalThis.__eaglerNetplayLanConfirmed = $0;
            globalThis.__eaglerNetplayLanRollback = $1;
            globalThis.__eaglerNetplayLanResimulated = $2;
        }, confirmed, g_RollbackCount, g_ResimulatedFrames);
    }
#endif

    if (TransportIsOpen())
    {
        if (!PumpConfirmedUiInput())
        {
            Fail("confirmed UI input pump");
            return -1;
        }
        const bool localPresent = g_Core.HasLocalCapture(g_SimFrame);
        if (!localPresent && !SendLocalFrame(g_SimFrame))
        {
            Fail("send local input");
            return -1;
        }
        if (localPresent && (g_DriverTicks % 3u) == 0u &&
            !SendScheduledLocalFrame(g_Core.LocalFrameForCapture(g_SimFrame)))
        {
            Fail("input retry");
            return -1;
        }

        const auto advance = g_Driver.Advance(g_SimFrame, SharedUiNeedsConfirmedInputs());
        if (advance == FrameDriver::AdvanceResult::WaitingForPeers)
        {
            // Even after our local gate opens, the peer may still be missing
            // our READY. Keep retransmitting READY until receiving peer frame
            // zero, which is an implicit acknowledgement that it crossed the
            // same session gate.
            if ((g_DriverTicks % 3u) == 0 && !SendSessionControl(true))
            {
                Fail("session ready keepalive");
                return -1;
            }
            return CHAIN_CALLBACK_RESULT_CONTINUE;
        }

        if (advance == FrameDriver::AdvanceResult::Waiting)
            return CHAIN_CALLBACK_RESULT_CONTINUE;
        if (advance == FrameDriver::AdvanceResult::Stopped)
            return g_Driver.result;
        if (advance != FrameDriver::AdvanceResult::Advanced)
        {
            Fail("live frame advancement");
            return -1;
        }
        PublishConfirmedSpectatorFrames();
#ifdef __EMSCRIPTEN__
        if (ProductionLanMode())
            EM_ASM({ globalThis.__eaglerNetplayLanFrame = $0; }, g_SimFrame);
#endif
        g_LastTickAdvanced = true;
        return g_Driver.result;
    }

    return CHAIN_CALLBACK_RESULT_CONTINUE;
}
} // namespace Netplay::Th06LanStageProbe

extern "C" const char *th06_mp_spectator_state()
{
    return Netplay::Th06LanStageProbe::SpectatorState();
}

extern "C" int th06_mp_spectator_control(const char *run, const char *action,
                                          std::uint32_t frame)
{
    return Netplay::Th06LanStageProbe::SpectatorControl(run, action, frame);
}

#ifdef __EMSCRIPTEN__
extern "C" EMSCRIPTEN_KEEPALIVE int th06_mp_spectator_result(const unsigned char* bytes,unsigned size){
    using namespace Netplay::Th06LanStageProbe;
    const auto& p=g_SpectatorPlayback;
    if(!g_SpectatorMode||g_SpectatorRunRetired||!p.History().Ended()||p.Paused()||p.Seeking()||p.Position()<p.History().Received()||!ReplayManager::SetSpectatorReplay(bytes,size))return 0;
    RetireGameplaySession();
    auto setup=MultiplayerGameplay::GetState();setup.spectator=false;if(!MultiplayerGameplay::Configure(setup))return 0;
    g_GameManager.isInReplay=false;g_Supervisor.curState=SUPERVISOR_STATE_RESULTSCREEN_FROMGAME;
    return 1;
}
#endif
