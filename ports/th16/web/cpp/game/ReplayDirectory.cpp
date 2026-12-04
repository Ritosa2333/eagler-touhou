#include "ReplayDirectory.hpp"

#include <cstring>
#include <utility>

#if defined(_WIN32)
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#else
#include <dirent.h>
#include <strings.h>
#endif

namespace th16 {

std::vector<std::string> replay_directory_names(const std::string& directory) {
    std::vector<std::string> names;
#if defined(_WIN32)
    // 存档目录在移植版里按 UTF-8 传递：走宽字符接口，含中文等非 ASCII 字符的存档目录同样能枚举
    const int wide_length = MultiByteToWideChar(CP_UTF8, 0, directory.c_str(), -1, nullptr, 0);
    std::wstring pattern(size_t(wide_length > 0 ? wide_length - 1 : 0), L'\0');
    if (wide_length > 1) MultiByteToWideChar(CP_UTF8, 0, directory.c_str(), -1, pattern.data(), wide_length);
    pattern += L"\\*";
    WIN32_FIND_DATAW entry{};
    const HANDLE search = FindFirstFileW(pattern.c_str(), &entry);
    if (search != INVALID_HANDLE_VALUE) {
        do {
            const int length = WideCharToMultiByte(CP_UTF8, 0, entry.cFileName, -1, nullptr, 0, nullptr, nullptr);
            std::string name(size_t(length > 0 ? length - 1 : 0), '\0');
            if (length > 1)
                WideCharToMultiByte(CP_UTF8, 0, entry.cFileName, -1, name.data(), length, nullptr, nullptr);
            names.push_back(std::move(name));
        } while (FindNextFileW(search, &entry));
        FindClose(search);
    }
#else
    if (DIR* dir = opendir(directory.c_str())) {
        while (const dirent* entry = readdir(dir)) {
            const bool is_parent = std::strcmp(entry->d_name, ".") == 0 || std::strcmp(entry->d_name, "..") == 0;
            if (!is_parent) names.emplace_back(entry->d_name);
        }
        closedir(dir);
    }
#endif
    return names;
}

bool replay_name_precedes(const std::string& left, const std::string& right) {
#if defined(_WIN32)
    return _stricmp(left.c_str(), right.c_str()) < 0;
#else
    return strcasecmp(left.c_str(), right.c_str()) < 0;
#endif
}

}  // namespace th16
