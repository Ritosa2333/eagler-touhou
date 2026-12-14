#pragma once

#include "Types.hpp"
#include <cstddef>
#include <string>
#include <vector>

namespace th11::RuntimeHost {
std::string AssetPath(const char* relative);
bool FileExists(const char* path);
bool ReadFile(const char* path, std::vector<u8>& data, std::size_t limit, bool* oversized = nullptr);
}
