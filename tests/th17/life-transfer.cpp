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
    unsigned game_overs = 0;
    bool game_over() override { ++game_overs; return true; }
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

    fixture.reset();
    for (unsigned seat = 0; seat < 3; ++seat) fixture.place(seat, -1, 0, seat != 0);
    auto& battle = *fixture.world->battle;
    auto& pilot = battle.pilot(0);
    pilot.life.state = 2;
    pilot.life.age.set(30);
    fixture.step(0);
    if (!fixture.ghost(0)) throw std::runtime_error("The last pilot did not become a ghost");
    for (int n = 1; n < 179; ++n) fixture.step(0);
    auto& output = fixture.world->output;
    if (output.game_overs) throw std::runtime_error("Game Over before the rescue window ended");
    multiplayer::FrameImage rescue;
    battle.save_rollback(rescue);
    fixture.place(2, 0, 0, false);
    fixture.step(0);
    if (output.game_overs) throw std::runtime_error("A rescued team reached Game Over");
    fixture.place(2, -1, 0, true);
    fixture.step(0);
    if (output.game_overs) throw std::runtime_error("Revival did not reset the team wipe countdown");
    if (!rescue.restore()) throw std::runtime_error("Could not restore the team wipe countdown");
    fixture.step(0);
    if (output.game_overs != 1) throw std::runtime_error("Game Over missing on frame 180");
    fixture.step(0);
    if (output.game_overs != 1) throw std::runtime_error("Game Over repeated on frame 181");

    // Challenge misses keep the pilot in the game even at zero stock.
    for (bool keep_bullets : {false, true}) {
        fixture.reset();
        auto& team = *fixture.world->battle;
        for (unsigned seat = 0; seat < 3; ++seat) {
            fixture.place(seat, 0, 0, false);
            auto& member = team.pilot(seat);
            member.session.enable_challenge(keep_bullets);
            if (!member.life.commit_death()) throw std::runtime_error(member.life.error);
        }
        for (unsigned n = 0; n < 220; ++n) fixture.step(0);
        if (fixture.world->output.game_overs) throw std::runtime_error("Challenge misses ended the run");
        for (unsigned seat = 0; seat < 3; ++seat)
            if (fixture.ghost(seat) || fixture.lives(seat) != 0)
                throw std::runtime_error("Challenge miss retired a pilot");
    }
}
