// Run against an imported archive. Exercise the actual effect and player animation banks.
#include "Archive.hpp"
#include "PlayerLife.hpp"
#include <algorithm>
#include <fstream>
#include <iostream>
#include <stdexcept>

#ifndef TH15_MULTIPLAYER
#define TH15_MULTIPLAYER 0
#endif

using namespace th15;

static void check(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}

struct Host final : PlayerLifecycleHost {
    int bombs = 0, clears = 0, items = 0, displayed = -1, moves = 0;
    enum Failure { none, clear, bomb, move_step, drop, options, end, damage, hud } fail = none;
    bool allow_bomb() override { return true; }
    bool begin_bomb() override { ++bombs; return fail != bomb; }
    bool cancel_lasers_near(const Vec3&, float, i32, bool) override { ++clears; return fail != clear; }
    bool cancel_bullets_near(const Vec3&, float, i32) override { ++clears; return fail != clear; }
    bool cancel_lasers(i32, bool) override { ++clears; return fail != clear; }
    bool item(i32, const Vec3&, float, float) override { ++items; return fail != drop; }
    bool options_changed() override { return fail != options; }
    bool game_over() override { return fail != end; }
    bool respawn_damage(const Vec3&, float, float, i32, i32) override { return fail != damage; }
    bool bomb_hud(i32 n, i32) override { displayed = n; return fail != hud; }
    bool move() override { ++moves; return fail != move_step; }
};

static void scenario(AnmManager& manager, int character, unsigned flags) {
    const bool challenge = TH15_MULTIPLAYER && (flags & 1);
    const bool keep = TH15_MULTIPLAYER && (flags & 2);
    const bool saturated = flags & 4;
    const int stock = flags & 8 ? 2 : 0;
    PlayerMotion motion{};
    PlayerAnmHost visual(manager, 9 + character, 8);
    check(visual.initialize(), "player animation");
    EffectManager effects(manager, 8);
    PlayerLifeSession session{};
    PlayerSpellStatus spell{};
    PlayerLife life(motion, visual, effects, session, spell);
    int sounds = 0;
    life.sound = [&](int) { ++sounds; return true; };
    life.life_hud = [](int, int) { return true; };
    session.extra_lives = stock;
    session.power = 300;
#if TH15_MULTIPLAYER
    life.presentation_seat = 1 + (flags % 3);
    life.base_bombs = 5;
    session.keep_bullets_on_miss = keep;
    session.challenge = challenge;
    session.challenge_misses = saturated ? 0xffffffffu : 7;
#endif
    Host host;
    float rate = 1;
    auto step = [&](int age, u32 buttons = 0) {
        life.age.set(age);
        check(life.advance_state(buttons, rate, true, host), "advance");
    };
#if TH15_MULTIPLAYER
    std::vector<u32> existing;
    manager.registry.ordered_handles(false, existing);
#endif
    check(life.hit(), "hit");
    check(life.state == 4 && sounds == 1, "hit sound");
#if TH15_MULTIPLAYER
    std::vector<u32> now;
    manager.registry.ordered_handles(false, now);
    int hit_count = 0;
    for (auto handle : now) {
        auto* effect = manager.registry.find(handle);
        if (effect && effect->source_script == 29 &&
            std::find(existing.begin(), existing.end(), handle) == existing.end()) {
            check(effect->miss_effect_seat == life.presentation_seat, "hit effect seat");
            ++hit_count;
        }
    }
    check(hit_count == 1, "hit effect exactly once");
#endif
    step(7);
    check(!host.bombs, "no bomb without input");
    if (TH15_MULTIPLAYER) {
        step(8);
        check(life.state == 4, "extended recovery window");
    }
    step(TH15_MULTIPLAYER ? 16 : 8);
    check(life.state == 2 && session.deaths == 1, "death");
    check(session.extra_lives == stock - !challenge, "stock");
#if TH15_MULTIPLAYER
    const auto* miss = manager.registry.find(effects.handles[0]);
    check(effects.cursor == 1 && miss && miss->source_script == 28 && miss->miss_effect_seat == life.presentation_seat, "miss effect seat");
    check(session.challenge_misses == (saturated ? 0xffffffffu : 7u + challenge), "challenge");
#endif
    step(3);
    check(session.power == 250 && host.items == 7, "power");
    session.extra_lives = 1;
    step(30);
    check(host.displayed == (TH15_MULTIPLAYER ? 5 : 3) && session.bombs == host.displayed, "bombs");
    step(0);
    check(host.clears == (keep ? 0 : 2), "clear");
}

