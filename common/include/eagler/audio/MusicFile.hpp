#pragma once
#include <cerrno>
#include <cstdio>

namespace eagler::audio {
// Only absence is optional. Empty, damaged and inaccessible files still go
// through the decoder's error path instead of silently hiding bad resources.
inline bool music_file_missing(const char* path) {
    if (auto* file = std::fopen(path, "rb")) {
        std::fclose(file);
        return false;
    }
    return errno == ENOENT;
}
}
