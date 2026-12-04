#pragma once

#include <filesystem>
#include <system_error>

namespace eagler::io {

#ifdef _WIN32
bool EquivalentFiles(const std::filesystem::path& first, const std::filesystem::path& second,
                     std::error_code& error) noexcept;

inline bool EquivalentFiles(const std::filesystem::path& first, const std::filesystem::path& second) {
    std::error_code error;
    const bool result = EquivalentFiles(first, second, error);
    if (error) throw std::filesystem::filesystem_error("cannot compare file identity", first, second, error);
    return result;
}
#else
inline bool EquivalentFiles(const std::filesystem::path& first, const std::filesystem::path& second,
                            std::error_code& error) noexcept {
    return std::filesystem::equivalent(first, second, error);
}

inline bool EquivalentFiles(const std::filesystem::path& first, const std::filesystem::path& second) {
    return std::filesystem::equivalent(first, second);
}
#endif

} // namespace eagler::io
