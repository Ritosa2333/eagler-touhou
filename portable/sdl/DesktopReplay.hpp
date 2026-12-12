#pragma once

#if !defined(__EMSCRIPTEN__) && !defined(TH12_MULTIPLAYER)
#include "Game.hpp"

namespace th12host {
class DesktopReplay {
public:
    bool configure(int argc,char** argv,std::string& error);
    bool enabled()const{return !file.empty();}
    bool is_uncapped()const{return uncapped;}
    bool finished()const{return complete;}
    bool tick_due(double now,bool swap_paced);
    double frame_time(double now)const{return uncapped?simulation_time:now;}
    bool advance(Game& game,const ReplayProgress& before,u64 work,u64 present,u64 began,std::string& error);
    bool write_times() const;
private:
    struct Sample {i32 stage;u32 cursor;i32 score;u64 work,present,interval;bool gameplay;};
    struct Stage {i32 number;u32 expected,seen=0;};
    std::string file,output;
    std::vector<Sample> samples;
    std::vector<Stage> route;
    std::size_t current=0;
    i32 recorded_score=0,last_score=0,recorded_final_stage=0;
    u64 previous=0,started_at=0;
    double next=-1,simulation_time=0;
    bool uncapped=false,opened=false,complete=false;
    u32 ticks=0;
};
}
#endif
