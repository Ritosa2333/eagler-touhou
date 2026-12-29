#include "Controls.hpp"
#include <cstdio>
#include <stdexcept>

namespace {
void Check(bool valid, const char* reason) {
    if (!valid) throw std::runtime_error(reason);
}
}

int main() {
    using namespace th03::host;
    for (unsigned second : {104, 584}) {
        MatchControls game;
        const auto [input, menu] = game.Prepare({516, second}, 0, 9, true, false);
        Check(input.first == 36 && input.second == 40 && input.system == 36, "Lost one lane");
        Check(input.charge == (second == 104 ? 2 : 0), "Second charge bit lost");
        Check(menu.seat == -1, "Unexpected pause");
    }
    MatchControls game;
    for (unsigned i = 0; i < 5; ++i) {
        const auto input = game.Prepare({i == 0 ? 512u : 0u, i == 1 ? 32u : 0u}, i, 3, true, false).input;
        Check(input.first == (i == 4 ? 32 : 0) && input.second == 0, "Two selection clocks share a counter");
    }
    Check(game.Prepare({}, 5, 3, true, false).input.second == 32, "Lost second seat tap");
    game.Prepare({0,128}, 6, 9, true, false);
    const auto before = game;
    game.Prepare({0,2}, 7, 9, true, false);
    const auto surrendered = game.Prepare({0,256}, 8, 9, true, false);
    Check(surrendered.menu.seat == 1 && surrendered.menu.action == 2, "Round forfeit not attributed to owner");
    Check(surrendered.input.second == 0 && surrendered.input.system == 0, "Pause input leaked to core");
    game = before;
    game.Prepare({0,128}, 7, 9, true, false);
    Check(game.pause.owner == 1 && !game.pause.choice, "Held pause edge after restore");
    SoloControls solo;
    for (unsigned i = 0; i < 8; ++i)
        Check(solo.Prepare(512,9,1).first == (i % 4 ? 0 : 32), "Wrong rapid cadence");
    Check(solo.Prepare(544,9,1).charge == 1, "Charge missing");
    for (int i = 0; i < 3; ++i) Check(!solo.Prepare(512,9,1).first, "Charge release too early");
    Check(solo.Prepare(512,9,1).first == 32, "Rapid did not resume");
    Check(solo.Prepare(512,1,1).first == 32 && solo.Prepare(512,9,1).first == 32, "Scene transition did not reset");
    std::puts("Both seats, pause and charge OK");
}
