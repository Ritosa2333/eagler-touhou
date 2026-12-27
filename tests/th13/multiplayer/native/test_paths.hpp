#pragma once

#include "game/Types.hpp"
#include <cstdlib>
#include <fstream>
#include <iterator>
#include <string>
#include <vector>

namespace th13test {
inline bool read_file(const std::string& path, std::vector<th13::u8>& bytes) {
    std::ifstream file(path, std::ios::binary);
    if (!file) return false;
    bytes.assign(std::istreambuf_iterator<char>(file), {});
    return !bytes.empty();
}

inline bool read_asset(const std::string& name, std::vector<th13::u8>& bytes) {
    const char* root = std::getenv("TH13_NATIVE_ASSET_ROOT");
    return root && *root && read_file(std::string(root) + "/" + name, bytes);
}

inline bool read_opening_replay(std::vector<th13::u8>& bytes) {
    const char* path = std::getenv("TH13_NATIVE_REPLAY");
    return path && *path && read_file(path, bytes);
}

inline void set_save_path(const char* path) {
#ifdef _WIN32
    const int result = _putenv_s("TH13_SAVE_PATH", path ? path : "");
#else
    const int result = path ? setenv("TH13_SAVE_PATH", path, 1) : unsetenv("TH13_SAVE_PATH");
#endif
    if (result) std::abort();
}
}
