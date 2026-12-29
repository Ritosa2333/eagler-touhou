#include "harness/test_paths.hpp"
#include "ecl/ecl_test_fixtures.hpp"
#include "game/StageBattle.hpp"
#include "multiplayer/Session.hpp"
#include <eagler/gameplay/CooperativeRules.hpp>
#include <array>
#include <cstdio>
#include <cstdlib>
#include <iterator>
#include <memory>

using namespace th13;
using namespace th13test;
using namespace th13::multiplayer;

namespace {
using Buttons = std::array<u32, 3>;
constexpr u32 slow = 8, fire = 1;
struct Step {
    Buttons held, pressed, life, power;
};
constexpr Step steps[] = {
    {{slow, fire, 0}, {slow, fire, 0}, {1, 0, 0}, {0, 1, 0}},
    {{0, 0, fire}, {0, 0, fire}, {1, 0, 0}, {0, 1, 1}},
    {{slow, fire, fire}, {slow, fire, 0}, {2, 0, 0}, {0, 2, 1}},
    {{slow, fire, 0}, {0, 0, 0}, {2, 0, 0}, {0, 2, 1}},
    {{0, 0, fire}, {0, 0, fire}, {2, 0, 0}, {0, 2, 2}},
};

struct World final : EclResourceProvider, StageBattleServices {
    SessionState progress;
    HudPlayerState player;
    HudScoreState score;
    StageBattle battle;
    GameRandom visual;

    bool life_hud(i32, i32) override { return true; }
    bool bomb_hud(i32, i32) override { return true; }
    bool request_game_over() override { return true; }
    bool hud_sound(i32) override { return true; }
    bool animation(u32, const std::string& name) override {
        battle.sim.anim_list.push_back(name);
        return true;
    }
    bool read(const std::string& name, std::vector<u8>& out) override {
        if (name == "seats.ecl") {
            std::vector<u8> main;
            emit(main, 0, 23, 0, 0xff, 0, {600});
            emit(main, 0, 10, 0, 0xff, 0, {});
            out = build_scpt({{"main", main}}, {"enemy.anm", "st01enm.anm"});
            return true;
        }
        return th13test::read_asset(name, out);
    }
    bool open(int local) {
        visual.reseed(129);
        if (!battle.load(*this, "seats.ecl", 2, *this, progress, player, score) ||
            !battle.enable_seats(*this, 3, {0, 1, 2})) {
            std::fprintf(stderr, "TH13_NATIVE_ASSET_ROOT: %s\n", battle.error().c_str());
            return false;
        }
        battle.mp_local_seat = local;
        for (int seat = 0; seat < 3; ++seat) {
            auto& state = battle.seats[seat];
            state.initialized = true;
            state.phase = StagePlayerState::Phase::Active;
            state.phase_frame = 0;
            state.invulnerable = 100;
            state.x = float(seat * 6);
            state.y = 400;
            state.fixed_x = int(state.x * 128);
            state.fixed_y = int(state.y * 128);
            battle.seat_huds[seat].power = 200;
        }
        for (int i = 0; i < 24; ++i)
            if (!battle.step({})) return false;
        return true;
    }
    void check(const Step& expected) {
        for (unsigned seat = 0; seat < 3; ++seat) {
            const auto& input = battle.seat_inputs[seat];
            const auto& player = battle.seats[seat];
            CHECK_EQ(input.held, expected.held[seat]);
            CHECK_EQ(input.pressed, expected.pressed[seat]);
            CHECK_EQ(player.focus, bool(expected.held[seat] & slow));
            CHECK_EQ(!player.shots.empty(), expected.power[seat] != 0);
            CHECK_EQ(eagler::cooperative::TapCount(player.life_transfer_state), expected.life[seat]);
            CHECK_EQ(eagler::cooperative::TapCount(player.power_transfer_state), expected.power[seat]);
        }
    }
};
}

TEST(three_seat_history_edges) {
    auto world = std::make_unique<World>();
    if (!world->open(0)) { CHECK(false); return; }
    auto& battle = world->battle;
    for (const auto& step : steps) {
        std::array<Netplay::FrameInput, 3> frames{};
        for (unsigned seat = 0; seat < 3; ++seat)
            frames[seat] = Netplay::FrameInput(step.held[seat]);
        const auto menu = InputLanes::AdvanceHistory(battle, frames.data(), 3);
        CHECK_EQ(menu.held, step.held[0] | step.held[1] | step.held[2]);
        CHECK(battle.step(battle.seat_inputs[0]));
        world->check(step);
    }
}

TEST(three_seat_delayed_edges_after_rollback) {
    auto world = std::make_unique<World>();
    if (!world->open(2)) { CHECK(false); return; }
    SessionSetup setup;
    setup.version = SessionSetup::Version;
    setup.mode = 2;
    setup.session_id = 1;
    setup.player_count = 3;
    setup.local_player = 2;
    setup.selections = {0, 1, 2};
    setup.build[0] = 1;
    setup.automatic = false;
    setup.input_delay = setup.requested_delay = 1;
    const auto words = EncodeSessionSetup(setup);
    session.Stop();
    CHECK(session.Configure(words.data(), words.size()));
    session.BindWorld(&world->battle, &world->visual, nullptr);
    CHECK(session.BeginLocalSimulation());
    auto simulate = [&] {
        CHECK(session.CanSimulate());
        const auto* local = session.LocalDelayedInput();
        if (!local) { CHECK(false); return; }
        CHECK(world->battle.step(*local));
        session.OnFrameSimulated();
    };
    for (unsigned frame = 0; frame <= std::size(steps); ++frame) {
        CHECK(session.CaptureLocal(frame < std::size(steps) ? steps[frame].held[2] : 0, frame));
        session.AdvanceCapturePhase();
        if (frame > 0) {
            for (int seat : {1, 0}) {
                if (frame == 3 && seat == 1) continue;
                const auto input = Netplay::FrameInput(steps[frame - 1].held[seat]);
                CHECK(session.SubmitRemote(seat, frame, input) == Netplay::RemoteInputResult::Accepted);
            }
        }
        CHECK(session.Pump(frame));
        CHECK_EQ(session.SimFrame(), frame);
        simulate();
        if (frame == 3) {
            CHECK_EQ(eagler::cooperative::TapCount(world->battle.seats[1].power_transfer_state), 1u);
            CHECK(session.SubmitRemote(1, frame, Netplay::FrameInput(fire)) ==
                  Netplay::RemoteInputResult::RollbackRequired);
            CHECK(session.Pump(frame));
            CHECK_EQ(session.Restores(), 1u);
            CHECK_EQ(session.SimFrame(), frame);
            simulate();
        }
        if (frame) world->check(steps[frame - 1]);
    }
    session.Stop();
}
