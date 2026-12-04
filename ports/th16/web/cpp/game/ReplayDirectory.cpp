#include "ReplayDirectory.hpp"

#include <cstring>

#if defined(_WIN32)
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <cwchar>
#else
#include <dirent.h>
#include <strings.h>
#endif

namespace th16 {
namespace {
#if defined(_WIN32)
std::wstring wide_from_utf8(const std::string& text) {
    const int size = MultiByteToWideChar(CP_UTF8, 0, text.c_str(), -1, nullptr, 0);
    std::wstring wide(size > 0 ? size_t(size) : 0, L'\0');
    if (size > 0) MultiByteToWideChar(CP_UTF8, 0, text.c_str(), -1, wide.data(), size);
    if (!wide.empty()) wide.pop_back();
    return wide;
}

std::string utf8_from_wide(const wchar_t* text) {
    const int size = WideCharToMultiByte(CP_UTF8, 0, text, -1, nullptr, 0, nullptr, nullptr);
    std::string name(size > 0 ? size_t(size) : 0, '\0');
    if (size > 0) WideCharToMultiByte(CP_UTF8, 0, text, -1, name.data(), size, nullptr, nullptr);
    if (!name.empty()) name.pop_back();
    return name;
}
#endif
}  // namespace

std::vector<std::string> replay_directory_names(const std::string& directory) {
    std::vector<std::string> names;
#if defined(_WIN32)
    // 存档目录按 UTF-8 传递（SDL_RunApp 给出的命令行即 UTF-8）：转宽字符枚举，文件名转回 UTF-8
    std::wstring pattern = wide_from_utf8(directory);
    if (pattern.empty()) return names;
    pattern += L"\\*";
    WIN32_FIND_DATAW entry{};
    const HANDLE search = FindFirstFileW(pattern.c_str(), &entry);
    if (search != INVALID_HANDLE_VALUE) {
        do {
            const bool is_parent = std::wcscmp(entry.cFileName, L".") == 0 || std::wcscmp(entry.cFileName, L"..") == 0;
            if (!is_parent) names.push_back(utf8_from_wide(entry.cFileName));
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
