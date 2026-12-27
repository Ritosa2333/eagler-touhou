#include "ecl/ecl_test_fixtures.hpp"
#include "game/PracticePatch.hpp"
#include "game/PracticeSections.gen.hpp"
#include "game/StageSim.hpp"

#include <cstdio>
#include <cstdlib>

int main() {
    const auto trace = th13test::evidence_sink("practice-test.jsonl");
    const char* assets = std::getenv("TH13_TEST_ASSETS");
    if (!assets) assets = "artifacts/reference/raw";

    for (int section = 1; section <= th13::practice_section_count; ++section) {
        char stage[16];
        std::snprintf(stage, sizeof stage, "st%02d.ecl", th13::practice_sections[section].stage);
        th13::StageSim sim;
        if (!sim.load(assets, trace.c_str(), stage) ||
            !th13::patch_practice_section(sim.program, {section, 0, false}, 1)) {
            std::fprintf(stderr, "TH13 practice patch %d failed for %s: %s\n", section, stage, sim.error().c_str());
            return 1;
        }
    }

    th13::StageSim stage_two;
    if (!stage_two.load(assets, trace.c_str(), "st02.ecl") ||
        !th13::patch_practice_section(stage_two.program, {10, 0, false}, 1) || !stage_two.start())
        return 2;
    for (stage_two.frame = 1; stage_two.frame <= 300 && !stage_two.boss_main_serial; ++stage_two.frame) {
        if (!stage_two.step_frame()) {
            std::fprintf(stderr, "TH13 Stage 2 boss practice: %s\n", stage_two.error().c_str());
            return 3;
        }
    }
    if (!stage_two.boss_main_serial) return 4;
    std::puts("ok 1 - practice patches and Stage 2 boss entry");
}
