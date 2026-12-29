#include "MainSettings.hpp"
#include <eagler/audio/LauncherVolume.hpp>
#include <eagler/io/SdlReadFile.hpp>
#include <filesystem>
#include <stdexcept>

namespace th128::sdl {
namespace {
using Json = nlohmann::json;
constexpr auto schema = "th128-owned-main-settings/1";
constexpr std::uint64_t maxRevision = 9007199254740991ull;
std::filesystem::path nativePath(const std::string &path) {
    return std::filesystem::path(std::u8string(path.begin(), path.end()));
}
bool inRange(const Json &number, std::uint64_t high, unsigned low = 0) {
    return number.is_number_integer() && number >= low && number <= high;
}
bool valid(const Json &value) {
    if (value.at("schema") != schema || !inRange(value.at("revision"), maxRevision) ||
        !inRange(value.at("bgm"), 100) || !inRange(value.at("se"), 100) || !inRange(value.at("rapid"), 1) ||
        !inRange(value.at("seenMask"), 1023) ||
        (value.contains("debugClearMask") && !inRange(value.at("debugClearMask"), 63)))
        return false;
    const auto &mapping = value.at("mapping"), &results = value.at("results");
    if (!mapping.is_array() || mapping.size() != 5 || !results.is_array() || results.size() > 25)
        return false;
    unsigned seen = 0;
    for (const auto &button : mapping) {
        if (!inRange(button, 30) || (seen & (1u << button.get<unsigned>())))
            return false;
        seen |= 1u << button.get<unsigned>();
    }
    for (const auto &result : results)
        if (!inRange(result.at("stage"), 23, 1) || !inRange(result.at("rank"), 4) ||
            !inRange(result.at("score"), 999999999) || !result.at("complete").is_boolean())
            return false;
    return true;
}
Json read(const std::string &path) {
    if (!std::filesystem::exists(nativePath(path)))
        return nullptr;
    std::vector<std::uint8_t> bytes;
    if (!eagler::io::ReadSdlFile(path.c_str(), bytes, 128 * 1024))
        throw std::runtime_error("Cannot read TH128 settings");
    auto result = Json::parse(bytes);
    if (!valid(result))
        throw std::runtime_error("Invalid TH128 settings");
    return result;
}
} // namespace

unsigned MainSettings::load(const std::string &directory) {
    path = directory + "/th128-main-settings.json";
    observed = read(path);
    if (!observed.is_null()) {
        bgm = observed.at("bgm");
        se = observed.at("se");
        rapid = observed.at("rapid");
        observed.at("mapping").get_to(mapping);
    }
    eagler::audio::launcherVolume.Load(bgm, se);
    return observed.is_null() ? 0 : observed.at("seenMask").get<unsigned>();
}

void MainSettings::sync(const Json &snapshot) {
    if (snapshot.at("keyPrepared") != 1)
        return;
    const int music = snapshot.at("bgmVolume"), effects = snapshot.at("seVolume");
    const auto buttons = snapshot.at("keyCommitted").get<std::array<int, 5>>();
    const bool volumeChanged = music != bgm || effects != se;
    if (!volumeChanged && rapid == snapshot.at("rapid") && mapping == buttons)
        return;
    auto next = observed;
    if (next.is_null())
        next = {{"schema", schema},
                {"revision", 0},
                {"seenMask", 0},
                {"results", Json::array()},
                {"debugClearMask", 0}};
    next["revision"] = next.at("revision").get<std::uint64_t>() + 1;
    next["mapping"] = buttons;
    next["bgm"] = music;
    next["se"] = effects;
    next["rapid"] = snapshot.at("rapid");
    if (!valid(next))
        throw std::runtime_error("Invalid TH128 settings change");
    std::filesystem::create_directories(nativePath(path).parent_path());
    if (read(path) != observed)
        throw std::runtime_error("TH128 settings changed in a different session");
    const auto data = next.dump(), tmp = path + ".tmp";
    if (!SDL_SaveFile(tmp.c_str(), data.data(), data.size()) || !SDL_RenamePath(tmp.c_str(), path.c_str()))
        throw std::runtime_error("Cannot save TH128 settings");
    if (read(path) != next)
        throw std::runtime_error("TH128 settings readback failed");
    observed = std::move(next);
    mapping = buttons;
    bgm = music;
    se = effects;
    rapid = snapshot.at("rapid");
    if (volumeChanged)
        eagler::audio::launcherVolume.Commit(music, effects);
}
} // namespace th128::sdl
