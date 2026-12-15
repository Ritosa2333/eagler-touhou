#pragma once

#include <array>
#include <cstdint>
#include <filesystem>
#include <string>
#include <string_view>
#include <eagler/netplay/LauncherRoom.hpp>

namespace eagler::io { struct NativeRuntime; }

namespace th11::desktop {
struct Options {
    std::filesystem::path content,save,archive,language,music_dir,replay,room,frame_times;
    std::array<std::uint32_t,4> build{};
    bool no_vsync=false,logic_only=false,always_hitbox=false,limit=false,music=true,uncapped=false;
};
using Room=eagler::netplay::LauncherRoom;
const Options& options();
Room load_room();
Room parse_launcher_room(std::string_view line,const eagler::io::NativeRuntime& installed);
int run(const Room* launch);
}
