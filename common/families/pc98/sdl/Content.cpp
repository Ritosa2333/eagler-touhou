#include "Content.hpp"
#include <eagler/io/Sha256.hpp>

#include <SDL3/SDL.h>
#include <nlohmann/json.hpp>
#include <array>
#include <fstream>
#include <set>
#include <stdexcept>
#include <string>
#include <vector>

namespace eagler::pc98 {
namespace fs = std::filesystem;
namespace {
std::string Digest(const std::vector<std::uint8_t>& bytes) {
    constexpr char hex[] = "0123456789abcdef";
    std::string digest;
    for (auto byte : eagler::io::sha256(bytes)) {
        digest.push_back(hex[byte >> 4]);
        digest.push_back(hex[byte & 15]);
    }
    return digest;
}

fs::path TemporaryDirectory() {
#ifdef __ANDROID__
    auto* storage = SDL_GetAndroidInternalStoragePath();
    if (!storage) throw std::runtime_error(SDL_GetError());
    const fs::path base = storage;
#else
    const auto base = fs::temp_directory_path();
#endif
    for (int i = 0; i < 64; ++i) {
        auto path = base / ("eagler-pc98-" + std::to_string(SDL_GetPerformanceCounter()) + "-" + std::to_string(i));
        if (fs::create_directory(path)) return path;
    }
    throw std::runtime_error("Cannot create the temporary PC-98 content directory");
}

bool ContentName(const std::string& name) {
    if (name.empty() || name.find_first_of("\\:?#") != name.npos || name.find('\0') != name.npos) return false;
    for (std::size_t i = 0;;) {
        const auto end = name.find('/', i);
        const auto part = name.substr(i, end - i);
        if (part.empty() || part == "." || part == "..") return false;
        if (end == name.npos) return true;
        i = end + 1;
    }
}
}

Content::~Content() {
    std::error_code ignored;
    if (!temporary_.empty()) fs::remove_all(temporary_, ignored);
}

fs::path Content::Workspace() {
    if (temporary_.empty()) temporary_=TemporaryDirectory();
    return temporary_;
}

fs::path Content::Open(fs::path source, std::string_view game, std::string_view prefix) {
    if (!temporary_.empty()) throw std::logic_error("Content package already open");
    if (fs::is_directory(source)) {
        const auto package = source / (std::string(game) + ".data");
        if (!fs::exists(package)) return fs::is_directory(source / prefix) ? source / prefix : source;
        source = package;
    }
    const auto size = fs::file_size(source);
    if (size < 14 || size > 1024ULL * 1024 * 1024) throw std::runtime_error("Invalid PC-98 package length");
    std::ifstream file(source, std::ios::binary);
    file.exceptions(std::ios::failbit | std::ios::badbit);
    std::array<unsigned char, 12> header{};
    file.read(reinterpret_cast<char*>(header.data()), header.size());
    const auto length = header[8] | (header[9] << 8) | (header[10] << 16) | (unsigned(header[11]) << 24);
    const auto magic=std::string_view(reinterpret_cast<char*>(header.data()), 8);
    const bool original=game=="th04" && magic=="UTH04PK1";
    if ((!original && magic!="EPC98PK1")
        || length < 2 || length > 4 * 1024 * 1024 || length > size - header.size())
        throw std::runtime_error("Invalid PC-98 content header");
    std::string json(length, '\0');
    file.read(json.data(), length);
    const auto manifest = nlohmann::json::parse(json);
    const auto& files = manifest.at("files");
    const auto schema=original?"eagler-touhou/uth04-content/1":"eagler-touhou/pc98-content/1";
    if (manifest.at("schema") != schema || manifest.at("game") != game
        || !files.is_array() || files.empty() || files.size() > 10000)
        throw std::runtime_error("Wrong PC-98 content manifest");
    temporary_ = TemporaryDirectory();
    std::set<std::string> names;
    const auto payload = size - header.size() - length;
    std::uintmax_t offset = 0;
    bool extracted = false;
    for (const auto& entry : files) {
        const auto name = entry.at("path").get<std::string>();
        const auto bytes = entry.at("bytes").get<std::uint64_t>();
        if (!ContentName(name) || !names.insert(name).second || entry.at("offset") != offset
            || !bytes || bytes > payload - offset)
            throw std::runtime_error("Invalid PC-98 content entry");
        offset += bytes;
        if (original && name!="東方幻想.郷" && name!="幻想郷ED.DAT")
            throw std::runtime_error("Unexpected TH04 original content entry");
        if (!name.starts_with(prefix)) {
            file.seekg(bytes, std::ios::cur);
            continue;
        }
        std::vector<std::uint8_t> data(bytes);
        file.read(reinterpret_cast<char*>(data.data()), bytes);
        if (Digest(data) != entry.at("sha256").get<std::string>()) throw std::runtime_error("PC-98 content mismatch in " + name);
        const auto path = temporary_ / Utf8Path(name.substr(prefix.size()));
        fs::create_directories(path.parent_path());
        if (fs::exists(path)) throw std::runtime_error("Duplicate PC-98 content path");
        std::ofstream out(path, std::ios::binary);
        out.exceptions(std::ios::failbit | std::ios::badbit);
        out.write(reinterpret_cast<const char*>(data.data()), data.size());
        out.close();
        extracted = true;
    }
    if (!extracted || payload != offset) throw std::runtime_error("Incomplete PC-98 package");
    return temporary_;
}
}
