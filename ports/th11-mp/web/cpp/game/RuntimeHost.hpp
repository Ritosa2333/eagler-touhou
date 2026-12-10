#pragma once

#include "Types.hpp"
#include <vector>

namespace th11::RuntimeHost {
enum class FileResult { Missing, Read, Oversized };
using FileReader = FileResult (*)(const char*, std::vector<u8>&, std::size_t);

// The application installs its reader before any resource or text lookup.
inline FileReader file_reader = nullptr;

inline FileResult ReadFile(const char* path, std::vector<u8>& bytes, std::size_t limit) {
    return file_reader ? file_reader(path, bytes, limit) : FileResult::Missing;
}
}
