#pragma once

#include <filesystem>
#include <string>
#include <string_view>

namespace eagler::pc98 {

inline std::filesystem::path Utf8Path(std::string_view value) {
    return std::u8string(value.begin(), value.end());
}

// Keep native readers on their own file APIs. A launch from a data package
// owns a private temporary tree, separate from both the package and saves.
class Content {
public:
    Content() = default;
    Content(const Content&) = delete;
    Content& operator=(const Content&) = delete;
    ~Content();

    std::filesystem::path Workspace();
    std::filesystem::path Open(std::filesystem::path source, std::string_view game, std::string_view prefix);

private:
    std::filesystem::path temporary_;
};
}
