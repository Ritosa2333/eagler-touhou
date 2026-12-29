#include "harness/test_framework.hpp"
#include "ui/touch_fixture.hpp"
#include "game/GameInput.hpp"
#include "game/StageBattle.hpp"

#include <cmath>
#include <limits>

using namespace th13;
using namespace th13test;

namespace {
struct MovementHarness {
    StagePlayerState state;
    StageBattle battle{nullptr, &state};
    GameInput input;

    MovementHarness() {
        battle.set_player_pos(0, 200);
        battle.sim.set_time_rate(1.0f);
    }

    void focus() {
        input.held = 0x08;
        auto enemy = std::make_unique<StageEnemy>();
        enemy->serial = 9999;
        enemy->script_id = 9999;
        enemy->position[0] = enemy->position[1] = 1000.f;
        battle.sim.enemies.push_back(std::move(enemy));
        state.startup_clock.set(25);
    }

    void step() { CHECK(battle.step_transition(input)); }
};

}

TEST(stagebattle_disabled_touch_does_not_move) {
    MovementHarness h;
    h.battle.touch = {0, 100.f, 300.f};
    h.step();
    CHECK_EQ(h.battle.player_x, 0.f);
    CHECK_EQ(h.battle.player_y, 200.f);
}

TEST(stagebattle_rate_limited_touch_caps_speed) {
    MovementHarness h;
    h.battle.touch = {1, 100.f, 300.f};
    h.step();
    CHECK_NEAR(h.battle.player_x, 407.f / 128.f, 1e-6);
    CHECK_NEAR(h.battle.player_y, 200.f + 407.f / 128.f, 1e-6);
    CHECK(std::hypot(h.battle.player_x, h.battle.player_y - 200.f) <= 576.f / 128.f + 1e-6);
}

TEST(stagebattle_focus_touch_caps_at_focus_speed) {
    MovementHarness h;
    h.focus();
    h.battle.touch = {1, 100.f, 300.f};
    h.step();
    CHECK_NEAR(h.battle.player_x, 181.f / 128.f, 1e-6);
    CHECK_NEAR(h.battle.player_y, 200.f + 181.f / 128.f, 1e-6);
    CHECK(std::hypot(h.battle.player_x, h.battle.player_y - 200.f) <= 256.f / 128.f + 1e-6);
}

TEST(touch_focus_and_time_rate_limit) {
    MovementHarness h;
    h.focus();
    h.battle.sim.set_time_rate(.5f);
    h.battle.touch = {1, 100.f, 200.f};
    h.step();
    CHECK_EQ(h.battle.player_x, 1.f);
    CHECK_EQ(h.battle.player_y, 200.f);
}

TEST(stagebattle_unlimited_touch_reaches_target) {
    MovementHarness h;
    h.battle.touch = {2, 100.f, 300.f};
    h.step();
    CHECK_EQ(h.battle.player_x, 100.f);
    CHECK_EQ(h.battle.player_y, 300.f);
}

TEST(stagebattle_unlimited_touch_clamps_to_playfield_bounds) {
    for (float target : {999.f, 1e30f}) {
        MovementHarness h;
        h.battle.touch = {2, target, target};
        h.step();
        CHECK_EQ(h.battle.player_x, 184.f);
        CHECK_EQ(h.battle.player_y, 432.f);
    }
}

TEST(stagebattle_keyboard_arrows_override_touch_target) {
    for (int mode : {0, 1, 2}) {
        MovementHarness h;
        h.input.held = 0x80;
        h.battle.touch = {mode, -100.f, 300.f};
        h.step();
        CHECK_EQ(h.battle.player_y, 200.f);
        CHECK_NEAR(h.battle.player_x, 576.f / 128.f, 1e-6);
    }
}

TEST(invalid_touch_target_preserves_keyboard_path) {
    MovementHarness h;
    h.input.held = 0x80;
    h.battle.touch = {2, std::numeric_limits<float>::quiet_NaN(), 300.f};
    h.step();
    CHECK_NEAR(h.battle.player_x, 576.f / 128.f, 1e-6);
}

TEST(stagebattle_death_and_deathbomb_gate_touch_motion) {
    {
        MovementHarness h;
        h.battle.player_dead = true;
        h.battle.touch = {2, 100.f, 300.f};
        h.step();
        CHECK_EQ(h.battle.player_x, 0.f);
        CHECK_EQ(h.battle.player_y, 200.f);
    }
    {
        MovementHarness h;
        h.battle.player_dead = false;
        h.battle.player_phase = StageBattle::PlayerPhase::Deathbomb;
        h.battle.player_phase_frame = 0;
        h.battle.touch = {2, 100.f, 300.f};
        h.step();
        CHECK_EQ(h.battle.player_x, 0.f);
        CHECK_EQ(h.battle.player_y, 200.f);
    }
}

TEST(stagebattle_replay_touch_sample_is_gated) {
    TouchController touch;
    auto state = play_state();
    drag(touch, state);
    auto replay = state;
    replay.context = 3;
    const TouchSample out = touch.sample(replay, 20, false, false);
    CHECK_EQ(out.motion, 0);

    MovementHarness h;
    h.battle.touch = {out.motion, out.x, out.y};
    h.step();
    CHECK_EQ(h.battle.player_x, 0.f);
    CHECK_EQ(h.battle.player_y, 200.f);
}

int main() { return th13test::run_all("touch movement"); }
