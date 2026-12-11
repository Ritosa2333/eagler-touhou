#pragma once

#include <array>
#include <cstdint>
#include <filesystem>
#include <string>
#include <string_view>
#include <vector>

namespace eagler::io {

struct NativeRuntime {
    std::string generation; // Exact installed artifact group.
    std::string runtimeGeneration; // Ready/Start agreement after local preparation.
    std::array<std::uint32_t, 4> build{};
    std::vector<std::filesystem::path> inputs;
    bool OutputAliases(const std::filesystem::path& output) const;
};

// Recheck the selected installed payload and bind it to the running module.
// Package preparation uses the existing release-manifest verification first.
NativeRuntime ReadNativeRuntime(const std::filesystem::path& root,
    const std::filesystem::path& program, std::string_view product, std::string_view target);

// CMake desktop installation layout: PACKAGE/bin/program. Other application
// layouts supply their root and module through ReadNativeRuntime.
NativeRuntime ReadDesktopNativeRuntime(std::string_view product, std::string_view target);
NativeRuntime ReadAndroidRoomRuntime(const char* asset);
std::array<std::uint32_t, 2> RoomSessionIdentity(std::string_view identity);

}
