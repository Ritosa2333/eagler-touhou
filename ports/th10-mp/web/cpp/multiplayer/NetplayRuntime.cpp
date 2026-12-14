#include "NetplayRuntime.hpp"
#include "InputLanes.hpp"
#include "SpectatorStageState.hpp"
#include <eagler/netplay/InputRepairBudget.hpp>
#include <algorithm>
#include <cmath>
#include <cstdio>
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#else
#include <chrono>
#endif

namespace th10::multiplayer {

namespace {
std::uint64_t network_clock(){
#ifdef __EMSCRIPTEN__
    return static_cast<std::uint64_t>(emscripten_get_now());
#else
    return static_cast<std::uint64_t>(std::chrono::duration_cast<std::chrono::milliseconds>(
        std::chrono::steady_clock::now().time_since_epoch()).count());
#endif
}
std::uint32_t live_gameplay_contract(const SessionSetup& setup){
    const auto base=GameplayContract(setup);
    if(setup.version>=4){std::uint32_t hash=base^0x41441004u;
        const auto word=[&](std::uint32_t x){for(unsigned i=0;i<4;++i){hash^=(x>>(8*i))&255;hash*=16777619u;}};
        for(auto x:setup.build)word(x);word(setup.input_delay_auto);word(setup.prediction_reserve);word(setup.measured_prediction);
        return Netplay::AdonisGameplayAbi(hash,Netplay::AdonisMode(setup.adonis_mode),setup.input_delay);
    }
    return setup.input_delay ? (base ^ 0x49444c00u ^ setup.input_delay) : base;
}
Netplay::CoreConfig core_config(const SessionSetup& setup,std::uint64_t sessionId,std::uint8_t inputDelay){
    Netplay::CoreConfig core{};
    core.sessionId=sessionId;
    core.playerCount=static_cast<std::uint8_t>(setup.playerCount);
    core.localPlayer=static_cast<std::uint8_t>(setup.localPlayer);
    core.inputDelay=inputDelay;
    core.maxRollbackFrames=12;
    core.allowPrediction=setup.adonis_mode!=unsigned(Netplay::AdonisMode::Delay);
    core.predictableButtons=InputLanes::kShoot|InputLanes::kFocus|InputLanes::kDirection;
    core.directionButtons=InputLanes::kDirection;core.prediction=Netplay::InputPrediction::ConfirmedHold;
    // TH10 mode 2 carries an absolute hundredth-pixel target, not a delta.
    core.directTouchIsAbsolute=true;
    return core;
}
Netplay::SessionChannelConfig channel_policy(Netplay::AdonisMode mode,unsigned prediction=0){
    Netplay::SessionChannelConfig config;config.adonisPhase=mode!=Netplay::AdonisMode::Rollback;
    config.repairIntervalMs=Netplay::InputRepairBudget::StalledMs;
    config.adonisPredictionFrames=prediction;if(config.adonisPhase)config.inputResendMs=16;return config;
}
std::uint64_t network_clock_us(){
#ifdef __EMSCRIPTEN__
    return std::uint64_t(emscripten_get_now()*1000);
#else
    return std::uint64_t(std::chrono::duration_cast<std::chrono::microseconds>(std::chrono::steady_clock::now().time_since_epoch()).count());
#endif
}
}

bool NetplayRuntime::Connect(const char* relayUrl){
    if(!configured_||playback_||spectator_||network_enabled_||
       core_.LastSimulatedFrame()!=Netplay::INVALID_FRAME||
       !relayUrl||!relayUrl[0])return false;
    if(!transport_.Connect(relayUrl,gate_.Config().localPlayer,gate_.Config().playerCount,true))return false;
    if(!spectator_stage_publisher_.Reset('A',gate_.Config().playerCount,
            gate_.Config().sessionId,gate_.Config().gameplayAbi)){transport_.Close();return false;}
    transport_.BeginSpectatorSession(gate_.Config().sessionId,setup_.seed);
    network_now_=network_clock();
    if(PreparingWorld())calibration_.Prepare(gate_.Config(),Mode(),setup_.input_delay_auto,setup_.input_delay,setup_.prediction_reserve);
    else if(!channel_.BeginSession(gate_.Config(),network_now_,channel_policy(Mode()))){transport_.Close();return false;}
    network_enabled_=true;return true;
}

bool NetplayRuntime::ConnectSpectator(const char* relayUrl,const char* spectatorId){
    if(!configured_||playback_||spectator_||network_enabled_||
       core_.LastSimulatedFrame()!=Netplay::INVALID_FRAME||
       !relayUrl||!relayUrl[0]||!spectatorId||!spectatorId[0])return false;
    if(!transport_.ConnectSpectator(relayUrl,spectatorId,gate_.Config().playerCount,true))return false;
    // Spectator packets are already authoritative logical frames. Keep the
    // live-session ABI (including negotiated delay) but never delay them again.
    if(!core_.Reset(core_config(setup_,base_session_id_,0))){transport_.Close();return false;}
    network_now_=network_clock();network_enabled_=true;spectator_=true;
    network_gap_tail_enabled_=network_tail_presentation_enabled_=false;
    spectator_retired_=false;spectator_publish_frame_=spectator_receive_frame_=0;
    spectator_timing_ready_=setup_.version<4||setup_.adonis_mode==0;spectator_deadline_=network_now_+45'000;
    spectator_frames_.clear();spectator_stage_playback_.Clear();spectator_stage_view_.Clear();
    spectator_recorded_frames_={};spectator_error_.clear();return true;
}

bool NetplayRuntime::ReceiveSpectatorStageWire(const u8* bytes,std::size_t size){
    Netplay::SpectatorStageEvent event{};
    if(!Netplay::DecodeSpectatorStageEvent(bytes,size,&event)||event.game!='A'||
       event.sessionId!=gate_.Config().sessionId||event.gameplayAbi!=gate_.Config().gameplayAbi||
       event.playerCount!=gate_.Config().playerCount||
       (event.kind==Netplay::SpectatorEventKind::Checkpoint&&event.schema!=kSpectatorStageSchema)||
       !spectator_stage_playback_.Receive(event)){
        spectator_error_="Invalid spectator stage stream";return false;
    }
    if(event.kind==Netplay::SpectatorEventKind::Bootstrap)spectator_deadline_=network_now_+15'000;
    return true;
}

bool NetplayRuntime::DrainSpectatorFrames(){
    std::uint64_t session;std::uint32_t seed;
    if(transport_.TakeSpectatorSession(&session,&seed)){
        auto setup=setup_;setup.sessionId=session;setup.seed=seed;
        if(!Configure(setup,session)||!core_.Reset(core_config(setup,session,0)))return false;
        setup_=setup;
        spectator_frames_.clear();spectator_stage_playback_.Clear();
        spectator_receive_frame_=0;spectator_timing_ready_=setup_.version<4||setup_.adonis_mode==0;
        spectator_deadline_=network_now_+45'000;spectator_error_.clear();
    }
    std::vector<u8> wire;
    for(unsigned read=0;read<128&&transport_.Poll(&wire);++read){
        if(Netplay::IsSpectatorStageEvent(wire.data(),wire.size())){
            if(!spectator_timing_ready_||!ReceiveSpectatorStageWire(wire.data(),wire.size()))return false;
            spectator_deadline_=network_now_+15'000;continue;
        }
        if(Netplay::AdonisSpectatorTiming::IsPacket(wire.data(),wire.size())){
            Netplay::AdonisSpectatorTiming timing;
            if(spectator_timing_ready_||spectator_receive_frame_||!Netplay::AdonisSpectatorTiming::Decode(wire.data(),wire.size(),timing)||
               timing.game!=10||timing.sessionId!=gate_.Config().sessionId||timing.mode!=setup_.adonis_mode||timing.automatic!=setup_.input_delay_auto)return false;
            auto setup=setup_;setup.input_delay=timing.delay;setup.measured_prediction=timing.prediction;
            if(live_gameplay_contract(setup)!=timing.gameplayAbi||!Configure(setup,setup.sessionId)||!core_.Reset(core_config(setup,setup.sessionId,0)))return false;
            setup_=setup;spectator_timing_ready_=true;spectator_deadline_=network_now_+15'000;continue;
        }
        Netplay::SpectatorFramePacket packet{};
        if(!spectator_timing_ready_||!Netplay::DecodeSpectatorFramePacket(wire.data(),wire.size(),&packet)||
           packet.sessionId!=gate_.Config().sessionId||
           packet.gameplayAbi!=gate_.Config().gameplayAbi||
           packet.playerCount!=gate_.Config().playerCount){
            spectator_error_="Invalid spectator stream";return false;
        }
        if(spectator_stage_playback_.History().Segments().empty()){
            if(spectator_frames_.size()>=8192||packet.frame!=spectator_receive_frame_){
                spectator_error_="Invalid spectator input stream";return false;
            }
            spectator_frames_.push_back(packet);++spectator_receive_frame_;
        }else{
            if(!spectator_stage_playback_.Receive(packet)){
                spectator_error_="Invalid spectator stage input";return false;
            }
            spectator_receive_frame_=spectator_stage_playback_.History().Received();
        }
        spectator_deadline_=network_now_+15'000;
    }
    if(transport_.Failed()){
        spectator_error_=transport_.LastError();return false;
    }
    // Once bootstrap is complete, a quiet confirmed frontier can mean the
    // source deliberately paused. Use transport failure/closure to detect a
    // dead relay; keep the bounded deadline only for admission/bootstrap.
    if(!spectator_stage_playback_.Ready()&&network_now_>=spectator_deadline_){
        spectator_error_="Spectator input stream stalled; players are unaffected";return false;
    }
    return true;
}

void NetplayRuntime::PublishConfirmedSpectatorFrames(){
    if(Correcting()||HasRollbackRequest()||retired_||spectator_||playback_||setup_.localPlayer!=0||
       spectator_publish_failed_)return;
    const auto confirmed=core_.ConfirmedThroughAllRemotes();
    const auto last=core_.LastSimulatedFrame();
    if(confirmed==Netplay::INVALID_FRAME||last==Netplay::INVALID_FRAME)return;
    const auto through=std::min(confirmed,last);
    if(transport_.SpectatorState()<0||(through>=spectator_stage_publisher_.Published()&&
       through-spectator_stage_publisher_.Published()>=Netplay::INPUT_HISTORY_SIZE)){
        spectator_publish_failed_=true;transport_.StopSpectators();return;}
    if(PreparingWorld()&&!spectator_timing_sent_){
        auto wire=Netplay::MakeAdonisSpectatorTiming(calibration_.Startup(),gate_.Config(),setup_.input_delay_auto).Encode();
        if(wire.empty()){spectator_publish_failed_=true;transport_.StopSpectators();return;}
        if(!transport_.SendSpectator(wire.data(),wire.size()))return;spectator_timing_sent_=true;
    }
    const auto publishThrough=std::min(through,spectator_stage_publisher_.Published()+31);
    Netplay::SpectatorStagePublisher::PublishFailure failure{};
    const bool published=spectator_stage_publisher_.Publish(publishThrough,last,
        [&](std::uint32_t frame,std::array<Netplay::FrameInput,Netplay::MAX_PLAYERS>& inputs){
            return core_.ConfirmedInputs(frame,&inputs);
        },[&](const std::vector<u8>& bytes){
            return transport_.SendSpectator(bytes.data(),bytes.size());
        },&failure);
    if(!published&&(!Netplay::SpectatorStagePublisher::Retryable(failure)||transport_.SpectatorState()<0)){
        std::fprintf(stderr,"th10 spectator stopped: %s frame=%u\n",Netplay::SpectatorStagePublisher::FailureName(failure),spectator_stage_publisher_.Published());
        spectator_publish_failed_=true;transport_.StopSpectators();return;
    }
    spectator_publish_frame_=spectator_stage_publisher_.Published();
}

bool NetplayRuntime::InitialInputsReady()const{
    if(!network_enabled_||playback_||spectator_)return true;
    if(core_.LastSimulatedFrame()!=Netplay::INVALID_FRAME)return true;
    if(!core_.HasLocalCapture(0))return false;
    // Neutral delay-prefix slots do not prove a peer finished loading. Require
    // its actual first captured input, at the negotiated delay-frame offset.
    for(std::uint8_t seat=0;seat<setup_.playerCount;++seat){
        const auto confirmed=core_.ConfirmedThrough(seat);
        if(confirmed==Netplay::INVALID_FRAME||confirmed<setup_.input_delay)return false;
    }
    return true;
}

bool NetplayRuntime::CaptureLocal(std::uint32_t frame,const Netplay::FrameInput& input){
    if(playback_||spectator_||!CanStart()||!Netplay::IsValidFrameInput(input))return false;
    // A jump may overwrite ring slots. Flush the old tail before scheduling,
    // not merely when LocalCaptured notices the nonconsecutive notification.
    if(network_enabled_&&channel_.LatestCapture()!=Netplay::INVALID_FRAME&&
       frame!=channel_.LatestCapture()+1&&!FlushNetworkInputs())return false;
    if(!core_.ScheduleLocalInput(frame,input))return false;
    network_gap_pacing_locked_=true;
    if(!network_enabled_)return true;
    network_now_=network_clock();
    return channel_.LocalCaptured(core_,frame,network_now_);
}

bool NetplayRuntime::FlushNetworkInputs(){
    if(!network_enabled_||spectator_)return true;
    network_now_=network_clock();
    return channel_.FlushDeferredInputs(core_,network_now_);
}

bool NetplayRuntime::PumpNetwork(bool expectsInput,bool captureFollows){
    if(!network_enabled_)return true;
#ifdef TH10_NATIVE_ROOM
    transport_.SetAdaptiveRouteActive(expectsInput&&CanStart()&&!spectator_&&!playback_&&!retired_&&!local_results_);
    transport_.Pump();
#endif
    network_now_=network_clock();
    const auto tail=publication_tail_.Drain(network_now_,transport_.SpectatorState()<0,
        [&](const auto& wire){return transport_.SendSpectator(wire.data(),wire.size());},network_clock_us);
    if(tail==Netplay::SpectatorPublicationTail::Result::Complete)transport_.StopSpectators(true);
    if(tail==Netplay::SpectatorPublicationTail::Result::Failed){spectator_publish_failed_=true;transport_.StopSpectators();}
    if(spectator_&&!local_results_)return DrainSpectatorFrames();
    if(local_results_){
        if(!transport_.Failed()&&!transport_.Disconnected()){
            channel_.Pump(gate_,core_,network_now_,false);
            const auto last=core_.LastSimulatedFrame();
            if(channel_.CanRetire(core_,last))channel_.Retire(core_,last,network_now_);
        }
        return true;
    }
    if(!calibration_.Pump(network_clock_us(),expectsInput))return false;
    if(calibration_.NeedsApply()){
        const auto choice=calibration_.Startup().Selected();auto next=setup_;
        next.input_delay=choice.delay;next.measured_prediction=choice.prediction;
        // Reset has already seeded neutral slots [0,D) for a manual request.
        // Only the first physical capture at D forbids replacing that prefix.
        if(core_.HasLocalCapture(setup_.input_delay)||core_.LastSimulatedFrame()!=Netplay::INVALID_FRAME||
           !Configure(next,gate_.Config().sessionId))return false;
        setup_=next;
        if(!channel_.BeginSession(gate_.Config(),network_now_,channel_policy(Mode(),choice.prediction)))return false;
        calibration_.Applied();
        if(!spectator_stage_publisher_.Reset('A',gate_.Config().playerCount,
                gate_.Config().sessionId,gate_.Config().gameplayAbi)){
            spectator_publish_failed_=true;transport_.StopSpectators();
        }
        spectator_recorded_frames_={};spectator_publish_frame_=0;
    }
    if(calibration_.Waiting())return channel_.PumpRetirement(network_now_);
    // A loaded endpoint must not arm the gameplay watchdog or simulate frame
    // zero while another endpoint is still creating its native world. Keep
    // real transport/HELLO/input repair pumping throughout this bounded fence.
    const bool initialReady=InitialInputsReady();
    const bool capture_follows=captureFollows&&CanCapture()&&
        !HasLocalCapture(NextFrame())&&Mode()==Netplay::AdonisMode::Rollback;
    if(!channel_.Pump(gate_,core_,network_now_,expectsInput&&initialReady,capture_follows)){
        FlushNetworkInputs();return false;
    }
    if(!InitialInputsReady()&&core_.HasLocalCapture(0)){
        if(!initial_wait_started_){initial_wait_started_=true;initial_wait_since_=network_now_;}
        if(network_now_-initial_wait_since_>=45'000){
            initial_wait_error_="Timed out waiting for peers to load frame zero";return false;
        }
    }else initial_wait_started_=false;
    // Receive first. This measures missing contiguous information, not local
    // callback cost; the recovery cursor cannot manufacture prediction room.
    const bool pace=expectsInput&&CanStart()&&InitialInputsReady()&&!playback_&&
        Mode()==Netplay::AdonisMode::Rollback;
    if(network_gap_tail_enabled_)network_input_gap_tail_.Update(network_now_,MissingRemoteInputs(),pace);
    else input_gap_pacing_.Update(network_now_,MissingRemoteInputs(),pace);
    return true;
}

bool NetplayRuntime::SetNetworkGapTailEnabled(bool enabled){
    if(!configured_||playback_||spectator_||retired_||network_gap_pacing_locked_||
       core_.LastSimulatedFrame()!=Netplay::INVALID_FRAME||core_.HasLocalCapture(0)||
       (enabled&&Mode()!=Netplay::AdonisMode::Rollback))return false;
    network_gap_tail_enabled_=enabled;
    input_gap_pacing_.Reset(network_now_);network_input_gap_tail_.Reset(network_now_);
    return true;
}

bool NetplayRuntime::SetNetworkTailPresentationEnabled(bool enabled){
    if(!configured_||playback_||spectator_||retired_||network_gap_pacing_locked_||
       core_.LastSimulatedFrame()!=Netplay::INVALID_FRAME||core_.HasLocalCapture(0)||
       (enabled&&Mode()!=Netplay::AdonisMode::Rollback))return false;
    network_tail_presentation_enabled_=enabled;
    return true;
}

const char* NetplayRuntime::NetworkError()const{
    if(local_results_)return "";
    // Calibration wraps the same wire; report its actual terminal RTC reason
    // before the generic calibration/channel failure can hide it.
    if(transport_.Failed())return transport_.LastError().c_str();
    if(calibration_.Failed())return calibration_.Error();
    if(!initial_wait_error_.empty())return initial_wait_error_.c_str();
    if(!spectator_error_.empty())return spectator_error_.c_str();
    if(spectator_&&transport_.Failed())return transport_.LastError().c_str();
    if(channel_.Error()==Netplay::SessionChannel::Failure::Transport)return transport_.LastError().c_str();
    return channel_.ErrorText();
}

bool NetplayRuntime::CanRetireRun()const{
    const auto last=core_.LastSimulatedFrame(),confirmed=core_.ConfirmedThroughAllRemotes();
    if(!CanStart()||Correcting()||core_.HasRollbackRequest()||last==Netplay::INVALID_FRAME||
       confirmed==Netplay::INVALID_FRAME||confirmed<last)return false;
    if(spectator_)return true;
    return !network_enabled_||channel_.CanRetire(core_,last);
}

bool NetplayRuntime::PrepareTransitionFence(bool local_results){
    if(!FlushNetworkInputs())return false;
    const auto last=core_.LastSimulatedFrame();
    if(!CanStart()||Correcting()||core_.HasRollbackRequest()||last==Netplay::INVALID_FRAME)return false;
    if(spectator_||!network_enabled_){
        const auto confirmed=core_.ConfirmedThroughAllRemotes();
        return confirmed!=Netplay::INVALID_FRAME&&confirmed>=last;
    }
    // Once the title has selected a different screen it no longer owns a
    // future gameplay frame that can naturally repair the current fast-lane
    // tail. Push the terminal input and ACK over the reliable lane now; both
    // peers keep pumping until SessionChannel's ordinary retirement fence is
    // actually satisfied.
    if(!channel_.FlushRetirementFence(core_,last,network_now_))return false;
    if(local_results){const auto confirmed=core_.ConfirmedThroughAllRemotes();return confirmed!=Netplay::INVALID_FRAME&&confirmed>=last;}
    return channel_.CanRetire(core_,last);
}

bool NetplayRuntime::Reset(const SessionSetup& setup, std::uint64_t sessionId) noexcept {
    Clear();
    if(!Configure(setup,sessionId)){Clear();return false;}
    setup_=setup;base_session_id_=sessionId;
    // Configure also serves calibrated startup and next-run generations;
    // only a complete Reset installs defaults instead of preserving choices.
    network_gap_tail_enabled_=Mode()==Netplay::AdonisMode::Rollback;
    return true;
}

bool NetplayRuntime::BeginPlayback(SessionSetup& setup) noexcept {
    // An offline input source owns every lane. It does not fabricate peers or
    // send HELLO/READY messages, and can never attach a live network transport.
    auto next=setup;next.sessionId=0x5250591000000001ull;next.started=false;next.input_delay=0;
    if(!Reset(next,next.sessionId))return false;
    network_gap_tail_enabled_=network_tail_presentation_enabled_=false;
    playback_=true;setup=next;return true;
}

bool NetplayRuntime::FeedAuthoritative(u32 frame,const Netplay::FrameInput* inputs,
                                      std::size_t count){
    if(!CanStart()||!inputs||frame!=NextFrame()||count!=setup_.playerCount)return false;
    for(std::size_t seat=0;seat<count;++seat)if(!Netplay::IsValidFrameInput(inputs[seat]))return false;
    if(!core_.ScheduleLocalInput(frame,inputs[setup_.localPlayer]))return false;
    for(std::uint8_t seat=0;seat<count;++seat){
        if(seat==setup_.localPlayer)continue;
        const auto result=core_.SubmitRemoteInput(seat,frame,inputs[seat]);
        if(result!=Netplay::RemoteInputResult::Accepted&&result!=Netplay::RemoteInputResult::Duplicate)return false;
    }
    return true;
}

bool NetplayRuntime::FeedPlayback(u32 frame,const Netplay::FrameInput* inputs,std::size_t count){
    return playback_&&FeedAuthoritative(frame,inputs,count);
}

bool NetplayRuntime::FeedSpectator(u32 frame){
    if(!spectator_||frame!=NextFrame()||spectator_frames_.empty())return false;
    const auto& packet=spectator_frames_.front();
    if(packet.frame!=frame){spectator_error_="Spectator frame gap";return false;}
    if(!FeedAuthoritative(frame,packet.inputs.data(),packet.playerCount)){
        spectator_error_="Spectator input rejected";return false;
    }
    spectator_frames_.pop_front();return true;
}

const char* NetplayRuntime::SpectatorPlaybackState(){
    return spectator_stage_view_.State(spectator_stage_playback_);
}

void NetplayRuntime::ShareSpectatorReplay(const std::vector<u8>& bytes){
#ifdef TH10_NATIVE_ROOM
    transport_.ShareSpectatorReplay(bytes.data(),bytes.size(),true);
#else
    Netplay::BrowserPeerTransport::ShareSpectatorReplay(bytes.data(),bytes.size(),true);
#endif
}

bool NetplayRuntime::SpectatorPlaybackControl(const char* run,const char* action,u32 frame){
    return spectator_&&spectator_stage_view_.Control(spectator_stage_playback_,run,action,frame);
}

bool NetplayRuntime::SpectatorCheckpointRequired(u32 frame,u32 stage)const{
    if(!network_enabled_||spectator_||playback_||frame==Netplay::INVALID_FRAME)return false;
    if(!frame)return true;
    const auto& previous=spectator_recorded_frames_[(frame-1)%spectator_recorded_frames_.size()];
    return previous.frame!=frame-1||previous.stage!=stage;
}

bool NetplayRuntime::RecordSpectatorFrame(u32 frame,u32 stage,
        const std::vector<u8>& initializer,
        const std::array<Netplay::FrameInput,Netplay::MAX_PLAYERS>& inputs,u8 bossMask){
    if(!network_enabled_||spectator_||playback_||setup_.localPlayer!=0)return true;
    const bool checkpoint=SpectatorCheckpointRequired(frame,stage);
    if(checkpoint!=!initializer.empty()||(!initializer.empty()&&initializer.size()>Netplay::SpectatorStageMaxStateBytes)){
        spectator_publish_failed_=true;transport_.StopSpectators();return false;
    }
    Netplay::SpectatorStagePublisher::Frame record;
    record.frame=frame;record.stage=stage;
    record.schema=initializer.empty()?0:kSpectatorStageSchema;
    record.initializer=initializer;record.inputs=inputs;record.hasInputs=true;record.bossSlots=bossMask;
    if(!spectator_stage_publisher_.Record(std::move(record))){
        spectator_publish_failed_=true;transport_.StopSpectators();return false;
    }
    spectator_recorded_frames_[frame%spectator_recorded_frames_.size()]={frame,stage};
    return true;
}

bool NetplayRuntime::Configure(const SessionSetup& setup,std::uint64_t sessionId) noexcept {
    if(!setup.configured||!sessionId)return false;
    EndCorrection();input_gap_pacing_.Reset(network_now_);network_input_gap_tail_.Reset(network_now_);
    initial_wait_started_=false;initial_wait_since_=0;initial_wait_error_.clear();
    const u32 words[]{setup.version>=5?5u:setup.version>=4?4u:3u,setup.playerCount,setup.localPlayer,setup.difficulty,setup.seed,
        u32(sessionId),u32(sessionId>>32),setup.input_delay_auto?0u:setup.input_delay,setup.loadouts[0].character,setup.loadouts[0].shot,
        setup.loadouts[1].character,setup.loadouts[1].shot,setup.loadouts[2].character,setup.loadouts[2].shot,
        setup.adonis_mode,setup.input_delay_auto,setup.prediction_reserve,setup.build[0],setup.build[1],setup.build[2],setup.build[3],u32(setup.challenge_mode)+2*u32(setup.keep_bullets_on_miss)};
    SessionSetup checked{};if(!DecodeSessionSetup(checked,words,setup.version>=5?22:setup.version>=4?21:14))return false;
    if(setup.input_delay>9||setup.measured_prediction>2||checked.challenge_mode!=setup.challenge_mode||checked.keep_bullets_on_miss!=setup.keep_bullets_on_miss)return false;

    Netplay::SessionConfig session{};
    session.sessionId = sessionId;
    session.seed = setup.seed;
    session.gameplayAbi = live_gameplay_contract(setup);
    session.gameId = 10;
    session.playerCount = static_cast<std::uint8_t>(setup.playerCount);
    session.localPlayer = static_cast<std::uint8_t>(setup.localPlayer);
    if (!gate_.Reset(session)) {
        Clear();
        return false;
    }

    const auto core=core_config(setup,sessionId,static_cast<std::uint8_t>(setup.input_delay));
    if (!core_.Reset(core)) {
        Clear();
        return false;
    }
    configured_ = true;
    return true;
}

void NetplayRuntime::Clear() noexcept {
    publication_tail_.Clear();
    FlushNetworkInputs();
    transport_.Close();channel_.Clear();calibration_.Clear();phase_debt_ms_=0;network_enabled_=false;network_now_=0;playback_=false;
    EndCorrection();input_gap_pacing_.Reset(0);network_input_gap_tail_.Reset(0);
    network_gap_tail_enabled_=network_tail_presentation_enabled_=network_gap_pacing_locked_=false;
    initial_wait_started_=false;initial_wait_since_=0;initial_wait_error_.clear();
    spectator_=spectator_retired_=false;spectator_publish_frame_=spectator_receive_frame_=0;
    spectator_timing_ready_=true;spectator_timing_sent_=spectator_publish_failed_=false;spectator_deadline_=0;
    spectator_frames_.clear();spectator_stage_playback_.Clear();spectator_stage_view_.Clear();
    spectator_recorded_frames_={};spectator_error_.clear();
    gate_.Clear();
    core_.Clear();
    configured_ = false;
    setup_={};base_session_id_=0;generation_=0;retired_=local_results_=false;
}

bool NetplayRuntime::FinishGameplay(){
    if(local_results_)return true;
    if(ReadOnly()||!PrepareTransitionFence(true))return false;
    if(network_enabled_&&!setup_.localPlayer&&!spectator_publish_failed_){
        if(!publication_tail_.Freeze(spectator_stage_publisher_,core_.ConfirmedThroughAllRemotes(),core_.LastSimulatedFrame(),
            [&](std::uint32_t frame,auto& inputs){return ConfirmedInputs(frame,&inputs);},network_now_,{},true)){
            spectator_publish_failed_=true;transport_.StopSpectators();
        }
    }
    retired_=local_results_=true;return true;
}

bool NetplayRuntime::RetireRun() noexcept {
    if(!CanRetireRun())return false;
    if(spectator_){
        transport_.Close();network_enabled_=false;channel_.Clear();gate_.Clear();core_.Clear();
        configured_=false;retired_=true;spectator_=false;spectator_retired_=true;
        spectator_frames_.clear();return true;
    }
    if(network_enabled_&&!channel_.Retire(core_,core_.LastSimulatedFrame(),network_now_))return false;
    if(network_enabled_&&!setup_.localPlayer&&!spectator_publish_failed_){
        std::vector<std::uint8_t> timing;
        if(PreparingWorld()&&!spectator_timing_sent_)
            timing=Netplay::MakeAdonisSpectatorTiming(calibration_.Startup(),gate_.Config(),setup_.input_delay_auto).Encode();
        if((PreparingWorld()&&!spectator_timing_sent_&&timing.empty())||!publication_tail_.Freeze(
            spectator_stage_publisher_,core_.ConfirmedThroughAllRemotes(),core_.LastSimulatedFrame(),
            [&](std::uint32_t frame,auto& inputs){return ConfirmedInputs(frame,&inputs);},network_now_,timing,false)){
            std::fprintf(stderr,"th10 spectator stopped: retirement-tail frame=%u\n",spectator_stage_publisher_.Published());
            spectator_publish_failed_=true;transport_.StopSpectators();
        }
    }
    gate_.Clear();core_.Clear();configured_=false;retired_=true;return true;
}

bool NetplayRuntime::BeginNextRun(SessionSetup& setup,u32 seed) noexcept {
    if(!retired_||spectator_retired_||!base_session_id_||generation_==0xffffffffu||seed>65535)return false;
    const auto generation=generation_+1;
    const auto id=base_session_id_^(std::uint64_t(generation)*0x9e3779b97f4a7c15ull);
    if(!id)return false;
    auto next=setup_;next.sessionId=id;next.seed=seed;next.started=true;
    if(!Configure(next,id))return false;
    // Retire() retains the previous generation's terminal ACK cache. Keep it
    // through world loading/calibration so a slower peer can finish its fence.
    if(network_enabled_){phase_debt_ms_=0;
        if(next.version>=4&&next.adonis_mode){
            // The old gate/core were cleared by successful RetireRun(). Keep
            // its exact descriptor only for delayed packets on the same wire.
            const Netplay::SessionConfig previous{
                base_session_id_^(std::uint64_t(generation_)*0x9e3779b97f4a7c15ull),
                setup_.seed,live_gameplay_contract(setup_),10,
                static_cast<std::uint8_t>(setup_.playerCount),static_cast<std::uint8_t>(setup_.localPlayer)};
            calibration_.Prepare(gate_.Config(),Netplay::AdonisMode(next.adonis_mode),
                next.input_delay_auto,next.input_delay,next.prediction_reserve,&previous);
        }
        else if(!channel_.BeginSession(gate_.Config(),network_now_,channel_policy(Netplay::AdonisMode(next.adonis_mode))))return false;
    }
    setup_=next;setup=next;generation_=generation;retired_=false;
    spectator_publish_frame_=0;spectator_publish_failed_=spectator_timing_sent_=false;
    publication_tail_.Clear();spectator_recorded_frames_={};
    if(!spectator_stage_publisher_.Reset('A',gate_.Config().playerCount,id,gate_.Config().gameplayAbi))return false;
    transport_.BeginSpectatorSession(id,seed);return true;
}
double NetplayRuntime::PacedElapsedSeconds(double elapsed){
    if(!std::isfinite(elapsed)||elapsed<0)return 0;
    if(!network_enabled_||playback_||spectator_||Mode()==Netplay::AdonisMode::Rollback)return elapsed;
    phase_debt_ms_+=channel_.TakeAdonisDelayMs();const auto used=std::min(elapsed*1000,phase_debt_ms_);
    phase_debt_ms_-=used;return elapsed-used/1000;
}

NetplayRuntime::WireResult NetplayRuntime::ApplyWire(const u8* bytes,std::size_t size){
    if(playback_||spectator_)return WireResult::IgnoredSession;
    if(!bytes||!size)return WireResult::Malformed;
    Netplay::PacketType type{};
    if(!Netplay::PeekPacketType(bytes,size,&type))return WireResult::Malformed;
    if(type==Netplay::PacketType::Session){
        Netplay::SessionPacket packet{};
        if(!Netplay::DecodeSessionPacket(bytes,size,&packet))return WireResult::Malformed;
        if(!configured_||packet.sessionId!=gate_.Config().sessionId)return WireResult::IgnoredSession;
        const auto result=gate_.Apply(packet);
        if(result==Netplay::SessionPacketResult::ContractMismatch)return WireResult::ContractMismatch;
        if(result==Netplay::SessionPacketResult::InvalidPeer)return WireResult::InvalidPeer;
        if(result==Netplay::SessionPacketResult::ReadyBeforeHello)return WireResult::Malformed;
        return WireResult::Accepted;
    }
    if(type==Netplay::PacketType::Input){
        Netplay::InputPacket packet{};
        if(!Netplay::DecodeInputPacket(bytes,size,&packet))return WireResult::Malformed;
        if(!configured_||packet.sessionId!=gate_.Config().sessionId)return WireResult::IgnoredSession;
        if(packet.senderPlayer==gate_.Config().localPlayer||packet.senderPlayer>=gate_.Config().playerCount)
            return WireResult::InvalidPeer;
        Netplay::RemoteInputResult result{};
        return core_.ApplyInputPacket(packet,&result)?WireResult::Accepted:WireResult::ContractMismatch;
    }
    return WireResult::Malformed;
}

bool NetplayRuntime::BuildInputWire(u8 peer,u32 latest,u32 sequence,u32 ack,std::vector<u8>& out)const{
    if(playback_||spectator_||!CanStart()||peer>=setup_.playerCount||peer==setup_.localPlayer||
       latest==Netplay::INVALID_FRAME||!core_.HasLocalCapture(latest))return false;
    const auto target=core_.LocalFrameForCapture(latest);
    if(target==Netplay::INVALID_FRAME)return false;
    auto packet=core_.BuildInputPacket(peer,target,sequence,ack);
    packet.senderFrame=NextFrame();
    return Netplay::EncodeInputPacket(packet,&out);
}

} // namespace th10::multiplayer
