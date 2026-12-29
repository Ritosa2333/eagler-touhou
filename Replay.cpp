#include "Replay.hpp"
#include "Wire.hpp"
#include <SDL3/SDL.h>
#include <nlohmann/json.hpp>
#include <algorithm>
#include <cerrno>
#include <cstdio>
#include <filesystem>
#include <set>
#include <stdexcept>

namespace th19::native {
namespace {
using Json = nlohmann::ordered_json;
namespace fs = std::filesystem;
constexpr Word stride = 44;
std::string store(const std::string &directory, const Packet &bytes) {
    const auto root = fs::u8path(directory);
    if (fs::is_symlink(root))
        throw std::runtime_error("TH19 replay directory cannot be a link");
    fs::create_directories(root);
    // The launcher treats two names differing only in case as the same slot.
    // Even a damaged or unreadable file reserves its slot.
    std::set<std::string> used;
    for (const auto &entry : fs::directory_iterator(root)) {
        auto name = entry.path().filename().u8string();
        if (name.size() != 15)
            continue;
        for (auto &c : name)
            if (c >= 'A' && c <= 'Z')
                c += 'a' - 'A';
        used.emplace(name.begin(), name.end());
    }
    for (unsigned slot = 0; slot < 65536; ++slot) {
        char name[24];
        std::snprintf(name, sizeof(name), "th19_ud%04x.rpy", slot);
        if (used.count(name))
            continue;
        const auto target = root / name;
#ifdef _WIN32
        auto *file = _wfopen(target.c_str(), L"wbx");
#else
        auto *file = std::fopen(target.c_str(), "wbx");
#endif
        if (!file) {
            if (errno == EEXIST)
                continue;
            throw std::runtime_error("Cannot create TH19 replay");
        }
        const auto written = std::fwrite(bytes.data(), 1, bytes.size(), file);
        if (std::fclose(file) != 0 || written != bytes.size()) {
            fs::remove(target);
            throw std::runtime_error("Cannot finish TH19 replay");
        }
        const auto utf8 = target.u8string();
        return {utf8.begin(), utf8.end()};
    }
    throw std::runtime_error("No free TH19 replay slot");
}
} // namespace

void Replay::append(const Packet &p) {
    if (complete || !path.empty() || p.size() < 12 || get(p, 8) != payload.size() / stride)
        throw std::runtime_error("TH19 replay frame gap");
    if (p[5] == 1 && config.empty()) {
        SDL_Time now;
        if (!SDL_GetCurrentTime(&now) || now < 0)
            throw std::runtime_error("Cannot timestamp TH19 replay");
        started = SDL_NS_TO_MS(now);
        config.assign(p.begin() + 12, p.end());
        return;
    }
    if (config.empty())
        throw std::runtime_error("Missing TH19 replay selection");
    if (p[5] == 3) {
        complete = true;
        return;
    }
    if (p[5] != 2 || p.size() != stride || payload.size() >= 216000 * stride)
        throw std::runtime_error("Invalid TH19 replay input");

    // common/contracts/th19-recording.mjs v2 keeps both players' input edges.
    const Word at = static_cast<Word>(payload.size());
    payload.resize(at + stride);
    put(payload, at, get(p, 8));
    for (Word side = 0; side < 2; ++side) {
        const Word from = 12 + 12 * side, to = at + 4 + 16 * side;
        const auto held = get(p, from, 2), changed = previous[side] ^ held;
        put(payload, to, held, 2);
        put(payload, to + 2, changed & held, 2);
        put(payload, to + 4, changed & ~held, 2);
        previous[side] = held;
        std::copy_n(p.begin() + from + 2, 10, payload.begin() + to + 6);
    }
    put(payload, at + 36, get(p, 36));
    payload[at + 40] = p[40];
    payload[at + 41] = p[7];
    played |= (p[7] & 2) != 0;
}

std::string Replay::save(const std::string &directory) {
    if (!played || !path.empty())
        return path;
    const auto match = Json::parse(config);
    const auto header = Json{{"kind", "versus"},
                             {"build", match.at("build")},
                             {"config", match},
                             {"seed", match.at("seed")},
                             {"frames", payload.size() / stride},
                             {"startedAt", started},
                             {"partial", !complete},
                             {"names", {"P1", "P2"}},
                             {"schema", "eagler-touhou/th19-replay/2"},
                             {"game", "th19"},
                             {"inputLayout", "two-player-held-pressed-released"}}
                            .dump();
    Packet bytes{'E', 'T', '1', '9', 'R', 'P', 2, 0};
    bytes.reserve(20 + header.size() + payload.size());
    bytes.resize(16);
    put(bytes, 8, static_cast<Word>(header.size()));
    put(bytes, 12, static_cast<Word>(payload.size()));
    bytes.insert(bytes.end(), header.begin(), header.end());
    bytes.insert(bytes.end(), payload.begin(), payload.end());
    const auto checksum = SDL_crc32(0, bytes.data(), bytes.size());
    const auto size = static_cast<Word>(bytes.size());
    bytes.resize(size + 4);
    put(bytes, size, checksum);
    path = store(directory, bytes);
    return path;
}
} // namespace th19::native
