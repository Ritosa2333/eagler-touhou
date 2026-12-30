#pragma once
#ifndef __EMSCRIPTEN__
#include <eagler/overlay/RoomFont.hpp>
#endif
#include <SDL3/SDL_filesystem.h>
#include <string>
#include <string_view>

namespace th17::sdl {
namespace paths {
#ifndef __EMSCRIPTEN__
inline std::string assets;
inline std::string saves;
inline std::string supplied_archive;
inline std::string music;
inline std::string language;
inline std::string mapping;
inline std::string gothic;
inline std::string unifont;
#endif

inline std::string asset(std::string_view file) {
#ifdef __EMSCRIPTEN__
    return "/" + std::string(file);
#else
    if (file == "music" && !music.empty()) return music;
    if (file == "unifont.otf") {
        static eagler::overlay::RoomFont font;
        return font.Resolve(unifont, assets + "/unifont.otf");
    }
    constexpr std::string_view overlay = "thcrap/th17/";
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

inline const char* gothic_font() {
#ifdef __EMSCRIPTEN__
    return "/msgothic.ttc";
#else
    return gothic.c_str();
#endif
}

inline std::string archive() {
#ifdef __EMSCRIPTEN__
    return "/th17.dat";
#else
    if (!supplied_archive.empty()) return supplied_archive;
    auto data = asset("th17.data");
    return SDL_GetPathInfo(data.c_str(), nullptr) ? data : asset("th17.dat");
#endif
}
}
}
