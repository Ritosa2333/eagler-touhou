#pragma once
#include <eagler/netplay/LauncherRoom.hpp>
#include "../web/cpp/multiplayer/SessionSetup.hpp"

namespace th15::desktop {
inline eagler::netplay::LauncherRoom parse_launcher_room(std::string_view line,const eagler::io::NativeRuntime& installed){
    using Setup=multiplayer::SessionSetup;
    return eagler::netplay::ParseLauncherRoom<Setup>(line,installed,"th15mp",
        [](Setup& setup,const auto& room){
            if(room.contains("chapterThreshold")){
                setup.chapter_threshold=eagler::netplay::launcher_detail::word(room.at("chapterThreshold"));
                if(!setup.chapter_threshold)throw std::runtime_error("Invalid chapter threshold");
            }
        });
}
}
