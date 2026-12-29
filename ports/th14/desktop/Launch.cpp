#include "Launch.hpp"

#include <eagler/io/OutputPath.hpp>
#include <SDL3/SDL.h>
#include <charconv>
#include <cstdio>
#include <filesystem>
#include <memory>

namespace th11::desktop {

bool Paths::prepare_save(bool multiplayer) {
    if (saves.empty()) {
        std::unique_ptr<char, decltype(&SDL_free)> pref(
            SDL_GetPrefPath("EaglerTouhou", multiplayer ? "th14-mp" : "th14"), SDL_free);
        if (pref) saves = pref.get();
    }
    return !saves.empty() && SDL_CreateDirectory(saves.c_str());
}

bool Options::valid_output() const {
    if (frame_times.empty()) return true;
    using std::filesystem::u8path;
    return !eagler::io::OutputAliasesInput(u8path(frame_times), {
        u8path(replay), u8path(room), u8path(paths.asset("th14.dat")), u8path(paths.asset("th14.data")),
        u8path(paths.font), u8path(paths.asset("msgothic.ttc")), u8path(paths.asset("unifont.otf")),
        u8path(paths.asset("fonts/codepages.bin")), u8path(paths.asset("fonts/cp932.bin"))});
}

bool Options::parse(int argc, char** argv, bool multiplayer) {
    bool installed = false;
    for (int i = 1; i < argc; ++i) {
        const std::string_view arg(argv[i]);
        if (arg == "--uncapped") { uncapped = true; continue; }
        if (arg == "--no-music") { no_music = true; continue; }
        if (multiplayer && arg == "--launcher-room" && !launcher_room) {
            launcher_room = true;
            continue;
        }
        if (++i == argc || !*argv[i]) return false;
        if (arg == "--data-dir" || arg == "--content") {
            paths.assets = argv[i];
            installed = arg == "--content";
        } else if (arg == "--save-dir" || arg == "--save") paths.saves = argv[i];
        else if (arg == "--archive") paths.archive = argv[i];
        else if (arg == "--music-dir") paths.music = argv[i];
        else if (arg == "--language-pack") paths.language = argv[i];
        else if (arg == "--font") paths.font = argv[i];
        else if (arg == "--replay") replay = argv[i];
        else if (multiplayer && arg == "--room") room = argv[i];
        else if (arg == "--frame-times") frame_times = argv[i];
        else if (arg == "--stage") {
            const std::string_view value(argv[i]);
            const auto end = value.data() + value.size();
            const auto result = std::from_chars(value.data(), end, stage);
            if (result.ec != std::errc{} || result.ptr != end || stage < 1 || stage > 7) return false;
        } else return false;
    }
    if (launcher_room && (!room.empty() || !replay.empty())) return false;
    if (!room.empty() && stage) return false;
    if (replay.empty() && (uncapped || stage || (!multiplayer && !frame_times.empty()))) return false;
    if (paths.assets.empty()) {
        if (const auto* base = SDL_GetBasePath()) paths.assets = std::string(base) + "assets";
    }
    if (paths.font.empty()) {
        if (installed) paths.font = paths.asset("fonts/msgothic.ttc");
        else if (const char* windows = SDL_getenv("WINDIR")) paths.font = std::string(windows) + "/Fonts/msgothic.ttc";
    }
    if (installed && paths.music.empty()) no_music = true;
    if (!valid_output()) {
        std::fputs("Frame-time output refers to an input file\n", stderr);
        return false;
    }
    // Validate a launcher room and its Runtime generation before touching saves.
    return !paths.assets.empty() && (launcher_room || paths.prepare_save(multiplayer));
}

}  // namespace th11::desktop
