#pragma once
#include "game/StageWorld.hpp"

namespace THPrac::TH128 {
    struct ThpracInitial {
        std::int64_t score=0;
        int motivation=100000,perfect_freeze=30000,ice_power=10000,ice_area=3000;
    };
    struct ThpracChapter {
        unsigned stageId=0,chapter=0;
        int difficulty=0;
        bool nonNormal=true;
        ThpracInitial initial{};
        unsigned section=0,phase=0;
        bool dialogue=false;
    };

    std::optional<ThpracChapter> selection(const th128::StageWorld& world);
    bool prepare(th128::StageWorld& world, ThpracChapter selected, std::string& error);
    bool bindTerminal(th128::StageWorld& world, std::function<bool(std::string&)> validator, std::string& error);
    void resetSession();
    unsigned tools();
    bool applyTools(th128::StageWorld& world, unsigned mask, std::string& error);
}
// Actual Web ABI for the owned TH128 practice consumers; gameplay is bound in thprac_th128.cpp.
// Payload: 11 signed little-endian 32-bit words. Display score is passed as bounded scoreRaw.
#define TH128_THPRAC_WEB_ABI 1
extern "C" {
int th128_world_prepare_thprac128(const void* data,unsigned bytes);
const char* th128_world_thprac128_state();
}
#define TH128_THPRAC_REPLAY_ABI 1
extern "C" {
int th128_world_thprac_replay_begin(double seconds);
int th128_world_thprac_replay_clock(double seconds,float fps);
unsigned th128_world_thprac_replay_snapshot(unsigned timestampLow,unsigned timestampHigh,const void* name,unsigned nameBytes);
const void* th128_world_thprac_replay_data();
const char* th128_world_thprac_replay_state();
int th128_world_thprac_replay_playback_load(const void* data,unsigned bytes);
}
