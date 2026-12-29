#pragma once

#include "game/Types.hpp"
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <map>
#include <string>
#include <vector>

namespace th13test {
inline std::string evidence_sink(const char* name) {
    static const std::string directory = [] {
        const char* root = std::getenv("TH13_TEST_EVIDENCE_DIR");
        if (!root || !*root) root = std::getenv("TH13_TEST_OUTPUT");
        std::string path = root && *root ? root : "artifacts/verification/th13";
        std::filesystem::create_directories(path);
        return path;
    }();
    return directory + "/" + name;
}

inline bool read_file(const std::string& path, std::vector<th13::u8>& bytes) {
    bytes.clear();
    std::ifstream file(path, std::ios::binary | std::ios::ate);
    const std::streamsize size = file.tellg();
    if (size <= 0) return false;
    file.seekg(0);
    bytes.resize(static_cast<size_t>(size));
    if (file.read(reinterpret_cast<char*>(bytes.data()), size)) return true;
    bytes.clear();
    return false;
}

inline constexpr const char* kReferenceAssets = "artifacts/reference/raw";

inline const char* asset_root(const char* fallback = kReferenceAssets) {
    const char* root = std::getenv("TH13_NATIVE_ASSET_ROOT");
    return root && *root ? root : fallback;
}

inline bool read_asset(const std::string& name, std::vector<th13::u8>& bytes, const char* fallback = nullptr) {
    const char* root = asset_root(fallback);
    return root && *root && read_file(std::string(root) + "/" + name, bytes);
}

inline std::vector<th13::u8> reference_asset(const std::string& name) {
    std::vector<th13::u8> bytes;
    read_asset(name, bytes, kReferenceAssets);
    return bytes;
}

class TestFileReader {
    std::map<std::string, std::vector<th13::u8>> cache_;

public:
    bool read(const std::string& path, std::vector<th13::u8>& bytes) {
        const auto found = cache_.find(path);
        if (found != cache_.end()) {
            bytes = found->second;
            return true;
        }
        if (!read_file(path, bytes)) return false;
        cache_.emplace(path, bytes);
        return true;
    }
};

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
