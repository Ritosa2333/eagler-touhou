#pragma once

#include "harness/test_paths.hpp"

namespace th13test {
inline constexpr const char* replay_samples[] = {
    "games/replays/th13_01.rpy",     "games/replays/th13_udMy25.rpy", "games/replays/th13_udN01.rpy",
    "games/replays/th13_udPn16.rpy", "games/replays/th13_udSr01.rpy", "games/replays/th13_udWi11.rpy",
    "games/th13/replay/th13_01.rpy", "games/th13/replay/th13_udSr01.rpy",
};

inline bool read_replay(const char* path, std::vector<th13::u8>& bytes) {
    const char* root = std::getenv("TH13_NATIVE_REPO_ROOT");
    return read_file(root && *root ? std::string(root) + "/" + path : path, bytes);
}

inline std::vector<th13::u8> pattern_bytes(size_t size, th13::u32 seed) {
    std::vector<th13::u8> bytes(size);
    for (auto& byte : bytes) {
        seed = seed * 0x343FD + 0x269EC3;
        byte = th13::u8(seed >> 16);
    }
    return bytes;
}
}
