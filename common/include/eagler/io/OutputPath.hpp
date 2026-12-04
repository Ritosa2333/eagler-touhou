#pragma once

#include <eagler/io/FileIdentity.hpp>
#include <filesystem>
#include <initializer_list>
#include <system_error>

namespace eagler::io {

inline bool OutputAliasesInput(const std::filesystem::path& output,
                              std::initializer_list<std::filesystem::path> inputs)
{
    if (output.empty()) return false;
    std::error_code error;
    for (const auto& input : inputs) {
        if (!input.empty() && (output == input || EquivalentFiles(output, input, error))) return true;
    }
    return false;
}

} // namespace eagler::io
