#pragma once

#include <cstdio>
#ifdef _WIN32
#include <filesystem>
#endif

namespace th16 {

// SDL and the launcher use UTF-8. On Windows narrow CRT paths use the
// process code page, which cannot represent every replay or save name.
template<class Path>
inline auto native_file_path(const Path& path) {
#ifdef _WIN32
    return std::filesystem::u8path(path);
#else
    return path;
#endif
}

inline std::FILE* open_binary_input(const char* path) {
#ifdef _WIN32
    return _wfopen(native_file_path(path).c_str(), L"rb");
#else
    return std::fopen(path, "rb");
#endif
}

}