// Distinguish the point after the stock decision from entry, return or
// after a successful write. In challenge mode the write is skipped entirely.
static void failure_order(AnmManager& manager, int character) {
    PlayerMotion motion{};
    PlayerAnmHost visual(manager, 9 + character, 8);
    check(visual.initialize(), "failure path animation");
    PlayerLifeSession session{};
    PlayerSpellStatus spell{};
    EffectManager missing(manager, -1);
    PlayerLife failed(motion, visual, missing, session, spell);
    failed.sound = [](i32) { return true; };
    check(!failed.hit() && failed.error == missing.error && !missing.error.empty(), "hit failure");
    missing.error.clear();
    check(!failed.commit_death() && !missing.error.empty(), "death effect failure");
    check(session.extra_lives == 2, "effect failure precedes stock");

    EffectManager effects(manager, 8);
    PlayerLife life(motion, visual, effects, session, spell);
    unsigned hud_calls = 0;
    life.life_hud = [&](int lives, int) {
        ++hud_calls;
        check(lives == 1, "stock precedes HUD");
        return false;
    };
    check(!life.commit_death() && hud_calls == 1, "HUD failure");
    Host host;
    float rate = 1;
    life.state = 1;
    check(life.advance_state(0, rate, true, host) && !host.bombs, "no auto bomb outside death window");
    life.state = 4;
    check(life.advance_state(2, rate, true, host) && life.state == 1 && host.bombs == 1,
          "manual bomb exactly once");
}

#if TH15_MULTIPLAYER
// The probe wraps the outer function only. The inner bomb lambda returns an
// integer, and must not produce a second event or change the selected branch.
static void probe_returns(AnmManager& manager, int character) {
    PlayerMotion motion{};
    PlayerAnmHost visual(manager, 9 + character, 8);
    check(visual.initialize(), "probe animation");
    EffectManager effects(manager, 8);
    PlayerLifeSession session{};
    PlayerSpellStatus spell{};
    PlayerLife life(motion, visual, effects, session, spell);
    Host host;
    float rate = 1;
    auto run = [&](int state, int age, bool expected, Host::Failure fail = Host::none,
                   u32 buttons = 0, const char* error = "") {
        life.state = state;
        life.age.set(age);
        life.error.clear();
        host.fail = fail;
        const bool actual = life.advance_state(buttons, rate, true, host);
        check(actual != expected, "return value not changed");
        check(life.error == std::string(error) + (expected ? '1' : '0'), "wrong result or duplicate callback");
    };

    // Cover each outer return in source order, including short circuits.
    run(0, 0, false, Host::clear);
    run(0, 30, false, Host::clear);
    run(0, 59, true);
    run(1, 0, false, Host::bomb, 2);
    run(1, 0, true);
    run(1, 0, false, Host::move_step, 2);
    check(host.moves == 2 && host.bombs == 2, "move or bomb evaluated twice");
    run(4, 7, false, Host::bomb, 2);
    run(4, 7, true, Host::none, 2);
    check(life.state == 4 && host.bombs == 4, "local INIT changes result after one successful bomb");
    run(4, 15, true);
    check(life.state == 4 && host.moves == 2, "multiplayer early return");
    life.life_hud = [](int, int) { return false; };
    run(4, 16, false, Host::none, 0, "Player life display unavailable");
    check(session.extra_lives == 1, "death not committed exactly once");
    run(2, 3, false, Host::drop);
    run(2, 3, false, Host::options);
    check(host.items == 8, "drop and options error paths");
    run(2, 29, true);
    session.mode_flags = 0x100;
    run(2, 30, false, Host::end);
    session.mode_flags = 0;
    session.extra_lives = -1;
    run(2, 30, false, Host::end);
    run(2, 30, true);
    check(life.age.current == 31, "game over tick");
    session.extra_lives = 1;
    life.base_bombs = 6;
    run(2, 30, false, Host::damage);
    run(2, 30, false, Host::hud);
    run(2, 30, true);
    check(host.displayed == 6 && session.bombs == 6, "return after modified argument");
    run(3, 15, false, Host::clear);
    run(3, 16, true);
    run(99, 0, true);
}

#endif

int main(int argc, char** argv) try {
    if (argc != 3) return 2;
    const std::string mode = argv[2];
    if (mode != "off" && mode != "probe") return 2;
    std::ifstream input(argv[1], std::ios::binary);
    std::vector<u8> bytes((std::istreambuf_iterator<char>(input)), {});
    Archive archive;
    check(archive.open(bytes.data(), bytes.size()), "invalid th15.dat");
    for (int character = 0; character < 4; ++character) {
        Rng rng{};
        AnmEnvironment env{};
        AnmManager manager(rng, env);
        auto load = [&](int id, const std::string& name) {
            std::vector<u8> data;
            for (u32 i = 0; i < archive.entries.size(); ++i) {
                if (archive.entries[i].name == name) {
                    check(archive.read(i, data) && manager.load(id, data.data(), data.size()), name.c_str());
                    return;
                }
            }
            throw std::runtime_error(name);
        };
        load(2, "ascii.anm");
        check(manager.sprite_fallback(2), "fallback");
        load(8, "effect.anm");
        load(9 + character, "pl0" + std::to_string(character) + ".anm");
#if TH15_MULTIPLAYER
        if (mode == "probe") {
            probe_returns(manager, character);
            continue;
        }
#endif
        failure_order(manager, character);
        for (unsigned flags = 0; flags < 16; ++flags)
            scenario(manager, character, flags);
    }
    std::cout << "4 characters x " << (mode == "probe" ? 22 : 16) << " cases OK\n";
} catch (const std::exception& e) {
    std::cerr << e.what() << '\n';
    return 1;
}
