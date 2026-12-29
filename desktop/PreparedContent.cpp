#include "PreparedContent.hpp"
#include <SDL3/SDL_filesystem.h>
#include <eagler/io/SdlReadFile.hpp>
#include <eagler/io/Sha256.hpp>
#include <nlohmann/json.hpp>

#include <algorithm>
#include <array>
#include <cstring>
#include <string_view>

namespace th13::sdl {
namespace {

constexpr std::size_t mib = 1024 * 1024;
constexpr std::size_t shard_count = 8;

std::string shard_name(std::size_t i) { return "thbgm-p0" + std::to_string(i) + ".part"; }

bool valid_name(std::string_view name) {
    const auto dot = name.find('.');
    if (dot == name.npos || !dot) return false;
    if (name.substr(dot) == ".part") {
        for (std::size_t i = 0; i < shard_count; ++i)
            if (name == shard_name(i)) return true;
        return false;
    }
    if (name.substr(0, dot).find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-") !=
        name.npos)
        return false;
    constexpr std::string_view types[]{"png", "anm", "ecl", "std", "sht", "msg",
                                       "wav", "rpy", "fmt", "txt", "ver", "ogg"};
    return std::find(std::begin(types), std::end(types), name.substr(dot + 1)) != std::end(types);
}

// Required by both native modes, matching web/sdl-runtime/runtime-assets.mjs.
// Validate late stages before opening a save or graphics device.
std::vector<std::string> required_assets() {
    std::vector<std::string> names{"text.anm",  "sig.anm",   "ascii.anm", "effect.anm",   "title.anm",   "title_v.anm",
                                   "help.anm",  "front.anm", "enemy.anm", "bullet.anm",   "astral.anm",  "default.ecl",
                                   "staff.msg", "staff.anm", "thbgm.fmt", "st06enm2.anm", "st06enm3.anm"};
    for (int i = 1; i <= 8; ++i)
        names.push_back("help_0" + std::to_string(i) + ".png");
    for (int i = 1; i <= 12; ++i) {
        const auto ending = (i < 10 ? "e0" : "e") + std::to_string(i);
        names.push_back(ending + ".anm");
        names.push_back(ending + ".msg");
    }
    for (int i = 0; i < 4; ++i) {
        const auto player = "pl0" + std::to_string(i);
        names.push_back(player + ".anm");
        names.push_back(player + "a.sht");
    }
    for (int i = 1; i <= 7; ++i) {
        const auto stage = "st0" + std::to_string(i);
        for (const auto* suffix :
             {".ecl", "bs.ecl", ".std", "wl.anm", "enm.anm", "logo.anm", "a.msg", "b.msg", "c.msg", "d.msg"})
            names.push_back(stage + suffix);
        if (i != 1 && i != 6) names.push_back(stage + "mbs.ecl");
        if (i > 2 && i != 6) names.push_back(stage + "menm.anm");
    }
    return names;
}

bool matches(std::span<const std::uint8_t> bytes, std::string_view expected) {
    if (expected.size() != 64) return false;
    constexpr char hex[] = "0123456789abcdef";
    const auto digest = eagler::io::sha256(bytes);
    for (std::size_t i = 0; i < digest.size(); ++i)
        if (hex[digest[i] >> 4] != expected[i * 2] || hex[digest[i] & 15] != expected[i * 2 + 1]) return false;
    return true;
}

}  // namespace

bool PreparedContent::load(const std::string& path, std::string& error, const std::string& music_dir) {
    // Publish the new index only once every extent, digest and shard passed.
    error.clear();
    PreparedContent next;
    if (!eagler::io::ReadSdlFile(path.c_str(), next.data_, 256 * mib)) {
        error = "Cannot read TH13 archive " + path;
        return false;
    }
    if (!next.parse(error) || (!music_dir.empty() && !next.load_music(music_dir, error))) return false;
    *this = std::move(next);
    return true;
}

bool PreparedContent::load_music(const std::string& dir, std::string& error) {
    // Installer components use the same split points as the embedded stream.
    const auto path = dir + "/thbgm.ogg";
    if (SDL_GetPathInfo(path.c_str(), nullptr)) {
        if (!eagler::io::ReadSdlFile(path.c_str(), music_, 64 * mib)) {
            error = "Cannot read " + path;
            return false;
        }
    } else {
        music_.clear();
        Bytes part;
        std::array<std::size_t, shard_count> ends{};
        for (std::size_t i = 0; i < shard_count; ++i) {
            const auto shard = dir + "/" + shard_name(i);
            if (!eagler::io::ReadSdlFile(shard.c_str(), part, 8 * mib) || part.empty()) {
                error = "Cannot read " + shard;
                return false;
            }
            music_.insert(music_.end(), part.begin(), part.end());
            ends[i] = music_.size();
        }
        if (music_.size() < 4 * shard_count) {
            error = "Short TH13 music stream";
            return false;
        }
        for (std::size_t i = 0; i < shard_count; ++i)
            if (ends[i] != music_.size() * (i + 1) / shard_count) {
                error = "Wrong TH13 music shard length";
                return false;
            }
    }
    if (music_.size() < 4 || std::memcmp(music_.data(), "OggS", 4)) {
        error = "Invalid TH13 music signature";
        return false;
    }
    return true;
}

bool PreparedContent::parse(std::string& error) {
    auto fail = [&](const std::string& reason) {
        error = "Invalid TH13 archive: " + reason;
        return false;
    };
    if (data_.size() < 16 || std::memcmp(data_.data(), "TH13PK01", 8)) return fail("expected TH13PK01");
    const std::size_t length = std::size_t(data_[8]) | std::size_t(data_[9]) << 8 | std::size_t(data_[10]) << 16 |
                               std::size_t(data_[11]) << 24;
    if (!length || length > mib || length > data_.size() - 12) return fail("manifest length");
    const auto begin = data_.begin() + 12;
    const auto manifest = nlohmann::json::parse(begin, begin + length, nullptr, false);
    if (!manifest.is_object() || !manifest.contains("game") || manifest["game"] != "th13" ||
        !manifest.contains("schema") || manifest["schema"] != "th13-prepared-content/1" ||
        !manifest.contains("files") || !manifest["files"].is_array())
        return fail("manifest format");
    const auto base = 12 + length;
    std::size_t at = base;
    std::size_t shards = 0;
    for (const auto& file : manifest["files"]) {
        if (!file.is_object() || !file.contains("path") || !file["path"].is_string() || !file.contains("sha256") ||
            !file["sha256"].is_string() || !file.contains("offset") || !file["offset"].is_number_unsigned() ||
            !file.contains("bytes") || !file["bytes"].is_number_unsigned())
            return fail("file entry");
        const auto& path = file["path"].get_ref<const std::string&>();
        if (!path.starts_with("assets/")) return fail("asset root");
        const auto name = path.substr(7);
        if (!valid_name(name) || files_.contains(name)) return fail("asset name");
        const auto size = file["bytes"].get<std::uint64_t>();
        if (file["offset"].get<std::uint64_t>() != at - base || !size || size > data_.size() - at)
            return fail("extent of " + name);
        const Range range{at, std::size_t(size)};
        if (!matches({data_.data() + at, range.size}, file["sha256"].get_ref<const std::string&>()))
            return fail("digest of " + name);
        if (name.ends_with(".part")) ++shards;
        files_.emplace(name, range);
        at += range.size;
    }
    if (at != data_.size()) return fail("unexpected trailing bytes");
    for (const auto& name : required_assets())
        if (!files_.contains(name)) return fail("missing " + name);
    if (!shards) {
        // The launcher's retail importer also supports a DAT without a
        // soundtrack. In that case an external --music-dir can supply it.
        if (!files_.contains("thbgm.ogg")) return true;
        if (files_.at("thbgm.ogg").size > 64 * mib) return fail("oversized music");
        read("thbgm.ogg", music_);
    } else {
        if (shards != shard_count || files_.contains("thbgm.ogg")) return fail("incomplete or duplicate music");
        std::size_t total = 0;
        for (std::size_t i = 0; i < shard_count; ++i) {
            const auto size = files_.at(shard_name(i)).size;
            if (size > 8 * mib) return fail("oversized music shard");
            total += size;
        }
        if (total < 4 * shard_count) return fail("short music stream");
        music_.reserve(total);
        for (std::size_t i = 0; i < shard_count; ++i) {
            const auto range = files_.at(shard_name(i));
            if (range.size != total * (i + 1) / shard_count - total * i / shard_count)
                return fail("music shard length");
            const auto start = data_.begin() + range.start;
            music_.insert(music_.end(), start, start + range.size);
        }
    }
    if (music_.size() < 4 || std::memcmp(music_.data(), "OggS", 4)) return fail("Vorbis signature");
    return true;
}

bool PreparedContent::read(const std::string& name, Bytes& out) const {
    const auto it = files_.find(name);
    if (it == files_.end()) return false;
    const auto start = data_.begin() + it->second.start;
    out.assign(start, start + it->second.size);
    return true;
}

}
