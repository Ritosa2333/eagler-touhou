#include "harness/test_framework.hpp"
#include "touch_fixture.hpp"

using namespace th13test;

TEST(touch_disabled_produces_no_motion_or_actions) {
    TouchController touch;
    touch.enabled = false;
    const auto state = play_state();
    drag(touch, state);
    const TouchSample out = touch.sample(state, 20, false, false);
    CHECK_EQ(out.motion, 0);
    CHECK(!out.keys[90]);
    CHECK(!out.keys[16]);
    CHECK(!touch.active());
}

TEST(touch_keyboard_arrows_take_movement_ownership) {
    TouchController touch;
    const auto state = play_state();
    drag(touch, state);
    CHECK(touch.active());
    const TouchSample out = touch.sample(state, 20, false, true);
    CHECK_EQ(out.motion, 0);
    CHECK(!touch.active());
}

TEST(touch_death_and_replay_context_gate_motion) {
    TouchController touch;
    auto state = play_state();
    drag(touch, state);
    CHECK(touch.sample(state, 20, false, false).motion != 0);

    auto dead = state;
    dead.ready = false;
    const TouchSample dead_out = touch.sample(dead, 30, false, false);
    CHECK_EQ(dead_out.motion, 0);
    CHECK(!dead_out.keys[90]);

    TouchController replay;
    auto play = play_state();
    drag(replay, play);
    replay.controls(true, true, 0, 0, 32767, 0);
    const auto held = replay.sample(play, 20, false, false);
    CHECK(held.motion != 0);
    CHECK(held.keys[90]);
    CHECK(held.keys[16]);
    auto replay_state = play;
    replay_state.context = 3;
    const TouchSample replay_out = replay.sample(replay_state, 30, false, false);
    CHECK_EQ(replay_out.motion, 0);
    CHECK(!replay_out.keys[90]);
    CHECK(!replay_out.keys[16]);
    CHECK(!replay_out.keys[37]);
    CHECK(!replay_out.keys[38]);
    CHECK(!replay_out.keys[39]);
    CHECK(!replay_out.keys[40]);
}

TEST(touch_preserves_drag_during_death_and_deathbomb) {
    TouchController touch;
    auto play = play_state();
    drag(touch, play);
    CHECK(touch.sample(play, 20, false, false).motion != 0);

    auto deathbomb = play;
    deathbomb.ready = false;
    deathbomb.retain_motion = true;
    touch.pointer(1, 1, .7f, .7f, 30, deathbomb, false);
    const TouchSample blocked = touch.sample(deathbomb, 40, false, false);
    CHECK_EQ(blocked.motion, 0);
    CHECK(touch.active());

    auto active = play;
    touch.pointer(1, 1, .8f, .8f, 50, active, false);
    const TouchSample resumed = touch.sample(active, 60, false, false);
    CHECK(resumed.motion != 0);
    CHECK(touch.active());

    TouchController dying;
    auto p = play_state();
    drag(dying, p);
    CHECK(dying.sample(p, 20, false, false).motion != 0);
    auto dead = p;
    dead.ready = false;
    dead.retain_motion = false;
    CHECK_EQ(dying.sample(dead, 30, false, false).motion, 0);
    CHECK(dying.active());
    p.x = 37;
    p.y = 397;
    const auto respawn = dying.sample(p, 40, false, false);
    CHECK(respawn.motion != 0);
    CHECK_EQ(respawn.x, p.x);
    CHECK_EQ(respawn.y, p.y);
    CHECK(dying.active());
}

TEST(touch_cancel_and_reset_have_distinct_control_semantics) {
    TouchController touch;
    touch.mode = 2;
    touch.controls(true, true, 0, 0, 32767, 0);
    const auto state = play_state();
    const TouchSample held = touch.sample(state, 10, false, false);
    CHECK(held.keys[90]);
    CHECK(held.keys[16]);
    CHECK(held.keys[39]);

    touch.cancel();
    const TouchSample after_cancel = touch.sample(state, 20, false, false);
    CHECK(after_cancel.keys[90]);
    CHECK(!after_cancel.keys[16]);
    CHECK(!after_cancel.keys[39]);

    touch.reset();
    const TouchSample after_reset = touch.sample(state, 30, false, false);
    CHECK(!after_reset.keys[90]);
    CHECK(!after_reset.keys[16]);
    CHECK(!after_reset.keys[37]);
    CHECK(!after_reset.keys[38]);
    CHECK(!after_reset.keys[39]);
    CHECK(!after_reset.keys[40]);
}

