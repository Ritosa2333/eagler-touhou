#pragma once

#include <array>
#include <cstdint>
#include <filesystem>
#include <string>
#include <vector>

namespace th11::desktop {
struct Options {
    bool valid_output() const;
    std::filesystem::path content,save,archive,language,music_dir,replay,room,frame_times,touch_config;
    std::array<std::uint32_t,4> build{};
    bool no_vsync=false,logic_only=false,always_hitbox=false,limit=false,music=true,uncapped=false;
};
struct Room {
    std::vector<std::uint32_t> setup;
    std::string relay,spectator,client;
    unsigned run=0;
};
const Options& options();
Room load_room();
int run(const Room* launch);
}
