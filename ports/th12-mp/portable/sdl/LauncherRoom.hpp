#pragma once
#include <eagler/netplay/LauncherRoom.hpp>
#include "multiplayer/SessionSetup.hpp"

namespace th12::desktop {
inline eagler::netplay::LauncherRoom parse_launcher_room(std::string_view line,const eagler::io::NativeRuntime& installed){
    using Setup=multiplayer::SessionSetup;
    return eagler::netplay::ParseLauncherRoom<Setup>(line,installed,"th12mp",
        [](Setup& setup,const auto&){setup.version=Setup::Version;});
}
}
