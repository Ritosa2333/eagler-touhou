#include "DesktopRoom.hpp"

#ifdef TH12_NATIVE_ROOM
#include <eagler/io/NativeRuntime.hpp>
#include <eagler/overlay/RoomChat.hpp>
#include <SDL3/SDL_timer.h>
#include "LauncherSetup.hpp"
#include <eagler/io/OutputPath.hpp>
#include "Game.hpp"
#include "RuntimeOptions.hpp"
#include "game/GameState.hpp"
#include "game/Multiplayer.hpp"
#include "game/StageFlow.hpp"
#include "multiplayer/Session.hpp"
#include <SDL3/SDL_stdinc.h>
#include <nlohmann/json.hpp>
#include <algorithm>
#include <memory>
#include <string_view>

namespace th12host {
bool DesktopRoom::configure(int argc,char** argv,std::string& error){
    eagler::io::NativeRuntime runtime;
    try{
#ifdef __ANDROID__
        runtime=eagler::io::ReadAndroidRoomRuntime("th12mp-room-runtime.json");
#else
        runtime=eagler::io::ReadDesktopNativeRuntime("th12mp",EAGLER_NATIVE_TARGET);
        if(argc==2&&std::string_view(argv[1])=="--room-generation"){
            query=true;
            if(std::puts(runtime.runtimeGeneration.c_str())<0){error="Cannot report room identity";return false;}
            return true;
        }
#endif
    }catch(const std::exception& e){error=e.what();return false;}
    std::string file,launch;
    for(int i=1;i<argc;++i){
        const std::string_view arg=argv[i];
        if(arg=="--uncapped"){command_line=true;fast_replay=true;}
#ifdef __ANDROID__
        else if(arg=="--room-json"){
            if(!launch.empty()||++i==argc||!*argv[i]){error="Invalid room launch";return false;}
            launch=argv[i];
#else
        else if(arg=="--launcher-room"){
            if(!launch.empty()){error="Repeated room launch";return false;}
            try{launch=eagler::netplay::RoomHost::ReadLaunch();}
            catch(const std::exception& e){error=e.what();return false;}
#endif
            if(launch.empty()||launch.size()>64*1024){error="Invalid room launch size";return false;}
            command_line=true;
        }
        else if(arg=="--room"||arg=="--replay"||arg=="--frame-times"){
            command_line=true;
            if(++i==argc||!*argv[i]){error="Missing value for "+std::string(arg);return false;}
            (arg=="--room"?file:arg=="--replay"?replay_file:timing_file)=argv[i];
        }else if((arg=="--data-dir"||arg=="--content"||arg=="--save-dir"||arg=="--save"||
                  arg=="--render-scale"||arg=="--touch-config"||arg=="--archive"||arg=="--language-pack"||arg=="--music-dir"||arg=="--thprac-locale")&&i+1<argc)++i;
    }
    if(!launch.empty()&&(!file.empty()||replaying())){error="Choose one room or replay";return false;}
    if(replaying()&&!file.empty()){error="Choose --room or --replay";return false;}
    if(!replaying()&&(fast_replay||recording_times())){
        error="--uncapped and --frame-times require --replay";return false;
    }
    if(replaying()){
        if(runtime.OutputAliases(std::filesystem::u8path(timing_file))){
            error="Frame-time output refers to a Runtime input";return false;
        }
        if(eagler::io::OutputAliasesInput(std::filesystem::u8path(timing_file),{std::filesystem::u8path(replay_file)})){
            error="Frame times must use a separate file from the replay";return false;
        }
        std::vector<u8> bytes;
        if(!host::read_file(replay_file,bytes,Netplay::InputReplay::MaxBytes)){
            error="Cannot read replay "+replay_file;return false;
        }
        if(!replay.Load(bytes.data(),bytes.size())){error="Invalid or incompatible th12 multiplayer replay";return false;}
        setup=replay.Setup();
        if(setup.build!=runtime.build){error="Replay build differs from installed Runtime";return false;}
        runtime_options.thprac=false;
        phase=Phase::Title;
        if(recording_times())frames.reserve(replay.FrameCount()+512);
        return true;
    }
    if(file.empty()&&launch.empty())return true;
    try{
        if(!launch.empty()){
            const eagler::netplay::CooperativeRoomLaunch room(nlohmann::json::parse(launch),"th12mp");
            setup=launcher_setup(room,runtime);
            words=th12::multiplayer::EncodeSessionSetup(setup);
            word_count=unsigned(words.size());
            relay=room.relay;
            if(room.spectator)viewer=room.client;
            lobby=std::make_unique<eagler::netplay::RoomHost>("th12mp",relay,room.client,room.run);
        }else{
            std::vector<u8> bytes;
            if(!host::read_file(file,bytes,64u*1024u)){error="Cannot read room configuration";return false;}
            const auto config=nlohmann::json::parse(bytes);
            if(config.contains("runtimeGeneration")&&config.at("runtimeGeneration")!=runtime.runtimeGeneration)
                throw std::runtime_error("Room generation differs from installed Runtime");
            const auto& raw=config.at("setup");
            if(!raw.is_array()||raw.size()>words.size())throw std::runtime_error("invalid setup words");
            word_count=unsigned(raw.size());
            for(unsigned n=0;n<word_count;++n){
                if(!raw[n].is_number_unsigned()||raw[n].get<u64>()>UINT32_MAX)throw std::runtime_error("invalid setup word");
                words[n]=raw[n].get<u32>();
            }
            if(!th12::multiplayer::DecodeSessionSetup(setup,words.data(),word_count))throw std::runtime_error("invalid session setup");
            if(setup.build!=runtime.build)throw std::runtime_error("Room build differs from installed Runtime");
            relay=config.at("relay").get<std::string>();
            viewer=config.value("spectator",std::string{});
            if(!viewer.empty()&&(viewer.size()<8||viewer.size()>64||
                viewer.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-")!=std::string::npos))
                throw std::runtime_error("invalid spectator identity");
            if(relay.empty())throw std::runtime_error("missing relay URL");
            visible=config.value("localPlayerVisible",false);
        }
    }catch(const std::exception& e){error="Invalid room configuration: "+std::string(e.what());return false;}
    runtime_options.thprac=false;
    phase=Phase::Title;
    const char* trace_mode=SDL_getenv("TH12_TEST_ROOM_TRACE");
    trace=trace_mode!=nullptr;
    trace_hashes=trace_mode&&std::string_view(trace_mode)=="hash";
    return true;
}

bool DesktopRoom::load_stage(Game& game,unsigned stage){
    const auto own=setup.selections[setup.local_player],story=setup.selections[0];
    return game.multiplayer_stage(stage,own/2,own%2,setup.difficulty,story/2,story%2);
}

void DesktopRoom::return_title(Game& game,const char* reason){
    if(replaying()){
        const std::string message=reason&&*reason?reason:"Replay ended before its recorded frame";
        game.error=message;
        return;
    }
    if(reason&&*reason)host::log("room disconnected: %s",reason);
    close();
    game.error.clear();
    game.multiplayer_room();
    if(trace)host::log("TH12_ROOM_RETURN");
}

void DesktopRoom::attach_chat(){
    if(!lobby)return;
    auto& transport=th12::multiplayer::session.network.Transport();
    eagler::overlay::AttachNativeRoomChat(*lobby,host::paths().font_file("unifont.otf"),
        eagler::overlay::RoomChatLayout::Cooperative,&transport.Routes());
}

void DesktopRoom::pump_lobby(){
    if(!lobby)return;
    auto& network=th12::multiplayer::session.network;
    lobby->Pump(phase==Phase::Playing&&network.CanStart());
    // A replacement route can close the start gate while the room still waits.
    eagler::overlay::SetWaitingForPeer(phase==Phase::Playing&&network.WaitingForConfirmedInput());
    const auto now=SDL_GetTicks();
    if(phase!=Phase::Playing||!viewer.empty()||now<next_link_sample)return;
    next_link_sample=now+500;
    for(u8 peer=0;peer<setup.player_count;++peer){
        if(peer==setup.local_player)continue;
        const auto link=network.Transport().LinkStatus(peer);
        eagler::overlay::SetRoomPeerLink(peer,links[peer].Observe(link),link.lossPermille);
    }
}

void DesktopRoom::close(){
    if(lobby){
        eagler::overlay::DetachRoomChat();
        lobby->Finish();
        lobby.reset();
        returned_to_launcher=true;
    }
    if(phase==Phase::Idle)return;
    th12::multiplayer::session.stop();
    final_replay.clear();
    phase=Phase::Idle;
}

void DesktopRoom::advance(Game& game){
    using th12::multiplayer::session;
    auto& network=session.network;
    if(phase==Phase::Idle||phase==Phase::Complete)return;
    pump_lobby();
    if(lobby&&eagler::overlay::TakeRoomReturnRequest()){return_title(game);return;}
    if(!game.error.empty()){return_title(game,game.error.c_str());return;}
    if(phase==Phase::Title){
        if(!game.multiplayer_ready())return;
        if(!load_stage(game,setup.initial_stage())){return_title(game,"Cannot open starting stage");return;}
        phase=Phase::Initial;
        return;
    }
    if(phase==Phase::Initial){
        if(!game.multiplayer_ready())return;
        if(replaying()){
            if(!session.loadReplay(std::move(replay))){return_title(game,session.error());return;}
        }else{
            const bool configured=session.configure(words.data(),word_count);
            const bool connected=configured&&(viewer.empty()?network.Connect(relay.c_str(),lobby!=nullptr):
                network.ConnectSpectator(relay.c_str(),viewer.c_str()));
            if(!connected||!session.start()){return_title(game,session.error());return;}
        }
        game.multiplayer_start(replaying()||!viewer.empty(),viewer.empty()?int(setup.local_player):-1,visible);
        phase=Phase::Playing;
        return;
    }
    if(!session.pump()){return_title(game,session.error());return;}
    if(trace&&!replaying()&&!network.ReadOnly()){
        const auto* status=network.CalibrationStatus();
        if(status[1]!=calibration_stage||status[30]!=calibration_attempt){
            calibration_stage=status[1];calibration_attempt=status[30];
            host::log("TH12_ROOM_CALIBRATION %u %u %u %u",status[1],status[2],status[3],status[30]);
        }
        if(!network.NextFrame()&&trace_pumps++%60==0){
            const auto* state=network.Status();
            host::log("TH12_ROOM_STARTUP %u %u %u %u %u %u %u %u %u %u",state[2],
                state[15],state[16],state[18],state[19],state[21],status[1],status[2],status[3],status[30]);
        }
    }
    // The command-line room has no timing retry UI.
    if(!replaying()&&!network.ReadOnly()&&!network.CanStart()&&
       network.CalibrationStatus()[1]==unsigned(Netplay::AdonisStartup::Stage::Unavailable)+1){
        return_title(game,"Network timing measurement could not complete. Return to the lobby and retry.");
        return;
    }
    if(phase==Phase::Results){
        if(!game.multiplayer_active()&&!network.SpectatorUploadPending()){
            close();
            if(trace)host::log("TH12_ROOM_RETURN");
        }
        return;
    }
    if(phase==Phase::Stage||phase==Phase::Restart){
        if(!game.multiplayer_ready())return;
        const bool restart=phase==Phase::Restart;
        if(!(restart?session.restart():session.stageLoaded())){return_title(game,session.error());return;}
        if(restart){traced=0;game.multiplayer_clock_reset();}
        phase=Phase::Playing;
    }
    const auto frontier=network.NextFrame();
    if(replaying()&&frontier==session.replayFrames()){
        const auto score=u32(th12::score),recorded=session.replayScore();
        host::log("TH12_REPLAY_FINISHED %u %llu %llu",frontier,
            static_cast<unsigned long long>(score)*10,static_cast<unsigned long long>(recorded)*10);
        if(score!=recorded){return_title(game,"Multiplayer replay final score differs from the recording");return;}
        phase=Phase::Complete;
        return;
    }
    if(session.stageNeeded()){
        const auto stage=session.nextStage();
        if(!session.beginStageLoad()||!load_stage(game,stage)){return_title(game,"Cannot load the next multiplayer stage");return;}
        phase=Phase::Stage;
        return;
    }
    if(trace&&frontier>=traced+60){
        traced=frontier;
        host::log("TH12_ROOM_FRAME %u %d",frontier,int(network.Spectator()));
        if(!network.Spectator())host::log("TH12_ROOM_COMMITTED %u",session.committed());
    }
    if(trace_hashes&&frontier&&frontier!=traced_hash){
        traced_hash=frontier;
        host::log("TH12_ROOM_HASH %u %u %d %u",frontier,
            th12::multiplayer::canonicalHash(),th12::stageNumber,u32(th12::score));
    }
    if(network.Spectator()&&!network.Retired()){
        if(final_replay.empty())network.Transport().TakeSpectatorReplay(final_replay);
        const auto& playback=network.StagePlayback();
        if(!final_replay.empty()&&playback.History().Ended()&&!playback.Paused()&&!playback.Seeking()&&
            playback.Position()>=playback.History().Received()){
            if(!session.completeSpectator(final_replay.data(),final_replay.size())){return_title(game,"Invalid final spectator replay");return;}
            final_replay.clear();
        }
    }
    if(!network.Retired())return;
    if(!network.ReadOnly()&&th12::multiplayer::restartRequested){
        if(!load_stage(game,setup.initial_stage())){return_title(game,"Cannot reload the starting stage");return;}
        phase=Phase::Restart;
    }else if(!network.ReadOnly()&&th12::multiplayer::returnRequested){
        if(!network.SpectatorUploadPending())return_title(game);
    }else{
        const bool save_only=!network.ReadOnly()&&th12::multiplayer::saveRequested;
        game.multiplayer_finish(save_only);
        phase=Phase::Results;
        if(trace)host::log("TH12_ROOM_RESULTS %u %d %d",frontier,int(network.Spectator()),int(save_only));
    }
}

DesktopRoom::ReplayFrame DesktopRoom::replay_frame(const Game& game)const{
    const auto& network=th12::multiplayer::session.network;
    if(!network.Playback())return {};
    return {th12::stageNumber,network.NextFrame(),u32(th12::score),
        game.multiplayer_ready()&&!th12::multiplayer::paused&&!th12::dialogue&&
        th12::fullGameFlow.status==th12::FullGameStatus::Playing};
}

void DesktopRoom::record_frame(const ReplayFrame& before,const ReplayFrame& after,u64 began,u64 work,u64 present){
    auto sample=after;
    sample.gameplay=before.gameplay&&after.gameplay&&before.stage==after.stage&&before.cursor<after.cursor;
    frames.push_back({sample,work,present,previous_sample?began-previous_sample:0});
    previous_sample=began;
}

bool DesktopRoom::write_times()const{
    if(!recording_times())return true;
    if(eagler::io::OutputAliasesInput(std::filesystem::u8path(timing_file),{std::filesystem::u8path(replay_file)}))return false;
    std::unique_ptr<FILE,decltype(&std::fclose)> output(host::open_file(timing_file,"wb"),std::fclose);
    if(!output)return false;
    std::fputs("stage,replay_frame,work_ns,present_ns,active_gameplay,interval_ns,score_stored\n",output.get());
    for(const auto& sample:frames){
        const auto& frame=sample.frame;
        std::fprintf(output.get(),"%d,%u,%llu,%llu,%d,%llu,%u\n",frame.stage,frame.cursor,
            static_cast<unsigned long long>(sample.work),static_cast<unsigned long long>(sample.present),
            int(frame.gameplay),static_cast<unsigned long long>(sample.interval),frame.score);
    }
    const bool written=std::ferror(output.get())==0;
    const bool closed=std::fclose(output.release())==0;
    return written&&closed;
}

bool DesktopRoom::key(Game& game,const SDL_KeyboardEvent& event){
    auto& network=th12::multiplayer::session.network;
    if(!network.Spectator()||network.Retired()||event.type!=SDL_EVENT_KEY_DOWN||event.repeat)return false;
    if(event.scancode==SDL_SCANCODE_ESCAPE){return_title(game);return true;}
    const auto& playback=network.StagePlayback();
    const auto run=Netplay::SpectatorStageView::Run(playback);
    if(event.scancode==SDL_SCANCODE_SPACE)network.SpectatorPlaybackControl(run.c_str(),playback.Paused()?"play":"pause",0);
    else if(event.scancode==SDL_SCANCODE_END)network.SpectatorPlaybackControl(run.c_str(),"live",0);
    else if(event.scancode==SDL_SCANCODE_LEFT||event.scancode==SDL_SCANCODE_RIGHT){
        const auto pos=playback.Position();
        const auto target=event.scancode==SDL_SCANCODE_LEFT?pos-std::min(pos,300u):std::min(playback.Edge(),pos+300u);
        network.SpectatorPlaybackControl(run.c_str(),"seek",target);
    }else return false;
    return true;
}
}
#endif
