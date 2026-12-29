#include "NetplayRuntime.hpp"
#include "InputSample.hpp"
#include <algorithm>
#include <cmath>

namespace th08::multiplayer {
namespace {
Netplay::CoreConfig core_config(const SessionSetup& setup,std::uint8_t input_delay){
    Netplay::CoreConfig core;
    core.sessionId=setup.session_id;core.playerCount=std::uint8_t(setup.player_count);
    core.localPlayer=std::uint8_t(setup.local_player);core.inputDelay=input_delay;
    core.maxRollbackFrames=std::uint8_t(setup.prediction_limit);
    core.allowPrediction=setup.adonis_mode!=unsigned(Netplay::AdonisMode::Delay);
    core.predictableButtons=1|4|16|32|64|128;
    core.directionButtons=0xf0;core.prediction=Netplay::InputPrediction::ConfirmedHold;
    return core;
}
}
bool NetplayRuntime::ValidInput(const Netplay::FrameInput& input) noexcept {
    return ValidInputSample(input);
}
bool NetplayRuntime::configure(const SessionSetup& setup) noexcept {
    const std::uint32_t words[]{setup.version,setup.player_count,setup.local_player,setup.difficulty,setup.seed,
        std::uint32_t(setup.session_id),std::uint32_t(setup.session_id>>32),
        setup.build[0],setup.build[1],setup.build[2],setup.build[3],
        setup.characters[0],0,setup.characters[1],0,setup.characters[2],0,
        setup.version>=6&&setup.input_delay_auto?0:setup.input_delay,setup.prediction_limit,setup.adonis_mode,
        setup.input_delay_auto,setup.prediction_reserve,std::uint32_t(setup.challenge_mode)+2*std::uint32_t(setup.keep_bullets_on_miss)};
    SessionSetup validated;
    if(!setup.configured||!decode_session_setup(validated,words,setup.version>=7?23:setup.version>=6?22:setup.version==5?20:setup.version==4?19:17)||
       (validated.input_delay!=setup.input_delay&&!(setup.version>=6&&setup.input_delay_auto))||validated.prediction_limit!=setup.prediction_limit||
       validated.adonis_mode!=setup.adonis_mode||validated.challenge_mode!=setup.challenge_mode||validated.keep_bullets_on_miss!=setup.keep_bullets_on_miss)return false;
    validated.input_delay=setup.input_delay;validated.measured_prediction=setup.measured_prediction;
    Netplay::SessionConfig session;
    session.sessionId=setup.session_id;session.seed=setup.seed;
    session.gameplayAbi=gameplay_contract(validated);session.gameId=8;
    session.playerCount=std::uint8_t(setup.player_count);session.localPlayer=std::uint8_t(setup.local_player);
    const auto core=core_config(validated,std::uint8_t(validated.input_delay));
    if(!gate_.Reset(session)||!core_.Reset(core))return false;
    setup_=validated;next_capture_=0;timeline_={};
    capture_clock_.Reset();capture_now_us_=0;capture_ui_=false;
    configured_=true;retired_=world_ready_=false;return true;
}
bool NetplayRuntime::ApplyMeasuredTiming(unsigned delay,unsigned prediction){
    if(!PreparingWorld()||ReadOnly()||LastFrame()!=Netplay::INVALID_FRAME||next_capture_||delay>9||prediction>2)return false;
    auto setup=setup_;setup.input_delay=delay;setup.measured_prediction=prediction;return configure(setup);
}
bool NetplayRuntime::Reset(const SessionSetup& setup) noexcept {
    // Validation precedes any mutation of an existing live session.
    if(ReadOnly()||setup.started||!setup.session_id||(configured_&&LastFrame()!=Netplay::INVALID_FRAME))return false;
    if(!configure(setup))return false;
    base_session_id_=setup.session_id;generation_=0;return true;
}
void NetplayRuntime::Clear() noexcept {
    gate_.Clear();core_.Clear();setup_={};base_session_id_=0;
    capture_clock_.Reset();capture_now_us_=0;capture_ui_=false;
    next_capture_=generation_=0;timeline_={};
    configured_=retired_=world_ready_=spectator_=playback_=false;
}
bool NetplayRuntime::MarkReady(){
    if(!configured_||retired_||ReadOnly()||!gate_.CanSendReady())return false;
    gate_.MarkLocalReady();return gate_.LocalReady();
}
bool NetplayRuntime::CaptureLocal(std::uint32_t frame,const Netplay::FrameInput& input,std::uint8_t route){
    if(ReadOnly()||!CanStart()||Correcting()||!ValidInput(input)||
       core_.LocalFrameForCapture(frame)==Netplay::INVALID_FRAME)return false;
    if(frame<next_capture_){
        bool present=false;
        const auto existing=core_.LocalInput(frame+setup_.input_delay,&present);
        return present&&existing==input;
    }
    if(!CanCapture()||frame!=next_capture_)return false;
    if(frame==0&&setup_.input_delay&&setup_.local_player==0&&route!=255){
        if(route>2||!CaptureLeadInBootstrap(RouteBootstrap({},route)))return false;
    }
    // eagler-common applies the negotiated delay and owns neutral lead-in.
    // The independent capture frontier is still a physical sampling frame.
    if(!core_.ScheduleLocalInput(frame,input))return false;
    ++next_capture_;capture_clock_.Captured(capture_now_us_);return true;
}
bool NetplayRuntime::CaptureLeadInBootstrap(const Netplay::FrameInput& input){
    return !ReadOnly()&&CanStart()&&!Correcting()&&NextFrame()==0&&setup_.local_player==0&&
        setup_.input_delay>0&&ValidInput(input)&&core_.SetLocalLeadInInput(0,input);
}
bool NetplayRuntime::BeginSpectator(){
    if(!configured_||retired_||ReadOnly()||NextFrame()||generation_||setup_.local_player!=0||
       LastFrame()!=Netplay::INVALID_FRAME||core_.HasLocalCapture(0))return false;
    if(!core_.Reset(core_config(setup_,0)))return false;
    spectator_=true;world_ready_=false;spectator_timing_ready_=setup_.version<6||setup_.adonis_mode==0;return true;
}
bool NetplayRuntime::apply_spectator_timing(unsigned delay,unsigned prediction,std::uint32_t abi){
    if(!spectator_||spectator_timing_ready_||LastFrame()!=Netplay::INVALID_FRAME||delay>9||prediction>2)return false;
    auto setup=setup_;setup.input_delay=delay;setup.measured_prediction=prediction;
    if(gameplay_contract(setup)!=abi||!configure(setup)||!core_.Reset(core_config(setup,0)))return false;
    spectator_timing_ready_=true;return true;
}
bool NetplayRuntime::FeedSpectator(const Netplay::SpectatorFramePacket& packet){
    if(!spectator_||!CanStart()||packet.sessionId!=Config().sessionId||
       packet.gameplayAbi!=Config().gameplayAbi||packet.playerCount!=setup_.player_count||
       packet.frame!=NextFrame()||NextFrame()==Netplay::INVALID_FRAME||core_.HasLocalCapture(NextFrame()))return false;
    return FeedAuthoritative(packet.frame,packet.inputs);
}
bool NetplayRuntime::BeginPlayback(){
    if(!configured_||retired_||ReadOnly()||NextFrame()||generation_||
       LastFrame()!=Netplay::INVALID_FRAME||core_.HasLocalCapture(0))return false;
    if(!core_.Reset(core_config(setup_,0)))return false;
    playback_=true;world_ready_=false;return true;
}
bool NetplayRuntime::FeedPlayback(std::uint32_t frame,const std::array<Netplay::FrameInput,Netplay::MAX_PLAYERS>& inputs){
    return playback_&&CanStart()&&frame==NextFrame()&&!core_.HasLocalCapture(frame)&&FeedAuthoritative(frame,inputs);
}
bool NetplayRuntime::FeedAuthoritative(std::uint32_t frame,const std::array<Netplay::FrameInput,Netplay::MAX_PLAYERS>& inputs){
    if(frame==Netplay::INVALID_FRAME)return false;
    for(std::uint8_t seat=0;seat<setup_.player_count;++seat)if(!ValidInput(inputs[seat]))return false;
    auto candidate=core_;
    if(!candidate.ScheduleLocalInput(frame,inputs[setup_.local_player]))return false;
    for(std::uint8_t seat=0;seat<setup_.player_count;++seat){
        if(seat==setup_.local_player)continue;
        const auto result=candidate.SubmitRemoteInput(seat,frame,inputs[seat]);
        if(result!=Netplay::RemoteInputResult::Accepted&&result!=Netplay::RemoteInputResult::Duplicate)return false;
    }
    core_=candidate;return true;
}
bool NetplayRuntime::receive_frame(std::uint32_t frame)const {
    if(frame==Netplay::INVALID_FRAME)return false;
    // Bound the ring at its oldest unconfirmed input, not at the packet's
    // newest frame. A future packet must never overwrite a live missing slot.
    const auto confirmed=ConfirmedThrough();
    const auto first=confirmed==Netplay::INVALID_FRAME?0:confirmed+1;
    return frame<first||frame-first<Netplay::INPUT_HISTORY_SIZE-Netplay::MAX_REDUNDANT_INPUTS;
}
Netplay::RemoteInputResult NetplayRuntime::SubmitRemote(std::uint8_t seat,std::uint32_t frame,
                                                       const Netplay::FrameInput& input){
    if(ReadOnly()||!CanStart()||!receive_frame(frame)||!ValidInput(input))return Netplay::RemoteInputResult::InvalidPlayer;
    return core_.SubmitRemoteInput(seat,frame,input);
}
Netplay::FrameDecision NetplayRuntime::Prepare(std::uint32_t frame)const {
    if(!CanStart())return {};
    return timeline_.Prepare(core_,frame,!world_ready_);
}
bool NetplayRuntime::MarkSimulated(std::uint32_t frame,const Netplay::FrameDecision& decision){
    return CanStart()&&timeline_.Finish(core_,frame,decision,!world_ready_);
}
bool NetplayRuntime::ConfirmedInputs(std::uint32_t frame,
    std::array<Netplay::FrameInput,Netplay::MAX_PLAYERS>& out)const {
    return CanStart()&&!Correcting()&&!core_.HasRollbackRequest()&&core_.ConfirmedInputs(frame,&out);
}
bool NetplayRuntime::SetWorldReady(bool ready){
    if(!AllowsRollback()&&ready)return false;
    if(!configured_||Correcting()||core_.HasRollbackRequest())return false;
    if(!ready&&LastFrame()!=Netplay::INVALID_FRAME&&
       (ConfirmedThrough()==Netplay::INVALID_FRAME||ConfirmedThrough()<LastFrame()))return false;
    world_ready_=ready;return true;
}
bool NetplayRuntime::BeginCorrection(std::uint32_t first,std::uint32_t checkpointSpan){
    return !Correcting()&&AllowsRollback()&&CanStart()&&world_ready_&&checkpointSpan<=3&&
        timeline_.Rewind(core_,first,checkpointSpan);
}
bool NetplayRuntime::RestartCorrection(std::uint32_t first,std::uint32_t checkpointSpan){
    return Correcting()&&AllowsRollback()&&CanStart()&&world_ready_&&checkpointSpan<=3&&
        timeline_.Rewind(core_,first,checkpointSpan);
}
bool NetplayRuntime::EndCorrection(bool lifecycle_boundary){
    return timeline_.FinishCorrection(core_,lifecycle_boundary);
}
bool NetplayRuntime::CanRetire()const {
    return CanStart()&&LastFrame()!=Netplay::INVALID_FRAME&&ConfirmedFrame()==LastFrame();
}
bool NetplayRuntime::Retire(){
    if(!CanRetire())return false;
    retired_=true;world_ready_=false;return true;
}
bool NetplayRuntime::BeginNextRun(SessionSetup& out,std::uint32_t seed){
    if(spectator_||!retired_||!base_session_id_||seed>65535||generation_==0xffffffffu)return false;
    const auto generation=generation_+1;
    auto next=setup_;next.started=false;next.seed=seed;
    next.session_id=base_session_id_^(std::uint64_t(generation)*0x9e3779b97f4a7c15ull);
    if(!next.session_id||!configure(next))return false;
    generation_=generation;out=setup_;return true;
}
NetplayRuntime::WireResult NetplayRuntime::ApplyWire(const std::uint8_t* bytes,std::size_t size){
    if(!configured_||retired_||ReadOnly())return WireResult::IgnoredSession;
    Netplay::PacketType type;
    if(!Netplay::PeekPacketType(bytes,size,&type))return WireResult::Malformed;
    if(type==Netplay::PacketType::Session){
        Netplay::SessionPacket packet;
        if(!Netplay::DecodeSessionPacket(bytes,size,&packet))return WireResult::Malformed;
        if(packet.sessionId!=setup_.session_id)return WireResult::IgnoredSession;
        const auto result=gate_.Apply(packet);
        return result==Netplay::SessionPacketResult::Accepted||result==Netplay::SessionPacketResult::Duplicate?
            WireResult::Accepted:WireResult::Rejected;
    }
    if(type!=Netplay::PacketType::Input)return WireResult::Rejected;
    Netplay::InputPacket packet;
    if(!Netplay::DecodeInputPacket(bytes,size,&packet))return WireResult::Malformed;
    if(packet.sessionId!=setup_.session_id)return WireResult::IgnoredSession;
    if(!CanStart()||(packet.inputCount&&
       (!receive_frame(packet.latestFrame)||!receive_frame(packet.firstInputFrame))))return WireResult::Rejected;
    for(std::uint8_t i=0;i<packet.inputCount;++i)if(!ValidInput(packet.inputs[i]))return WireResult::Rejected;
    return core_.ApplyInputPacket(packet)?WireResult::Accepted:WireResult::Rejected;
}
bool NetplayRuntime::BuildInputWire(std::uint8_t peer,std::uint32_t frame,std::uint32_t sequence,
                                    std::uint32_t ack,std::vector<std::uint8_t>& out)const {
    if(ReadOnly()||!CanStart()||peer>=setup_.player_count||peer==setup_.local_player||!core_.HasLocalCapture(frame))return false;
    const auto target=core_.LocalFrameForCapture(frame);
    if(target==Netplay::INVALID_FRAME)return false;
    return Netplay::EncodeInputPacket(core_.BuildInputPacket(peer,target,sequence,ack),&out);
}
}