TEST(touch_cancelled_contact_preserves_drag_without_arming_a_double_tap) {
    TouchController t;
    t.two_finger = t.double_tap = true;
    const auto s = play_state();
    drag(t, s);
    t.pointer(0, 2, .8f, .5f, 11, s, false);
    CHECK(t.sample(s, 12, false, false).keys[16]);
    t.pointer(3, 2, 0, 0, 13, s, false);
    t.pointer(2, 2, .8f, .5f, 14, s, false);
    t.pointer(1, 1, .65f, .6f, 15, s, false);
    auto moved = t.sample(s, 16, false, false);
    CHECK(!moved.keys[16]);
    CHECK(moved.motion && moved.x > 90);
    t.pointer(0, 2, .8f, .5f, 17, s, false);
    CHECK(!t.sample(s, 18, false, false).keys[88]);
    t.pointer(2, 2, .8f, .5f, 19, s, false);
    t.pointer(0, 3, .8f, .5f, 20, s, false);
    t.pointer(3, 1, 0, 0, 21, s, false);
    auto bomb = t.sample(s, 22, false, false);
    CHECK(!bomb.motion && bomb.keys[88]);
}

TEST(touch_interrupted_menu_action_does_not_confirm_or_escape) {
    TouchController t;
    TouchState menu;
    t.pointer(0, 1, .5f, .5f, 1, menu, false);
    t.pointer(0, 2, .5f, .5f, 2, menu, false);
    t.pointer(3, 2, 0, 0, 3, menu, false);
    t.pointer(2, 1, .5f, .5f, 4, menu, false);
    const auto out = t.sample(menu, 5, false, false);
    CHECK(!out.keys[90] && !out.keys[27]);
}

TEST(touch_unlimited_reports_unlimited_motion) {
    TouchController touch;
    touch.unlimited = true;
    const auto state = play_state();
    drag(touch, state);
    const TouchSample out = touch.sample(state, 20, false, false);
    CHECK_EQ(out.motion, 2);
}

TEST(touch_pause_context_blocks_actions_without_losing_fire) {
    TouchController t;
    t.controls(true, false, 0, 0, 0, 0);
    auto s = play_state();
    CHECK(t.sample(s, 1, false, false).keys[90]);
    auto paused = s;
    paused.context = 0;
    paused.ready = false;
    auto p = t.sample(paused, 2, false, false);
    CHECK(!p.keys[90]);
    auto resumed = play_state();
    CHECK(t.sample(resumed, 3, false, false).keys[90]);
    auto retry = resumed;
    retry.instance = 8;
    CHECK(t.sample(retry, 4, false, false).keys[90]);
}

TEST(touch_four_finger_pause_survives_gesture_cleanup) {
    TouchController t;
    auto s = play_state();
    for (int id = 1; id <= 4; ++id)
        t.pointer(0, id, .5f, .5f, id, s, false);
    CHECK(t.sample(s, 5, false, false).keys[27]);
    CHECK(!t.active());
}

TEST(touch_menu_tap_confirms_without_auto_fire) {
    TouchController t;
    t.controls(true, false, 0, 0, 0, 0);
    TouchState menu;
    CHECK(!t.sample(menu, 1, false, false).keys[90]);
    t.pointer(0, 1, .5f, .5f, 2, menu, false);
    t.pointer(2, 1, .5f, .5f, 3, menu, false);
    CHECK(t.sample(menu, 4, false, false).keys[90]);
    CHECK(t.sample(play_state(), 5, false, false).keys[90]);
}

int main() { return th13test::run_all("Touch input"); }
