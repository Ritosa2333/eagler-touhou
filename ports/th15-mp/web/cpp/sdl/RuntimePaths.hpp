#pragma once
#ifndef __EMSCRIPTEN__
#include <eagler/overlay/RoomFont.hpp>
#endif
#include <SDL3/SDL_filesystem.h>
#include <string>
#include <string_view>

namespace th15::sdl {
namespace paths {
#ifndef __EMSCRIPTEN__
inline std::string assets;
inline std::string saves;
inline std::string supplied_archive;
inline std::string mapping;
inline std::string gothic;
inline std::string unifont;
inline std::string language;
inline std::string music;
#endif

inline std::string asset(std::string_view file) {
#ifdef __EMSCRIPTEN__
    return "/" + std::string(file);
#else
    if(file=="music"&&!music.empty())return music;
    if (file == "unifont.otf") {
        static eagler::overlay::RoomFont font;
        return font.Resolve(unifont, assets + "/unifont.otf");
    }
    constexpr std::string_view overlay = "thcrap/th15/";
    if (!language.empty() && file.substr(0, overlay.size()) == overlay)
        return language + "/" + std::string(file.substr(overlay.size()));
    return assets + "/" + std::string(file);
#endif
}

inline std::string save(std::string_view file = {}) {
#ifdef __EMSCRIPTEN__
    const std::string root = "/save";
#else
    const auto& root = saves;
#endif
    return file.empty() ? root : root + "/" + std::string(file);
}

inline std::string archive() {
#ifdef __EMSCRIPTEN__
    return "/th15.dat";
#else
    if(!supplied_archive.empty())return supplied_archive;
    auto data = asset("th15.data");
    return SDL_GetPathInfo(data.c_str(), nullptr) ? data : asset("th15.dat");
#endif
}
}
}
