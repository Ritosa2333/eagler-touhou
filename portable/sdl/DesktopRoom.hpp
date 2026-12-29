#pragma once

#ifdef TH12_NATIVE_ROOM
#include "Platform.hpp"
#include <eagler/netplay/RoomHost.hpp>
#include <eagler/overlay/NativeRoomLink.hpp>
#include "multiplayer/ReplayArchive.hpp"
#include <SDL3/SDL_events.h>

namespace th12host {
class Game;

class DesktopRoom {
public:
    struct ReplayFrame {i32 stage=0;u32 cursor=0,score=0;bool gameplay=false;};
    bool configure(int argc,char** argv,std::string& error);
    bool generation_query()const{return query;}
    bool returned()const{return returned_to_launcher;}
    void attach_chat();
    void pump_lobby();
    bool enabled()const{return command_line;}
    bool replaying()const{return !replay_file.empty();}
    bool uncapped()const{return fast_replay&&phase==Phase::Playing;}
    bool replay_finished()const{return phase==Phase::Complete;}
    bool recording_times()const{return !timing_file.empty();}
    ReplayFrame replay_frame(const Game&)const;
    void record_frame(const ReplayFrame& before,const ReplayFrame& after,u64 began,u64 work,u64 present);
    bool write_times()const;
    void advance(Game&);
    bool key(Game&,const SDL_KeyboardEvent&);
    void close();
private:
    enum class Phase { Idle, Title, Initial, Playing, Stage, Restart, Results, Complete };
    struct FrameSample {ReplayFrame frame;u64 work,present,interval;};
    Phase phase=Phase::Idle;
    std::unique_ptr<eagler::netplay::RoomHost> lobby;
    std::array<eagler::overlay::NativeRoomLink,3> links{};
    u64 next_link_sample=0;
    bool query=false,returned_to_launcher=false;
    th12::multiplayer::SessionSetup setup;
    std::array<u32,th12::multiplayer::SessionSetup::Words> words{};
    unsigned word_count=0;
    std::string relay,viewer,replay_file,timing_file;
    th12::multiplayer::ReplayArchive replay;
    std::vector<FrameSample> frames;
    std::vector<u8> final_replay;
    u64 previous_sample=0;
    u32 traced=0,traced_hash=UINT32_MAX,trace_pumps=0,calibration_stage=UINT32_MAX,calibration_attempt=UINT32_MAX;
    bool visible=false,trace=false,trace_hashes=false,command_line=false,fast_replay=false;
    bool load_stage(Game&,unsigned);
    void return_title(Game&,const char* reason=nullptr);
};
}
#endif
