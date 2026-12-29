#pragma once

#include "PreparedContent.hpp"
#include "sdl/RuntimePaths.hpp"
#include <SDL3/SDL.h>
#include <eagler/io/OutputPath.hpp>

#include <filesystem>
#include <string>
#include <string_view>

namespace th13::sdl {

struct LauncherOptions {
    std::string archive, touch_config, replay, frame_times, music_dir;
    bool no_vsync = false, no_music = false, hitbox = false, uncapped = false;

    bool flag(std::string_view arg) {
        if (arg == "--no-vsync")
            no_vsync = true;
        else if (arg == "--no-music")
            no_music = true;
        else if (arg == "--always-hitbox")
            hitbox = true;
        else if (arg == "--uncapped")
            uncapped = true;
        else
            return false;
        return true;
    }

    bool option(std::string_view arg, const char* value) {
        if (arg == "--archive")
            archive = value;
        else if (arg == "--data-dir" || arg == "--content")
            runtime_paths.assets = value;
        else if (arg == "--save-dir" || arg == "--save")
            runtime_paths.saves = value;
        else if (arg == "--font")
            runtime_paths.font = value;
        else if (arg == "--language-pack")
            runtime_paths.language = value;
        else if (arg == "--music-dir")
            music_dir = value;
        else if (arg == "--touch-config")
            touch_config = value;
        else if (arg == "--replay")
            replay = value;
        else if (arg == "--frame-times")
            frame_times = value;
        else
            return false;
        return true;
    }

    bool overwrites_input(const std::string& room = {}) const {
        using std::filesystem::u8path;
        return eagler::io::OutputAliasesInput(u8path(frame_times),
                                              {u8path(archive), u8path(touch_config), u8path(replay), u8path(room)});
    }

    bool prepare(const char* game) const {
        if (!archive.empty()) {
            std::string error;
            if (!prepared_content.load(archive, error, no_music ? std::string{} : music_dir)) {
                std::fprintf(stderr, "%s\n", error.c_str());
                return false;
            }
        }
        if (runtime_paths.saves.empty()) {
            auto* path = SDL_GetPrefPath("EaglerTouhou", game);
            if (!path) return false;
            runtime_paths.saves = path;
            SDL_free(path);
        }
        if (runtime_paths.language.empty()) runtime_paths.language = runtime_paths.asset("thcrap/th13");
        if (runtime_paths.font.empty()) {
            for (const auto* name : {"fonts/msgothic.ttc", "msgothic.ttc"}) {
                const auto path = runtime_paths.asset(name);
                if (SDL_GetPathInfo(path.c_str(), nullptr)) {
                    runtime_paths.font = path;
                    break;
                }
            }
            if (runtime_paths.font.empty()) {
                if (const char* windows = SDL_getenv("WINDIR"))
                    runtime_paths.font = std::string(windows) + "/Fonts/msgothic.ttc";
            }
        }
        std::error_code ec;
        std::filesystem::create_directories(std::filesystem::u8path(runtime_paths.save("replay")), ec);
        if (ec) std::fprintf(stderr, "Cannot open TH13 save directory: %s\n", ec.message().c_str());
        return !ec;
    }
};

}
