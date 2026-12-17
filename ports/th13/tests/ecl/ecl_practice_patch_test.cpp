#include "../PracticeReplay.hpp"

#include "ecl_test_fixtures.hpp"

#include <cstdio>
#include <cstdlib>
#include <set>

namespace {
bool load_fixture(th13::StageSim& sim, int stage) {
    using namespace th13;
    using namespace th13test;
    constexpr u32 sizes[7][4] = {
        {36236, 2664, 22084}, {31460, 2664, 7892, 20600}, {27536, 2664, 11168, 35964},
        {35148, 2664, 11056, 37636}, {25916, 2664, 10072, 35068}, {20136, 2664, 54872},
        {20344, 2664, 12760, 70492},
    };
    sim.gvars.sim = &sim;
    sim.commands.sim = &sim;
    for (auto size : sizes[stage - 1]) {
        if (!size) break;
        auto data = build_scpt({});
        if (stage == 2 && sim.program.files.empty()) {
            constexpr u32 patch = 0x7718, target = 0x7a5c;
            std::vector<u8> boss, main;
            emit(boss, 0, 10, 0, 255, 0, {});
            const auto entry = u32(build_scpt({{"Boss", boss}, {"main", {}}}).size());
            auto pad = [&](u32 end) {
                const std::vector<u8> zeros(end - entry - main.size() - sizeof(EclInstruction));
                emit(main, 0, 10, 0, 255, 0, {}, zeros.data(), u32(zeros.size()));
            };
            emit(main, 0, 12, 0, 255, 0, {patch - entry, 0});
            pad(patch);
            pad(target);
            emit(main, 60, 300, 0, 255, 0, {8, 0x73736f42, 0, 0, 0, 100, 0, 0});
            pad(size);
            data = build_scpt({{"Boss", boss}, {"main", main}});
        } else {
            data.resize(size);
        }
        if (sim.program.attach(data.data(), u32(data.size())) < 0) return false;
    }
    return true;
}
}

int main() {
    using namespace THPrac::TH13;
    practice_test::Context context;
    const char* assets = std::getenv("TH13_TEST_ASSETS");
    if (!assets && std::filesystem::exists("artifacts/reference/raw")) assets = "artifacts/reference/raw";
#ifdef _WIN32
    const char* sink = "NUL";
#else
    const char* sink = "/dev/null";
#endif
    std::set<int> covered;
    auto apply = [&](th13::StageBattle& battle, int stage, int section) {
        char file[16];
        std::snprintf(file, sizeof file, "st%02d.ecl", stage);
        th13::SessionState session;
        session.stage = stage;
        session.difficulty = 1;
        session.practice_mode = 1;
        session.run_mode_flags = 0x10u;
        if (!practice_test::load(stage, section)) return false;
        th13::HudPlayerState player;
        th13::HudScoreState score;
        th13_patch_main(session, player, score);
        const bool loaded = assets ? battle.sim.load(assets, sink, file) : load_fixture(battle.sim, stage);
        if (player.power != 400 || !loaded || !th13_game_start(battle, session)) {
            std::fprintf(stderr, "TH13 practice patch %d failed for %s: %s\\n", section, file, battle.sim.error().c_str());
            return false;
        }
        return true;
    };
    for (int stage = 1; stage <= 7; ++stage) {
        for (const auto& group : th_sections_cba[stage - 1]) {
            for (auto id : group) {
                if (!id || !covered.insert(id).second) continue;
                auto battle = std::make_unique<th13::StageBattle>();
                if (!apply(*battle, stage, id)) return 1;
            }
        }
    }
    if (covered.size() + 1 != std::size(th_sections_bgm)) return 5;
    auto battle = std::make_unique<th13::StageBattle>();
    auto& stage_two = battle->sim;
    if (!apply(*battle, 2, TH13_ST2_BOSS1) || !stage_two.start()) return 2;
    for (stage_two.frame = 1; stage_two.frame <= 300 && stage_two.boss_main_serial == 0xFFFFFFFFu; ++stage_two.frame) {
        if (!stage_two.step_frame()) {
            std::fprintf(stderr, "TH13 Stage 2 boss practice: %s\n", stage_two.error().c_str());
            return 3;
        }
    }
    if (stage_two.boss_main_serial == 0xFFFFFFFFu) return 4;
    std::puts("TH13 practice patches and Stage 2 boss entry passed");
}
