#pragma once

#include <filesystem>

namespace th11::desktop {
inline std::string utf8(const std::filesystem::path& path){
    const auto bytes=path.u8string();
    return {bytes.begin(),bytes.end()};
}
struct Options {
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
}
