#pragma once
#include "InputFrame.hpp"
#include <eagler/netplay/SpectatorStagePublisher.hpp>
#include <eagler/netplay/SpectatorStagePlayback.hpp>
#include <eagler/netplay/SpectatorStageView.hpp>
#include <eagler/netplay/BrowserPeerTransport.hpp>
#include <eagler/netplay/NetplaySession.hpp>
#include <emscripten.h>

EM_JS(int,thkkd_spectator_restore,(const unsigned char* bytes,unsigned size,unsigned frame),{
    return Module.thkkdSpectator.restore(HEAPU8.slice(bytes,bytes+size),frame)?1:0;
});
EM_JS(int,thkkd_spectator_tick,(const unsigned* values,unsigned count,unsigned frame,unsigned seeking),{
    return Module.thkkdSpectator.tick(Array.from(HEAPU32.subarray(values>>>2,(values>>>2)+count*3)),frame,!!seeking)?1:0;
});

namespace kaikeidou::multiplayer {
class SpectatorBridge {
    using Playback=Netplay::SpectatorStagePlayback;
    Netplay::BrowserPeerTransport& wire_;
    Netplay::SessionConfig expected_;
    Netplay::SpectatorStagePublisher publisher_;
    Playback playback_{Playback::RestoreMode::Run,Netplay::SpectatorStageHistory::FullRunMaxFrames};
    Netplay::SpectatorStageView view_;
    std::vector<std::uint8_t> initializer_,incoming_,exported_;
    std::string header_,error_;
    bool publishing_=false,viewer_=false,ended_=false,reconnecting_=false,was_paused_=false,was_live_=true,interrupted_=false;
    unsigned previous_position_=0,reconnects_=0,recorded_=0;
    std::uint64_t deadline_=0;
    bool send(const std::vector<std::uint8_t>& packet){return wire_.SendSpectator(packet.data(),packet.size());}
    bool require(bool okay,const char* text){if(!okay)error_=text;return okay;}
public:
    explicit SpectatorBridge(Netplay::BrowserPeerTransport& wire):wire_(wire){}
    void Clear(){publisher_={};playback_.Clear();view_.Clear();initializer_.clear();incoming_.clear();exported_.clear();header_.clear();error_.clear();publishing_=viewer_=ended_=reconnecting_=interrupted_=false;recorded_=reconnects_=previous_position_=0;deadline_=0;was_paused_=false;was_live_=true;expected_={};}
    bool BeginPublisher(const Netplay::SessionConfig& config,const std::uint8_t* data,unsigned size){
        if(!require(size&&size<=Netplay::SpectatorStageMaxStateBytes&&config.localPlayer==0,"旁观发布开局参数无效"))return false;
        expected_=config;initializer_.assign(data,data+size);if(!require(publisher_.Reset('K',config.playerCount,config.sessionId,config.gameplayAbi),"旁观发布参数无效"))return false;
        wire_.BeginSpectatorSession(config.sessionId,config.seed);publishing_=true;return true;
    }
    bool Record(unsigned frame,unsigned stage,unsigned boss,const std::array<Netplay::FrameInput,3>& values){
        if(!publishing_||!error_.empty())return false;
        Netplay::SpectatorStagePublisher::Frame record;record.frame=frame;record.stage=stage;record.inputs=values;record.hasInputs=true;record.bossSlots=std::uint8_t(boss);
        const auto need=publisher_.NeedsCheckpoint(frame,stage);
        if(need==Netplay::SpectatorStagePublisher::CheckpointRequirement::Required){record.schema=1;record.initializer=initializer_;}
        if(frame!=recorded_||!publisher_.Record(std::move(record))){error_="旁观发布缓冲未能保留完整确认前缀";wire_.StopSpectators();return false;}++recorded_;return true;
    }
    void Publish(unsigned confirmed,unsigned simulated){
        if(!publishing_||ended_||!recorded_||!error_.empty()||confirmed==Netplay::INVALID_FRAME)return;
        if(wire_.SpectatorState()<0){error_="旁观发布通道已关闭";return;}
        Netplay::SpectatorStagePublisher::PublishFailure failure;
        if(!publisher_.Publish(std::min(confirmed,recorded_-1),simulated,[](auto,auto&){return false;},[&](const auto& packet){return send(packet);},&failure)&&!Netplay::SpectatorStagePublisher::Retryable(failure)){
            error_=Netplay::SpectatorStagePublisher::FailureName(failure);wire_.StopSpectators();
        }
    }
    bool Finish(unsigned frame){if(!publishing_||ended_)return ended_;if(!publisher_.Finish(frame,[&](const auto& packet){return send(packet);}))return false;ended_=true;wire_.StopSpectators(true);return true;}
    bool BeginViewer(const char* url,const char* id,const Netplay::SessionConfig& config){
        expected_=config;viewer_=true;return require(wire_.ConnectSpectator(url,id,config.playerCount,true),"旁观通道创建失败");
    }
    bool Pump(std::uint64_t now){
        std::uint64_t session;std::uint32_t seed;
        if(wire_.TakeSpectatorSession(&session,&seed)){
            if(!require(session==expected_.sessionId&&seed==expected_.seed,"旁观会话与房间参数不同"))return false;
            if(playback_.Ready()){reconnecting_=true;was_paused_=playback_.Paused();was_live_=playback_.Following();previous_position_=playback_.Position();++reconnects_;}
            playback_.Clear();header_.clear();
            deadline_=now+45000;
        }
        if(!deadline_&&!playback_.Ready())deadline_=now+45000;
        for(unsigned n=0;n<8192&&wire_.Poll(&incoming_);++n){
            if(Netplay::IsSpectatorStageEvent(incoming_.data(),incoming_.size())){
                Netplay::SpectatorStageEvent event;if(!require(Netplay::DecodeSpectatorStageEvent(incoming_.data(),incoming_.size(),&event),"旁观事件格式无效"))return false;
                if(!require(event.game=='K'&&event.sessionId==expected_.sessionId&&event.playerCount==expected_.playerCount,"旁观事件身份无效"))return false;
                if(event.kind==Netplay::SpectatorEventKind::Checkpoint){if(!require(event.schema==1,"旁观开局版本无效"))return false;if(playback_.History().Segments().empty()&&!require(event.frame==0,"旁观缺少开局输入根"))return false;}
                if(!require(playback_.Receive(event),"旁观事件顺序无效"))return false;
                if(event.kind==Netplay::SpectatorEventKind::Bootstrap){
                    if(reconnecting_&&was_paused_){playback_.Control(Playback::Action::Pause);playback_.Control(Playback::Action::Seek,std::min(previous_position_,playback_.Edge()));}
                    else playback_.Control(reconnecting_&&!was_live_?Playback::Action::Seek:Playback::Action::Live,std::min(previous_position_,playback_.Edge()));
                    reconnecting_=false;
                }
                if(!playback_.Ready())deadline_=now+15000;
            }else{
                Netplay::SpectatorFramePacket packet;if(!require(Netplay::DecodeSpectatorFramePacket(incoming_.data(),incoming_.size(),&packet),"旁观输入格式无效"))return false;
                for(unsigned i=0;i<packet.playerCount;++i)if(!require(valid_input(packet.inputs[i]),"旁观席位输入无效"))return false;
                if(!require(playback_.Receive(packet),"旁观输入缺帧或重复"))return false;
                if(!playback_.Ready())deadline_=now+15000;
            }
        }
        if(playback_.Ready())deadline_=0;
        if(!playback_.History().Ended()&&wire_.Failed()){
            if(!require(playback_.Ready(),wire_.LastError().c_str()))return false;
            const auto& history=playback_.History();auto end=history.Segments().back().checkpoint;
            end.kind=Netplay::SpectatorEventKind::End;end.frame=history.Received();end.serial=history.Serial()+1;end.state.clear();
            if(!require(playback_.Receive(end),"旁观中断前缀封闭失败"))return false;interrupted_=true;error_=wire_.LastError();
        }
        if(deadline_&&now>=deadline_){error_="旁观输入流等待超时；玩家对局不受影响";return false;}
        return true;
    }
    bool Step(unsigned budget){
        const auto deadline=emscripten_get_now()+6;
        return require(playback_.Step([](const auto& checkpoint){return thkkd_spectator_restore(checkpoint.state.data(),unsigned(checkpoint.state.size()),checkpoint.frame)!=0;},
            [](const auto& packet,bool seeking){std::array<unsigned,9> held{};for(unsigned i=0;i<packet.playerCount;++i)pack_input(packet.inputs[i],held.data()+i*3);return thkkd_spectator_tick(held.data(),packet.playerCount,packet.frame,seeking)!=0;},
            [&]{return emscripten_get_now()>=deadline;},std::min(budget,4096u)),"旁观回放执行失败");
    }
    const char* State(){return view_.State(playback_,[](unsigned stage){return stage==6?"EX":stage<6?std::array<const char*,6>{{"一面","二面","三面","四面","五面","六面"}}[stage]:"重开";});}
    bool Control(const char* run,const char* action,unsigned frame){return view_.Control(playback_,run,action,frame);}
    std::array<unsigned,14> Status()const{return {{unsigned(playback_.Ready()),unsigned(playback_.Initialized()),playback_.Position(),playback_.History().Received(),playback_.Edge(),unsigned(playback_.History().Ended()),unsigned(playback_.Seeking()),unsigned(playback_.Paused()),unsigned(playback_.Following()),publisher_.Published(),unsigned(!error_.empty()),reconnects_,playback_.History().Segments().empty()?0:playback_.History().Segments().front().checkpoint.gameplayAbi,unsigned(interrupted_)}};}
    const char* Header(){if(playback_.History().Segments().empty())return nullptr;const auto& bytes=playback_.History().Segments().front().checkpoint.state;header_.assign(bytes.begin(),bytes.end());return header_.c_str();}
    unsigned Export(){exported_.clear();for(const auto& segment:playback_.History().Segments())for(const auto& packet:segment.inputs)for(unsigned i=0;i<packet.playerCount;++i){std::array<std::uint32_t,3> packed;pack_input(packet.inputs[i],packed.data());for(auto value:packed)for(unsigned n=0;n<4;++n)exported_.push_back(std::uint8_t(value>>(n*8)));}return unsigned(exported_.size());}
    const std::uint8_t* Exported()const{return exported_.data();}
    const char* Error()const{return error_.c_str();}
};
}
