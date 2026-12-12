#pragma once

#include <filesystem>

namespace th11::desktop {
struct Options {
    std::filesystem::path content,save,replay,frame_times,archive,touch_config;
    unsigned stage=0;
    bool limit=false,music=true,practice=true,pace_replay=false;
    bool no_vsync=false,always_hitbox=false;
    int locale=0,demo=-1;
    bool playback()const{return demo>=0||!replay.empty();}
};
const Options& options();
int run();
void write_practice_csv(const char*);
}
