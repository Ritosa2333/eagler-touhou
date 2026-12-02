#pragma once

#include <array>
#include <cstdint>
#include <filesystem>
#include <string>
#include <vector>

namespace th11::desktop {
struct Options {
    std::filesystem::path content,save,replay,room,frame_times;
    std::array<std::uint32_t,4> build{};
    bool limit=false,music=true,uncapped=false;
};
struct Room {
    std::vector<std::uint32_t> setup;
    std::string relay,spectator;
};
const Options& options();
Room load_room();
int run();
}
