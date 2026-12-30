#pragma once

#include <SDL3/SDL.h>
#include <eagler/presentation/SdlLinkedGles.hpp>
#include <filesystem>
#include <string>
#include <string_view>

namespace eagler::io {

// The callback API supplies one launch per process. Keep paths in UTF-8 for
// SDL, including on Windows where path::string() uses the active code page.
struct SdlCallbackLaunch {
    std::string archive, content, save, music, language, touch;
    bool noMusic = false, noVsync = false, hitbox = false, limit60 = false;
    bool launcherRoom = false, generation = false;
    const char* roomJson = nullptr;

    static std::string Path(const std::filesystem::path& value) {
        const auto text = value.generic_u8string();
        return {text.begin(), text.end()};
    }

    // A language-scoped launcher passes the parent in --save. Without
    // --save-language the caller has already selected the final directory.
    enum class SaveScope { Direct, Language };

    bool Parse(int argc, char** argv, SaveScope scope = SaveScope::Direct) {
        std::string_view saveLanguage;
        for (int i = 1; i < argc; ++i) {
            const std::string_view key(argv[i]);
            if (key == "--no-music") noMusic = true;
            else if (key == "--no-vsync") noVsync = true;
            else if (key == "--always-hitbox") hitbox = true;
            else if (key == "--limit-presentation-to-60") limit60 = true;
            else if (key == "--launcher-room") launcherRoom = true;
            else if (key == "--room-generation") generation = true;
            else if (scope == SaveScope::Language && key == "--save-language") {
                if (++i == argc || !saveLanguage.empty()) return false;
                saveLanguage = argv[i];
                if (saveLanguage != "jp" && saveLanguage != "chs") return false;
            } else if (key == "--room-json") {
                if (++i == argc || roomJson || !*argv[i]) return false;
                roomJson = argv[i];
            } else {
                auto* option = key == "--archive" ? &archive : key == "--content" ? &content :
                    key == "--save" ? &save : key == "--touch-config" ? &touch :
                    key == "--music-dir" ? &music : key == "--language-pack" ? &language : nullptr;
                if (!option) {
#ifdef TH_DEV_TOOLS
                    if (key != "--replay") continue;
#endif
                    return false;
                }
                if (++i == argc || !option->empty() || !*argv[i]) return false;
                std::error_code error;
                const auto path = std::filesystem::absolute(std::filesystem::u8path(argv[i]), error);
                if (error) return false;
                *option = Path(path);
                if (option != &archive && option != &touch && option->back() != '/') *option += '/';
            }
        }
        if (generation) return argc == 2;
        if (archive.empty() || save.empty() || content.empty() || (launcherRoom && roomJson)) return false;
        if (!saveLanguage.empty()) save.append(saveLanguage).push_back('/');
        return presentation::SelectLinkedGlesDriver();
    }

    std::string Resource(std::string_view name) const {
        if (name == "msgothic.ttc") return content + "fonts/" + std::string(name);
        if (name.substr(0,4) == "bgm/" || name.substr(0,8) == "bgm-ogg/" || name == "thbgm.dat") {
            if (noMusic || music.empty()) return {};
            return music + std::string(name.substr(name.find_last_of("/\\") + 1));
        }
        return content + std::string(name);
    }
};

inline SdlCallbackLaunch callbackLaunch;

}
