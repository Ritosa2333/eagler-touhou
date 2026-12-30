#pragma once

#include <string>
#include <string_view>

namespace th11::desktop {

// The standalone layout keeps all inputs in the DATA directory. The launcher
// supplies the installed program, original archive and optional assets separately.
struct Paths {
    std::string assets, saves, font, archive, music, language;

    bool prepare_save(bool multiplayer);
    std::string asset(std::string_view name) const {
        if (!archive.empty() && (name == "th14.dat" || name == "th14.data")) return archive;
        constexpr std::string_view tracks = "music/", pack = "thcrap/th14/";
        if (!music.empty() && name.substr(0, tracks.size()) == tracks)
            return music + "/" + std::string(name.substr(tracks.size()));
        if (!language.empty() && name.substr(0, pack.size()) == pack)
            return language + "/" + std::string(name.substr(pack.size()));
        return assets + "/" + std::string(name);
    }
};
inline Paths paths;

struct Options {
    std::string replay, room, frame_times;
    bool uncapped = false, no_music = false, launcher_room = false;
    unsigned stage = 0;

    bool parse(int argc, char** argv, bool multiplayer);
    bool valid_output() const;
};
}  // namespace th11::desktop

extern "C" void th11_music_enabled(unsigned on);
