#include "Host.hpp"
#include <eagler/netplay/LauncherRoom.hpp>
#include "../web/cpp/multiplayer/SessionSetup.hpp"

namespace th11::desktop {
eagler::netplay::LauncherRoom parse_launcher_room(std::string_view line,const eagler::io::NativeRuntime& installed){
    using Setup=multiplayer::SessionSetup;
    return eagler::netplay::ParseLauncherRoom<Setup>(line,installed,"th11mp",
        [](Setup& setup,const auto&){setup.version=Setup::Version;});
}
}
