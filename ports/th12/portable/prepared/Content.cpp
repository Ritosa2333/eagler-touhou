#include "Convert.hpp"
#include <algorithm>
#include <eagler/io/Sha256.hpp>
#include <filesystem>
#include <fstream>
#include <string_view>

namespace th12host::prepared {
namespace {

constexpr std::size_t mib = 1024 * 1024;
constexpr std::string_view layout = "sha256-94ee7257f452f635041170f868a8229c9deef1fc647e1897ca03adb328dd57df";

bool valid_name(const std::string& name) {
    const auto dot = name.find('.');
    if (dot == 0 || dot == name.npos ||
        name.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-") != dot)
        return false;
    constexpr std::string_view types[]{"json", "png", "anm", "ecl", "std", "sht",
                                       "msg",  "wav", "rpy", "fmt", "txt", "ver"};
    return std::find(std::begin(types), std::end(types), name.substr(dot + 1)) != std::end(types);
}

Bytes read(std::ifstream& input, std::size_t length) {
    Bytes bytes(length);
    input.read(reinterpret_cast<char*>(bytes.data()), static_cast<std::streamsize>(length));
    require(input.good(), "truncated asset");
    return bytes;
}

std::string digest(const Bytes& bytes) {
    constexpr char hex[] = "0123456789abcdef";
    std::string result;
    for (const auto byte : eagler::io::sha256(bytes)) {
        result += hex[byte >> 4];
        result += hex[byte & 15];
    }
    return result;
}

Json parse(const Bytes& bytes) {
    return Json::parse(bytes, [](int depth, Json::parse_event_t, Json&) {
        require(depth <= 32, "metadata too deeply nested");
        return true;
    });
}

Files decode(std::ifstream& input, std::streamoff size, std::map<std::string, std::string>& endings) {
    require(size >= 14 && size <= 1024 * 1024 * 1024, "invalid content length");
    const auto b = read(input, 4);
    const u32 length = u32(b[0]) | (u32(b[1]) << 8) | (u32(b[2]) << 16) | (u32(b[3]) << 24);
    require(length >= 2 && length <= 4 * mib && 12 + length <= size, "invalid manifest length");
    const auto header = read(input, length);
    const auto manifest = parse(header);
    require(manifest.at("schema") == "th12-prepared-content/1" && manifest.at("game") == "th12" &&
                manifest.at("layout") == layout,
            "invalid manifest identity");

    Files files;
    const auto payload = static_cast<u32>(size) - length - 12;
    u32 offset = 0;
    for (const auto& entry : array(manifest.at("files"), 10000)) {
        const auto& path = text(entry.at("path"));
        require(path.starts_with("assets/"), "invalid root");
        const auto name = path.substr(7);
        require(valid_name(name) && !files.contains(name), "invalid or duplicate asset name");
        const auto count = number(entry.at("bytes"), 128 * mib);
        require(number(entry.at("offset")) == offset && count > 0 && count <= payload - offset, "invalid extent");
        auto bytes = read(input, count);
        require(digest(bytes) == text(entry.at("sha256")), "digest mismatch: " + name);
        files.emplace(name, std::move(bytes));
        offset += count;
    }
    require(offset == payload, "unexpected trailing bytes");
    for (const auto* name : {"loading-resources.json", "demo0.rpy", "demo1.rpy", "demo2.rpy", "default.ecl"})
        require(files.contains(name), "missing " + std::string(name));

    const auto json = [&files](const char* name) {
        const auto& bytes = files.at(name);
        require(bytes.size() <= 16 * mib, "oversized metadata");
        return parse(bytes);
    };
    const auto menu = json("menu-resources.json");
    const auto atlases = json("atlases.json");
    // The catalogued TH12PK01 omits the original ending MSG headers and
    // padding. Its manifest pins each payload hash, including the menu with
    // the original MSG digests. Never trust such claims in another manifest.
    if (digest(header) == "2f2a257435e4b62293d4b2c42edc718e0e9a765ed8838f9f459ce6daeb4733d8") {
        for (const auto& section : array(menu.at("endings"), 12)) {
            const auto& name = text(section.at("file"));
            if (!files.contains(name))
                endings.emplace(name, text(section.at("sha256")));
        }
    }
    presentation(files, atlases, menu);
    tables(files, atlases, menu, json("sound-index.json"), json("music-index.json"),
           json("stage01-background.json"));
    std::erase_if(files, [](const auto& item) {
        const auto& name = item.first;
        return name.ends_with(".json") || (name.ends_with(".png") && !name.starts_with("overrides/"));
    });
    return files;
}

} // namespace

bool Content::open(const std::string& archive, const std::string& content, std::string& error) {
    *this = {};
    if (archive.empty())
        return true;
    try {
        const std::filesystem::path path(std::u8string(archive.begin(), archive.end()));
        std::error_code ec;
        if (!std::filesystem::is_regular_file(path, ec))
            return true;
        std::ifstream input(path, std::ios::binary | std::ios::ate);
        const auto size = input.tellg();
        input.seekg(0);
        char magic[8];
        if (!input.read(magic, sizeof magic) || std::string_view(magic, 8) != "TH12PK01")
            return true;
        files_ = decode(input, size, endings_);
        archive_ = archive;
        content_ = content;
        return true;
    } catch (const std::exception& ex) {
        error = std::string("Invalid TH12PK01: ") + ex.what();
        return false;
    }
}

const Bytes* Content::find(const std::string& path) const {
    if (files_.empty())
        return nullptr;
    const bool archive = path.starts_with(archive_ + "/");
    if (!archive && !path.starts_with(content_ + "/"))
        return nullptr;
    const auto name = path.substr((archive ? archive_ : content_).size() + 1);
    if (!archive && !name.starts_with("overrides/") && !name.starts_with("native-"))
        return nullptr;
    auto it = files_.find(name);
    return it == files_.end() ? nullptr : &it->second;
}

const std::string* Content::original_ending(const std::string& name, const Bytes& rebuilt) const {
    const auto it = endings_.find(name);
    if (it == endings_.end())
        return nullptr;
    require(files_.at(name) == rebuilt, "modified reconstructed ending");
    return &it->second;
}

bool Content::list(const std::string& path, std::vector<std::string>& names) const {
    if (files_.empty() || path != archive_)
        return false;
    for (const auto& [name, data] : files_)
        if (name.find('/') == name.npos)
            names.push_back(name);
    return true;
}

} // namespace th12host::prepared
