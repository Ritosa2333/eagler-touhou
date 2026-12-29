#include "StageSession.hpp"
#include "TitleRenderer.hpp"
#include "ecl/EclProgram.hpp"
#include <eagler/io/Tha1Archive.hpp>
#include <nlohmann/json.hpp>
#include <array>
#include <filesystem>
#include <fstream>
#include <set>
#include <stdexcept>
#include <vector>

extern "C" {
void th128_world_reset();
const char *th128_world_error();
int th128_world_load(const char *, unsigned, const void *, unsigned);
int th128_world_start(const char *, unsigned, int, unsigned);
int th128_world_load_stage_intro(int, const char *, unsigned, const void *, unsigned);
int th128_world_load_enemy_anm(int, const void *, unsigned);
int th128_world_enable_geometry526(const void *, unsigned);
int th128_world_enable_bullets(const void *, unsigned, const void *, unsigned, float, float);
int th128_world_enable_bullet_updates(const void *, unsigned);
int th128_world_enable_graze(int, int, unsigned);
int th128_world_enable_player_context(const void *, unsigned, int, unsigned, int, unsigned, unsigned, int,
                                      int, int, int);
int th128_world_enable_player_motion(int, int);
int th128_world_enable_player_shots(const void *, unsigned, const void *, unsigned, const void *, unsigned,
                                    float, int, unsigned, unsigned, unsigned, unsigned);
int th128_world_enable_shot_hits(int, int, int, int, unsigned);
int th128_world_enable_rapid_shot(int);
int th128_world_enable_player_death(int);
int th128_world_enable_perfect_hud(const void *, unsigned);
int th128_world_load_score_font(const void *, unsigned);
int th128_world_enable_spells(const void *, unsigned, const void *, unsigned, const void *, unsigned,
                              const void *, unsigned, const void *, unsigned, const void *, unsigned);
int th128_world_enable_player_respawn(int, int, const void *, unsigned);
int th128_world_enable_head_power();
int th128_world_enable_focus_indicator();
int th128_world_enable_z_fire(const void *, unsigned, const void *, unsigned);
int th128_world_add_bullet_profile(int, const void *, unsigned);
int th128_world_enable_messages(const void *, unsigned, const void *, unsigned, const void *, unsigned,
                                const void *, unsigned);
int th128_world_enable_message_front(const void *, unsigned);
int th128_world_enable_route_choice(const void *, unsigned, int, int, int);
int th128_world_enable_stage_transition(const void *, unsigned, int, int, int, int, int, int);
int th128_world_input(unsigned, unsigned, unsigned);
int th128_world_tick();
const char *th128_world_bullet_draws();
const char *th128_world_bullet_draw_error();
int th128_world_sound_begin_window();
const char *th128_world_sound_window_state();
int th128_world_sound_ack_window(unsigned, unsigned, unsigned, unsigned, unsigned);
}
namespace th128::sdl {
namespace {
using Bytes = std::vector<std::uint8_t>;
using Json = nlohmann::json;
void check(int status) {
    if (status != 1)
        throw std::runtime_error(std::string("TH128 stage: ") + th128_world_error());
}
struct Resources {
    eagler::io::tha1::Archive &archive;
    TitleRenderer &renderer;
    std::set<std::string> loaded;
    Bytes read(const std::string &name) {
        Bytes bytes;
        if (!archive.read(name, bytes))
            throw std::runtime_error(archive.error);
        return bytes;
    }
    Bytes art(int bank, const std::string &name) {
        auto bytes = read(name);
        renderer.upload(bank, bytes);
        return bytes;
    }
    std::vector<std::string> loadScript(const std::string &name) {
        if (!loaded.insert(name).second)
            return {};
        if (loaded.size() > 32)
            throw std::runtime_error("Too many TH128 script includes");
        const auto bytes = read(name);
        ecl::Program program;
        std::string error;
        if (!program.load(bytes.data(), bytes.size(), error))
            throw std::runtime_error(name + ": " + error);
        check(th128_world_load(name.data(), name.size(), bytes.data(), bytes.size()));
        for (const auto &child : program.resource().eclIncludes)
            loadScript(child);
        return program.resource().animationIncludes;
    }
};
struct StageTables {
    // Written by prepare-stage-tables.mjs after validating the existing
    // browser preparation output. Keep these private files outside the host.
    static constexpr int types[] = {8, 18, 20, 4, 10, 23, 29, 6, 13, 16, 21, 24, 25, 30, 32, 9, 33};
    std::array<std::array<std::uint8_t, 288>, std::size(types)> profiles;
    std::array<std::uint8_t, 1228> masks;
    explicit StageTables(const std::string &content) {
        std::ifstream file(std::filesystem::path(std::u8string(content.begin(), content.end())) /
                               "runtime" / "th128-tables.bin",
                           std::ios::binary);
        if (!file)
            throw std::runtime_error(
                "TH128 requires the original bullet profiles and ice masks. Run prepare-stage-tables.mjs "
                "on your local prepared assets to create runtime/th128-tables.bin.");
        char header[8];
        file.read(header, sizeof header);
        if (!file || std::string_view(header, sizeof header) != "TH128TB1")
            throw std::runtime_error("Invalid TH128 table header");
        for (std::size_t i = 0; i < profiles.size(); ++i) {
            if (file.get() != types[i])
                throw std::runtime_error("Unexpected TH128 bullet profile");
            file.read(reinterpret_cast<char *>(profiles[i].data()), profiles[i].size());
        }
        file.read(reinterpret_cast<char *>(masks.data()), masks.size());
        if (!file || file.peek() != EOF)
            throw std::runtime_error("Unexpected TH128 table length");
    }
};
} // namespace

StageSession::~StageSession() { close(); }
void StageSession::close() {
    if (running)
        th128_world_reset();
    running = false;
    previous = 0;
}
void StageSession::start(eagler::io::tha1::Archive &archive, TitleRenderer &renderer,
                         const std::string &content, int route, int difficulty) try {
    static constexpr const char *routes[] = {"a1", "b1", "c1"};
    if (route < 0 || route >= std::size(routes) || difficulty < 0 || difficulty > 3)
        throw std::runtime_error("Invalid TH128 main route");
    const int stage = 1 + route * 5;
    const std::string prefix = routes[route];
    const auto script = "st_" + prefix + "_1.ecl", logoName = "logo_" + prefix + "_1.anm";
    th128_world_reset();
    Resources resources{archive, renderer};
    const auto names = resources.loadScript(script);
    if (names.size() < 3 || names.size() > 4)
        throw std::runtime_error("Unexpected TH128 enemy bank count");
    check(th128_world_start(script.data(), script.size(), difficulty, 34772));
    const auto logo = resources.art(30, logoName);
    check(th128_world_load_stage_intro(stage, logoName.data(), logoName.size(), logo.data(), logo.size()));
    std::vector<Bytes> enemies;
    for (const auto &name : names) {
        const auto bank = enemies.size() + 1;
        const auto &bytes = enemies.emplace_back(resources.art(bank, name));
        check(th128_world_load_enemy_anm(bank, bytes.data(), bytes.size()));
    }
    const auto text = resources.read("text.anm");
    check(th128_world_enable_geometry526(text.data(), text.size()));
    const auto bullet = resources.art(0, "bullet.anm"), player = resources.art(7, "pl00.anm");
    const auto shot = resources.read("pl00a.sht"), front = resources.art(5, "front.anm");
    const auto font = resources.read("ascii.anm"), card = resources.art(12, "card.anm");
    const auto ice = resources.art(36, "ice.anm"), message = resources.read("st_" + prefix + ".msg");
    const auto &boss = enemies[2];
    const StageTables tables(content);
    const auto &base = tables.profiles.front();
    check(th128_world_enable_bullets(base.data(), base.size(), bullet.data(), bullet.size(), 0, 400));
    check(th128_world_enable_bullet_updates(shot.data(), shot.size()));
    check(th128_world_enable_graze(0, 10000, 0x1234));
    check(th128_world_enable_player_context(player.data(), player.size(), 1, 0, 120, 0, 0, 0, 0, 0, 0));
    check(th128_world_enable_player_motion(0, 51200));
    const std::array<unsigned, 2000> groups{};
    check(th128_world_enable_player_shots(shot.data(), shot.size(), player.data(), player.size(),
                                          groups.data(), groups.size(), 0, difficulty, 0, 0, 0, 0));
    check(th128_world_enable_shot_hits(20000, 0, 0, 0, 0));
    check(th128_world_enable_rapid_shot(-1));
    check(th128_world_enable_player_death(-1));
    check(th128_world_enable_perfect_hud(front.data(), front.size()));
    check(th128_world_load_score_font(font.data(), font.size()));
    check(th128_world_enable_spells(bullet.data(), bullet.size(), boss.data(), boss.size(), text.data(),
                                    text.size(), font.data(), font.size(), card.data(), card.size(),
                                    player.data(), player.size()));
    const std::array<unsigned, 8> targets{};
    check(th128_world_enable_player_respawn(1, 0, targets.data(), targets.size()));
    check(th128_world_enable_head_power());
    check(th128_world_enable_focus_indicator());
    check(th128_world_enable_z_fire(ice.data(), ice.size(), tables.masks.data(), tables.masks.size()));
    for (std::size_t i = 1; i < tables.profiles.size(); ++i) {
        const auto &profile = tables.profiles[i];
        check(th128_world_add_bullet_profile(tables.types[i], profile.data(), profile.size()));
    }
    check(th128_world_enable_messages(message.data(), message.size(), text.data(), text.size(),
                                      player.data(), player.size(), boss.data(), boss.size()));
    check(th128_world_enable_message_front(front.data(), front.size()));
    check(th128_world_enable_route_choice(front.data(), front.size(), stage, 0, 0));
    check(th128_world_enable_stage_transition(front.data(), front.size(), stage, 0, 0, 0, 1, 0));
    running = true;
    previous = 0;
} catch (...) {
    th128_world_reset();
    running = false;
    throw;
}
int StageSession::tick(TitleRenderer &renderer, unsigned held) {
    held &= 763;
    check(th128_world_input(held, held & ~previous, previous & ~held));
    previous = held;
    check(th128_world_tick());
    if (const auto serial = th128_world_sound_begin_window()) {
        const auto window = Json::parse(th128_world_sound_window_state());
        if (th128_world_sound_ack_window(serial, window.at("count"), window.at("baseLow"),
                                         window.at("baseHigh"), window.at("epoch")) < 0)
            throw std::runtime_error(th128_world_error());
    }
    const auto *records = th128_world_bullet_draws();
    if (*th128_world_bullet_draw_error())
        throw std::runtime_error(th128_world_bullet_draw_error());
    return renderer.presentWorld(SDL_GL_GetCurrentWindow(), records);
}
} // namespace th128::sdl
