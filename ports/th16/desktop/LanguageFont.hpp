#pragma once

#include "sdl/RuntimePaths.hpp"
#include <eagler/io/SdlReadFile.hpp>
#include <nlohmann/json.hpp>

namespace th16::sdl::paths {

// Match the Web shell's /fonts/thcrap.otf alias. The pack names a font
// directly inside fonts/, never an absolute path or a subdirectory.
inline std::string pack_font() {
    const auto root = language_root();
    if (!exists(root + "/runtime-language.txt")) return {};
    std::vector<std::uint8_t> data;
    if (eagler::io::ReadSdlFile((root + "/localization/options.json").c_str(), data, 1024 * 1024)) {
        const auto options = nlohmann::json::parse(data, nullptr, false);
        if (options.is_object() && options.contains("fontFile") && options["fontFile"].is_string()) {
            const auto& name = options["fontFile"].get_ref<const std::string&>();
            constexpr auto valid = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_.-";
            if (name.size() > 4 && name.size() <= 220 && name.find_first_not_of(valid) == name.npos &&
                name.find("..") == name.npos) {
                const auto ext = name.substr(name.size() - 4);
                const auto path = root + "/fonts/" + name;
                SDL_PathInfo info;
                if ((!SDL_strcasecmp(ext.c_str(), ".ttf") || !SDL_strcasecmp(ext.c_str(), ".otf")) &&
                    SDL_GetPathInfo(path.c_str(), &info) && info.type == SDL_PATHTYPE_FILE)
                    return path;
            }
        }
    }
    const auto alias = font_path("thcrap.otf");
    return alias.empty() ? font_path("unifont.otf") : alias;
}

}
