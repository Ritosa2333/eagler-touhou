#pragma once
#include "Archive.hpp"

#include <fstream>
#include <stdexcept>

// Read only the sample needed by this test without staging extracted resources.
inline std::vector<th19::u8> sample(const char *file, const char *entry) {
    std::ifstream input(file, std::ios::binary | std::ios::ate);
    const auto length = input.tellg();
    if (length <= 0 || length > 512 * 1024 * 1024)
        throw std::runtime_error("Invalid TH19_TEST_ARCHIVE");
    std::vector<th19::u8> data(static_cast<std::size_t>(length)), bytes;
    th19::Archive archive;
    if (!input.seekg(0).read(reinterpret_cast<char *>(data.data()), length) ||
        !archive.open(data.data(), data.size()) || !archive.read(entry, bytes))
        throw std::runtime_error(std::string("Cannot load TH19 sample ") + entry);
    return bytes;
}
