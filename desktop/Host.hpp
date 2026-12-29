#pragma once

#include <filesystem>

namespace th11::desktop {
struct Options {
    bool valid_output() const;
    std::filesystem::path content,save,archive,language,music_dir,replay,frame_times;
    std::filesystem::path touch_config;
    unsigned stage=0;
#ifdef __ANDROID__
    bool adaptive=false;
#endif
    bool no_vsync=false,logic_only=false,always_hitbox=false,limit=false,music=true,practice=true,pace_replay=false;
    int locale=0,demo=-1;
    bool playback()const{return demo>=0||!replay.empty();}
};
const Options& options();
int run();
void write_practice_csv(const char*);
}
