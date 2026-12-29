#pragma once

#include <cstdio>
#include <string>
#ifdef _WIN32
#include <filesystem>
#endif

namespace th13::sdl {
struct RuntimePaths {
    std::string assets = "/assets";
    std::string saves;
    std::string font;
#ifdef TH13_PREPARED_CONTENT
    std::string language;
#else
    std::string language = "/thcrap/th13";
#endif

    std::string asset(const std::string& name) const { return assets + "/" + name; }
    std::string save(const std::string& name) const { return saves.empty() ? name : saves + "/" + name; }
};

inline RuntimePaths runtime_paths;

inline std::FILE* open_runtime_file(const std::string& path, const char* mode) {
#ifdef _WIN32
    const std::string flags(mode);
    return _wfopen(std::filesystem::u8path(path).c_str(), std::wstring(flags.begin(), flags.end()).c_str());
#else
    return std::fopen(path.c_str(), mode);
#endif
}
}
