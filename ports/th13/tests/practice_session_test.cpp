#include "game/PostGameFlow.hpp"
#include "PracticeReplay.hpp"
#include <cstdlib>
#include <iostream>
namespace {
struct Results : th13::PostGamePlatform {
    th13::i32 destination = 0;
    bool practice_ended = false;
    void request_destination(th13::i32 next) override { destination = next; }
    bool request_practice_end() override {
        practice_ended = true;
        return true;
    }
    bool request_stage6_fade() override { return true; }
    void bgm(th13::i32) override {}
};
}

int main() {
    using namespace THPrac::TH13;
    practice_test::Context context;
    th13::SessionState ordinary;
    th13::HudPlayerState player;
    th13::HudScoreState score;
    th13_rep_menu_1();
    th13_patch_main(ordinary, player, score);
    if (ordinary.stage != 1 || player.extra_lives != 2 || !th13::records_practice_stage(ordinary, false)) return 1;
    const auto boss = th_sections_cba[1][1][0];
    if (boss != TH13_ST2_BOSS1) return 2;
    th13::SessionState session;
    session.stage = 2;
    session.practice_mode = 1;
    session.run_mode_flags = 0x10u;
    if (!practice_test::load(2, boss)) return 3;
    th13_patch_main(session, player, score);
    if (session.stage != 2 || player.extra_lives != 8 || player.bombs != 8 || player.power != 400 ||
        session.ending_points != 200 || th13::records_practice_stage(session, false)) return 4;
    player = {};
    th13_patch_main(session, player, score);
    if (player.power != 400) return 5;
    th13_param_reset();
    player = {};
    th13_patch_main(ordinary, player, score);
    if (player.power != 100 || !th13::records_practice_stage(ordinary, false)) return 6;
    th13::SessionState spell;
    spell.run_mode_flags = 0x20u;
    if (!practice_test::load(2, boss)) return 7;
    th13_patch_main(spell, player, score);
    if (player.power != 100 || spell.practice_mode != 0 || spell.run_mode_flags != 0x20u) return 7;
    for (int invalid : {int(boss), 10999, -1}) {
        if (!practice_test::load(1, invalid)) return 10;
        th13_patch_main(session, player, score);
        if (player.power != 100) return 11;
    }

    session.stage = 6;
    Results practice_results;
    th13::PostGameFlow practice_flow(session, player, score, practice_results);
    practice_flow.on_stage_clear();
    if (!practice_results.practice_ended || practice_results.destination != 0) return 8;

    ordinary.stage = 6;
    Results story_results;
    th13::PostGameFlow story_flow(ordinary, player, score, story_results);
    story_flow.on_stage_clear();
    for (int frame = 0; frame < 380; ++frame)
        story_flow.update();
    if (story_results.practice_ended || story_results.destination != 0xf) return 9;

    std::cout << "practice-session ok\n";
    return 0;
}
