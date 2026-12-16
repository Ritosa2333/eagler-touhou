#pragma once

#include <eagler/netplay/LauncherRoom.hpp>
#include <nlohmann/json_fwd.hpp>

namespace eagler::netplay {
std::uint32_t LauncherRoomWord(const nlohmann::json& value);
LauncherRoom ParseLauncherRoom(const nlohmann::json& launch, std::string_view generation,
                               std::string_view product);
}
