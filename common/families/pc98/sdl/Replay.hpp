#pragma once

#include <cstddef>
#include <cstdint>
#include <filesystem>
#include <span>
#include <vector>

namespace eagler::pc98 {
// TH01 hashes the compressed stream, TH03 the decoded JSON. The caller
// owns the envelope and selects each limit before validating the recording.
std::vector<std::uint8_t> ReadReplay(const std::filesystem::path& file, std::size_t limit);
std::vector<std::uint8_t> GunzipReplay(std::span<const std::uint8_t> bytes, std::size_t limit);
}
