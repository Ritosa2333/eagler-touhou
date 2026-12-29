#include "harness/test_framework.hpp"

#include "sdl/StageTransitionClock.hpp"

using namespace th13;
using namespace th13::sdl;

TEST(loader_completion_clears_only_42b990_bit2) {
    CHECK_EQ(stage_loader_completed_scene_flags(kStageLoaderSceneFlag), 0u);
    CHECK_EQ(stage_loader_completed_scene_flags(0x4004u), 0x4000u);
    CHECK_EQ(stage_loader_completed_scene_flags(0x4014u), 0x4010u);
    CHECK_EQ(stage_loader_completed_scene_flags(0u), 0u);
}

TEST(kind5_exit_fade_freezes_through_loader_gate_then_ticks) {
    CHECK(stage_loading_holds_game_fade(5, 4u));
    CHECK(stage_loading_holds_game_fade(5, 1u));
    CHECK(!stage_loading_holds_game_fade(5, 0u));
    CHECK(!stage_loading_holds_game_fade(0, 4u));
    CHECK(!stage_loading_holds_game_fade(0, 0u));
    CHECK(!stage_loading_holds_game_fade(5, stage_loader_completed_scene_flags(kStageLoaderSceneFlag)));
}

TEST(replay_restore_waits_for_worker_entry_and_the_sixty_millisecond_delay) {
    CHECK(!stage_loader_restore_ready(1));
    CHECK(!stage_loader_restore_ready(5));
    CHECK(stage_loader_restore_ready(6));
}

TEST(browser_replay_loader_uses_elapsed_time_across_catch_up_passes) {
    ReplayStageLoaderClock loader;
    loader.start(1000.0);
    CHECK(!loader.restore_ready(7, 1003.0));
    CHECK(!loader.restore_ready(9, 1059.99));
    CHECK(loader.restore_ready(3, 1060.0));
    CHECK(loader.restore_ready(3, 1080.0));
    loader.start(2000.0);
    CHECK(!loader.restore_ready(7, 2016.0));
}

TEST(manually_stepped_replay_keeps_a_deterministic_worker_delay) {
    ReplayStageLoaderClock loader;
    loader.start(ReplayStageLoaderClock::kUnpaced);
    CHECK(!loader.restore_ready(5, ReplayStageLoaderClock::kUnpaced));
    CHECK(loader.restore_ready(6, ReplayStageLoaderClock::kUnpaced));
}

TEST(new_run_and_retry_reset_points_like_42b990_dcc30_nonzero) {
    constexpr i32 init[6] = {500000, 1000000, 1500000, 2000000, 2000000, 10000000};
    constexpr i32 cap[6] = {10000000, 25000000, 50000000, 50000000, 50000000, 100000000};
    for (i32 difficulty = 0; difficulty < 6; ++difficulty) {
        i32 score = 987654, max_point = 7, max_point_cap = 8, graze = 9;
        run_entry_reset_points(false, difficulty, score, max_point, max_point_cap, graze);
        CHECK_EQ(score, 0);
        CHECK_EQ(max_point, init[difficulty]);
        CHECK_EQ(max_point_cap, cap[difficulty]);
        CHECK_EQ(graze, 0);
    }
}

TEST(next_stage_continuation_preserves_points_and_never_rewrites_cap) {
    i32 score = 7858841, max_point = 1095980, max_point_cap = 25000000, graze = 4321;
    run_entry_reset_points(true, 1, score, max_point, max_point_cap, graze);
    CHECK_EQ(score, 7858841);
    CHECK_EQ(max_point, 1095980);
    CHECK_EQ(max_point_cap, 25000000);
    CHECK_EQ(graze, 4321);
    run_entry_reset_points(true, 99, score, max_point, max_point_cap, graze);
    CHECK_EQ(score, 7858841);
    CHECK_EQ(max_point, 1095980);
    CHECK_EQ(max_point_cap, 25000000);
    CHECK_EQ(graze, 4321);
}

int main() { return th13test::run_all("stage transition clock"); }
