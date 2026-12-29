#include "FrameImage.hpp"
#include "Archive.hpp"
#include "GameInput.hpp"
#include "StageAssets.hpp"
#include "SpellRecords.hpp"
#include "../runtime/cooperative-life-cases.hpp"
#include <fstream>
#include <iterator>
#include <memory>

namespace {
using namespace th17;

struct Files final : AssetSource {
    Archive archive;
    std::vector<u8> data;
    explicit Files(const char* path) {
        std::ifstream file(path, std::ios::binary);
        data.assign(std::istreambuf_iterator<char>(file), {});
        if (data.empty() || !archive.open(data.data(), u32(data.size())))
            throw std::runtime_error("Expected a TH17 archive");
    }
    bool read(const std::string& name, std::vector<u8>& out) override {
        for (u32 i = 0; i < archive.entries.size(); ++i)
            if (archive.entries[i].name == name) return archive.read(i, out);
        return false;
    }
};

// No device or UI is needed. The production owners still advance the players,
// animations, item pool and life stocks together at the usual frame priorities.
struct Presentation final : BattleWorldServices {
    bool audio(i32, float, PlayerShots::SoundAction, bool) override { return true; }
    bool life_hud(i32, i32) override { return true; }
    bool bomb_hud(i32, i32) override { return true; }
    bool game_over() override { return false; }
    bool notice(i32) override { return true; }
    bool popup(const Vec3&, i32, u32) override { return true; }
    bool trophy(i32) override { return true; }
    bool scene_message(i32) override { return false; }
    bool message_complete(bool&) override { return false; }
    bool dialogue_present() const noexcept override { return false; }
    bool spell_background_visible(bool) override { return true; }
    bool spell_prepare_hud(bool) override { return true; }
    bool spell_title(AnmVm&, const std::string&) override { return true; }
    bool spell_result(i32, bool) override { return true; }
    bool chapter(i32) override { return false; }
    bool boss_segment(i32, i32, float, u32) override { return false; }
    bool boss_segments(i32) override { return false; }
    bool stage_logo() override { return false; }
    bool background_interrupt(i32) override { return false; }
};

struct World {
    Rng visual{417, 0, 0};
    AnmEnvironment environment;
    AnmManager animations{visual, environment};
    StageAssets assets;
    Presentation output;
    GameInput keys;
    SpellRecords spells;
    std::unique_ptr<GameBattle> battle;
    explicit World(Files& files) : assets(files, animations) {
        environment.game_rng = {417, 0, 0};
        if (!assets.load(1, 0, 0)) throw std::runtime_error(assets.error);
        battle = std::make_unique<GameBattle>(animations, environment, environment.game_rng, visual,
            output, assets.scripts, assets.shots, 0, assets.battle_resources());
        if (!battle->initialize()) throw std::runtime_error(battle->error);
        if (!battle->configure_hud({}, assets.hud_resources()) || !battle->configure_spell(spells, assets.spell_resources()))
            throw std::runtime_error(battle->error);
        for (int seat = 1; seat < 3; ++seat)
            if (!battle->add_coop_player(assets.shots, 0, 0, assets.player))
                throw std::runtime_error(battle->error);
        if (!battle->initialize_partner_hud()) throw std::runtime_error(battle->error);
    }
};

struct Fixture {
    Files files;
    std::unique_ptr<World> world;
    explicit Fixture(const char* path) : files(path) {}
    void reset() {
        world.reset();
        world = std::make_unique<World>(files);
    }
    void place(unsigned seat, int count, int x, bool ghost) {
        auto& battle = *world->battle;
        auto& p = battle.pilot(seat);
        p.session.extra_lives = count;
        p.life.state = 1;
        p.life.age.set(60);
        p.life.invulnerability.set(300);
        p.motion.position_fixed = {x * 128, 400 * 128};
        p.motion.position = {float(x), 400, 0};
        battle.restore_pilot_stock(seat, 0, ghost);
    }
    void step(unsigned mask) {
        BattleFrame frame;
        world->keys.update(mask & 1 ? 8 : 0);
        frame.held = world->keys.held;
        frame.pressed = world->keys.pressed;
        for (unsigned seat = 1; seat < 3; ++seat)
            if (mask & (1u << seat)) frame.partners[seat-1].held = 8;
        if (!world->battle->step(frame)) throw std::runtime_error(world->battle->error);
    }
    int lives(unsigned seat) { return world->battle->pilot(seat).session.extra_lives; }
    bool ghost(unsigned seat) { return world->battle->pilot_ghost(seat); }
};
}

int main(int argc, char** argv) {
    if (argc != 2) return 2;
    Fixture fixture(argv[1]);
    eagler::test::CheckLifeTransfers(fixture);
    multiplayer::FrameImage frame;
    eagler::test::CheckCorrectedLifeTransfer(fixture, [&] {
        frame.save(fixture.world->keys);
        fixture.world->battle->save_rollback(frame);
    }, [&] {
        if (!frame.restore()) throw std::runtime_error("TH17 could not restore the fourth press");
    });
}
