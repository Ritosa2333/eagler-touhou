#pragma once

#include <cstdint>
#include <string>
#include <string_view>
#include <vector>

namespace eagler::netplay {
struct LauncherRoom {
    std::vector<std::uint32_t> setup;
    std::string relay, spectator, client, code;
    std::uint32_t serial = 0, spectator_count = 0, player_count = 0, seat = 0;
};
}
