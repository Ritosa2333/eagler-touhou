#include "Localization.hpp"
#include "SpellPracticeTable.hpp"

#include <fstream>

namespace th16 {
namespace {
constexpr const char* kRoot = "/thcrap/th16/";
constexpr size_t kMaxResourceBytes = 64 * 1024 * 1024;

u16 le16(const u8* p) { return u16(p[0] | (u16(p[1]) << 8)); }
u32 le32(const u8* p) { return u32(le16(p)) | (u32(le16(p + 2)) << 16); }
}  // namespace

void Localization::load() {
    enabled_ = std::ifstream(std::string(kRoot) + "runtime-language.txt").good();
    const char* files[TableCount] = {
        "localization/spells.etl", "localization/themes.etl",
        "localization/musiccmt.etl", "localization/music-warning.etl",
    };
    for (int i = 0; i < TableCount; ++i) {
        tables_[i].clear();
        std::vector<u8> bytes;
        if (!read(files[i], bytes) || bytes.size() < 8 ||
            std::string_view(reinterpret_cast<const char*>(bytes.data()), 4) != "ETL1") continue;
        size_t offset = 8;
        const u32 count = le32(bytes.data() + 4);
        if (count > (bytes.size() - offset) / 8) continue;
        TextTable table;
        for (u32 record = 0; record < count; ++record) {
            if (bytes.size() - offset < 8) break;
            const u8* header = bytes.data() + offset;
            const u16 length = le16(header + 6);
            offset += 8;
            if (bytes.size() - offset < length) break;
            std::string value(reinterpret_cast<const char*>(bytes.data() + offset), length);
            if (value.find('\0') != std::string::npos ||
                !table.emplace(std::make_pair(le32(header), le16(header + 4)), std::move(value)).second) break;
            offset += length;
        }
        if (table.size() == count && offset == bytes.size()) tables_[i] = std::move(table);
    }
}

bool Localization::read(const char* name, std::vector<u8>& bytes) const {
    if (!enabled_) return false;
    std::string path(name);
    for (char& c : path) if (c == '\\') c = '/';
    if (path.empty() || path.front() == '/' || path.find("..") != std::string::npos ||
        path.find(':') != std::string::npos) return false;
    std::ifstream file(std::string(kRoot) + path, std::ios::binary | std::ios::ate);
    if (!file) return false;
    const auto length = file.tellg();
    if (length <= 0 || length > std::streamoff(kMaxResourceBytes)) return false;
    std::vector<u8> result(static_cast<size_t>(length));
    if (!file.seekg(0) || !file.read(reinterpret_cast<char*>(result.data()), length)) return false;
    bytes = std::move(result);
    return true;
}

const std::string* Localization::text(Table table, u32 key, u16 line) const {
    if (!enabled_) return nullptr;
    const auto found = tables_[table].find({key, line});
    return found == tables_[table].end() ? nullptr : &found->second;
}

const std::string* Localization::spell_name(i32 id) const {
    if (!enabled_ || id < 0 || id >= ScoreFile::kSpellRecords) return nullptr;
    for (;;) {
        if (const auto* name = text(Spells, u32(id)); name && !name->empty()) return name;
        const i32 difficulty = SpellPracticeTable::spell_difficulty(id);
        if (difficulty == 0 || difficulty == 4 || id == 0 ||
            SpellPracticeTable::spell_difficulty(id - 1) != difficulty - 1) return nullptr;
        --id;
    }
}

i32 localized_text_cells(std::string_view text) {
    if (!is_localized_text(text)) return i32(text.size());
    i32 cells = 0;
    for (const unsigned char byte : text.substr(kLocalizedTextPrefix.size())) {
        if (byte < 0x80 || byte >= 0xc0) cells += byte < 0xe0 ? 1 : 2;
    }
    return cells;
}

}  // namespace th16
