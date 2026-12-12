#pragma once

#include "Types.hpp"

#include <map>
#include <string_view>
#include <utility>

namespace th16 {

class Localization {
public:
    enum Table { Spells, Themes, MusicComments, MusicWarning, TableCount };

    void load();
    bool read(const char* name, std::vector<u8>& bytes) const;
    const std::string* text(Table table, u32 key, u16 line = 0) const;
    const std::string* spell_name(i32 id) const;

private:
    using TextTable = std::map<std::pair<u32, u16>, std::string>;
    bool enabled_ = false;
    TextTable tables_[TableCount];
};

// Compiled MSG can contain untranslated CP932 and translated UTF-8 together.
inline constexpr std::string_view kLocalizedTextPrefix = "\xef\xbb\xbf";

inline bool is_localized_text(std::string_view text) {
    return text.substr(0, kLocalizedTextPrefix.size()) == kLocalizedTextPrefix;
}

inline std::string localized_text(std::string_view text) {
    return std::string(kLocalizedTextPrefix) + std::string(text);
}

// Count display cells rather than UTF-8 bytes for the original bubble geometry.
i32 localized_text_cells(std::string_view text);

}  // namespace th16
