#pragma once
#include "SessionSetup.hpp"
#include <eagler/netplay/FrameDriver.hpp>
#include <eagler/netplay/ConfirmedInputClock.hpp>
#include <eagler/netplay/NetplaySession.hpp>
#include "netplay/NetplayTransportConfig.hpp"
#ifdef TH15_NATIVE_ROOM
#include <eagler/netplay/NativeStagePeerTransport.hpp>
#else
#include <eagler/netplay/BrowserPeerTransport.hpp>
#endif
#include <eagler/netplay/AdonisConnection.hpp>
#include <eagler/netplay/AdonisSpectatorTiming.hpp>
#include <eagler/netplay/SessionChannel.hpp>
#include <eagler/netplay/SpectatorStagePublisher.hpp>
#include <eagler/netplay/SpectatorStageView.hpp>
#include <deque>
#include <string>
namespace th15::multiplayer {
// Title adapter over shared network authorities. The input history core
// delegates world restoration to the application frame owner. Transport and
// physical captures survive correction; only simulated decisions are rewound.
class NetplayRuntime {
public:
    static constexpr unsigned MaxRollbackFrames=12;
    bool Reset(const SessionSetup&);
    void Clear();
    bool Connect(const char*);
    bool ConnectSpectator(const char*,const char*);
    bool BeginPlayback(const SessionSetup&);
    bool Pump(bool world_ready);
    bool Capture(std::uint32_t,const Netplay::FrameInput&);
    bool NeedsCapture()const;
    std::uint32_t CaptureFrame()const{return next_capture_;}
    void SetCapturePhase(bool enabled,std::uint64_t nowUs){
        if(enabled&&!capture_ui_)capture_clock_.BeginPhase(nowUs);
        capture_ui_=enabled;capture_now_us_=nowUs;
    }
    bool InitialInputsReady()const;
    bool CanStart()const;
    bool WaitingForPeer()const{return channel_.WaitingForConfirmedInput();}
    bool FeedPlayback(std::uint32_t,const Netplay::FrameInput*,unsigned);
    bool FeedSpectator(std::uint32_t);
    Netplay::FrameDecision Prepare(std::uint32_t)const;
    bool HasCorrection()const{return core_.HasRollbackRequest();}
    std::uint32_t CorrectionFrame()const{return core_.RollbackFrame();}
    bool Rewind(std::uint32_t frame){
        return timeline_.Rewind(core_,frame,1)||Fail("TH15 correction history expired");
    }
    bool Correcting()const{return timeline_.Replaying();}
    std::uint32_t CorrectionEnd()const{return timeline_.ReplayEnd();}
    std::uint32_t PredictionFrontier()const{return ReadOnly()?NextFrame():timeline_.LiveFrame(core_);}
    bool EndCorrection(bool boundary=false){return timeline_.FinishCorrection(core_,boundary);}
    std::uint32_t OutputLimit()const{return timeline_.ConfirmedPrefix(core_);}
    bool RollbackEnabled()const{return setup_.mode!=1&&!ReadOnly();}
    bool Tentative(std::uint32_t frame)const{const auto confirmed=Confirmed();return RollbackEnabled()&&(confirmed==Netplay::INVALID_FRAME||frame>confirmed);}
    bool MarkSimulated(std::uint32_t,const Netplay::FrameDecision&);
    bool ConfirmedInputs(std::uint32_t,std::array<Netplay::FrameInput,3>&)const;
    void RecordSpectatorFrame(Netplay::SpectatorStagePublisher::Frame);
    bool StagePlaybackReady()const{return spectator_&&stage_received_&&stage_playback_.Ready();}
    Netplay::SpectatorStagePlayback& StagePlayback(){return stage_playback_;}
    const char* SpectatorState(){return StagePlaybackReady()?stage_view_.State(stage_playback_):nullptr;}
    bool SpectatorControl(const char* run,const char* action,std::uint32_t frame){return StagePlaybackReady()&&stage_view_.Control(stage_playback_,run,action,frame);}
    bool Finish(bool restarting = false, bool local_results = false);
    bool EnterSpectatorResults(){const auto& p=stage_playback_;if(!spectator_||!p.History().Ended()||p.Paused()||p.Seeking()||p.Position()<p.History().Received())return false;retired_=local_results_=true;return true;}
    bool BeginNextRun(std::uint32_t seed);
    double PacedElapsed(double);
    const SessionSetup& Setup()const{return setup_;}
    bool Configured()const{return configured_;}
    bool Playback()const{return playback_;}
    bool Spectator()const{return spectator_;}
    bool ReadOnly()const{return playback_||spectator_;}
    bool NetworkEnabled()const{return network_;}
    bool Retired()const{return retired_;}
    std::uint32_t NextFrame()const;
    std::uint32_t Confirmed()const{return core_.ConfirmedThroughAllRemotes();}
    unsigned Generation()const{return generation_;}
    unsigned Backlog()const{return unsigned(spectator_frames_.size());}
    const char* Error()const;
    const std::uint32_t* Status();
    const std::uint32_t* CalibrationStatus(){return calibration_.Status();}
    void ShareSpectatorReplay(const std::uint8_t*,std::size_t);
#ifdef TH15_NATIVE_ROOM
    Netplay::NativeStagePeerTransport& NativeTransport(){return transport_;}
    void SetSpectatorCount(unsigned count){initial_spectators_=count;}
    bool TakeSpectatorReplay(std::vector<std::uint8_t>& bytes){return transport_.TakeSpectatorReplay(bytes);}
    bool UploadPending()const{return !publish_tail_.empty()||transport_.HasPendingSpectatorReplay();}
#endif
    // Transport-free deterministic test lane; still uses the real gate/core.
    Netplay::SessionPacket Hello()const{return gate_.BuildPacket(Netplay::SessionPhase::Hello);}
    Netplay::SessionPacket Ready()const{return gate_.BuildPacket(Netplay::SessionPhase::Ready);}
    Netplay::SessionPacketResult ApplySession(const Netplay::SessionPacket& p){return gate_.Apply(p);}
    bool CanSendReady()const{return gate_.CanSendReady();}
    void MarkLocalReady(){gate_.MarkLocalReady();}
    Netplay::RemoteInputResult SubmitRemote(unsigned s,std::uint32_t f,const Netplay::FrameInput& i){return core_.SubmitRemoteInput(std::uint8_t(s),f,i);}
private:
    bool Configure(const SessionSetup&,unsigned delay);
    bool Feed(std::uint32_t,const Netplay::FrameInput*,unsigned);
    bool DrainSpectator();
    void Publish();
    void FreezePublicationTail(bool restarting);
    void DrainPublicationTail();
    bool HasLegacySpectators()const;
    bool Fail(const char*);
    SessionSetup setup_;
    Netplay::SessionGate gate_;
    Netplay::RollbackCore core_;
    Netplay::FrameDriver::Timeline timeline_;
    Netplay::ConfirmedInputClock capture_clock_;
    std::uint64_t capture_now_us_=0;
    std::uint32_t next_capture_=0;
    bool capture_ui_=false;
#ifdef TH15_NATIVE_ROOM
    Netplay::NativeStagePeerTransport transport_{Netplay::TransportConfig::Profile};
    unsigned initial_spectators_=0;
#else
    Netplay::BrowserPeerTransport transport_{Netplay::TransportConfig::Profile};
#endif
    Netplay::AdonisConnection calibration_{transport_};
    Netplay::SessionChannel channel_{calibration_};
    std::uint64_t base_session_=0,now_ms_=0,initial_wait_=0,spectator_deadline_=0,publish_deadline_=0;
    bool configured_=false,network_=false,playback_=false,spectator_=false,retired_=false;
    bool timing_ready_=false,timing_sent_=false,publish_failed_=false;
    bool publish_tail_finishes_=true,local_results_=false;
    std::uint32_t generation_=0,publish_frame_=0,receive_frame_=0;
    double phase_debt_ms_=0;
    std::string error_;
    std::deque<Netplay::SpectatorFramePacket> spectator_frames_;
    std::deque<std::vector<std::uint8_t>> publish_tail_;
    std::array<std::uint32_t,24> status_{};
    Netplay::SpectatorStagePublisher stage_publisher_;
    Netplay::SpectatorStagePlayback stage_playback_;
    Netplay::SpectatorStageView stage_view_;
    bool stage_publication_=false,stage_received_=false;
    std::uint32_t stage_recorded_=Netplay::INVALID_FRAME;
};
}
