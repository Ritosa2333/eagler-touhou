#pragma once

#include "harness/test_framework.hpp"
#include "harness/test_paths.hpp"
#include "sdl/FileStore.hpp"

#include <cstring>
#include <filesystem>
#include <fstream>
#include <iterator>

namespace th13test {
using th13::u8;
using th13::u32;

// File sizes and offsets in the legacy TH13SAVE samples, independent of the current writer.
constexpr size_t kSpellRecordsOffset = 72;
constexpr size_t kV4BaseBytes = 26488;
constexpr size_t kV4SaveBytes = 29100;
constexpr size_t kV5SaveBytes = 65172;
constexpr size_t kPreEndingSizeOffset = kV5SaveBytes + 21;
constexpr size_t kV6SaveBytes = 130369;
constexpr size_t kV7SaveBytes = 130385;
constexpr size_t kSaveBytes = 130409;

inline std::string save_fixture(const char* label) {
    static unsigned serial = 0;
    const auto name = std::string(label) + "-" + std::to_string(serial++) + ".bin";
    const auto path = evidence_sink(name.c_str());
    std::filesystem::remove(path);
    set_save_path(path.c_str());
    return path;
}

inline void write_fixture(const std::string& name, const std::vector<u8>& bytes) {
    std::ofstream file(name, std::ios::binary);
    file.write(reinterpret_cast<const char*>(bytes.data()), bytes.size());
    file.close();
    CHECK(bool(file));
}

inline void put32(u8* at, u32 value) {
    for (unsigned i = 0; i < 4; ++i)
        at[i] = u8(value >> (8 * i));
}

inline u32 get32(const u8* at) {
    return u32(at[0]) | (u32(at[1]) << 8) | (u32(at[2]) << 16) | (u32(at[3]) << 24);
}
}
