#include "game/FrameScheduler.hpp"
#include "game/ReplayFastForward.hpp"
#include "harness/test_framework.hpp"
#include <initializer_list>
using namespace th13;

TEST(replay_fast_forward) {
    for (u32 key : {0x200u, 1u, 0x201u}) {
        for (u32 frame = 0; frame < 24; ++frame) {
            CHECK(replay_fast_forward_restart(key, frame, true, false, 0, false) == (frame % 8 != 0));
            CHECK(!replay_fast_forward_restart(key, frame, false, false, 0, false));
            CHECK(!replay_fast_forward_restart(key, frame, true, true, 0, false));
            CHECK(!replay_fast_forward_restart(key, frame, true, false, 4, false));
            CHECK(!replay_fast_forward_restart(key, frame, true, false, 0, true));
        }
    }
    CHECK(!replay_fast_forward_restart(0, 1, true, false, 0, false));
    CHECK(!replay_fast_forward_restart(8, 1, true, false, 0, false));
    struct State {
        u32 consumed = 0, late = 0, held = 0x200;
        bool restart = false;
    } s;
    FrameCallback input{}, gate{}, late{};
    FrameScheduler scheduler;
    for (auto* cb : {&input, &gate, &late}) {
        cb->owner = &s;
        cb->enabled = true;
    }
    input.run = [](void* p) -> i32 {
        ++static_cast<State*>(p)->consumed;
        return 1;
    };
    gate.run = [](void* p) -> i32 {
        auto& s = *static_cast<State*>(p);
        s.restart = replay_fast_forward_restart(s.held, s.consumed, true, false, 0, false);
        return s.restart ? 3 : 1;
    };
    late.run = [](void* p) -> i32 {
        ++static_cast<State*>(p)->late;
        return 1;
    };
    scheduler.add(input, FramePass::Update, 20);
    scheduler.add(gate, FramePass::Update, 30);
    scheduler.add(late, FramePass::Update, 34);
    const auto advance = [&] {
        for (unsigned i = 0; i < 8; ++i) {
            CHECK(scheduler.update() >= 0);
            if (!s.restart) return;
        }
        CHECK(!s.restart);
    };
    advance();
    CHECK(s.consumed == 8 && s.late == 1);
    s.held = 0;
    advance();
    CHECK(s.consumed == 9 && s.late == 2);
    s.held = 1;
    advance();
    CHECK(s.consumed == 16 && s.late == 3);
}

int main() { return th13test::run_all("replay_fast_forward"); }
