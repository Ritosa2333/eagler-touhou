#include "BattleInputs.hpp"
#include <limits>
#include <stdexcept>

using namespace th19::native;

namespace {
void check(bool ok, const char *message) {
    if (!ok)
        throw std::runtime_error(message);
}
void exercise(Word seat) {
    Match match;
    BattleInputs battle;
    std::array<Input, 2> row{};
    bool speculative;
    const auto peer = 1 - seat;
    auto step = [&](Word frame, Input expected, bool tentative) {
        check(battle.prepare(frame, row, speculative), "unexpected wait");
        check(speculative == tentative, "a hole lost its checkpoint");
        check(row[seat] == Input{1} && row[peer] == expected, "wrong held buttons or axes");
        check(battle.timeline.Finish(battle.core, frame, battle.decision), "recording failed");
    };
    check(battle.reset(match, seat), "could not start");
    for (Word frame = 0; frame < 16; ++frame)
        check(battle.capture(frame, {1}), "capture failed");
    // The next direction after three short taps releases after its third tick.
    for (Word frame = 0; frame < 7; ++frame) {
        const Input input{(frame & 1) ? 1u : 17u};
        check(battle.receive(frame, input), "missing direction sample");
        step(frame, input, false);
    }
    step(7, {17}, true);
    step(8, {17}, true);
    step(9, {1}, true);
    // Keep an already exact future row speculative while frame 7 is missing.
    const Input direct{1 | 4 | 1024, 1, -17.5f, 24.125f};
    check(battle.receive(10, direct), "future input rejected");
    step(10, direct, true);
    check(battle.timeline.Confirmed(battle.core) == 6, "crossed a gap");
    check(battle.receive(7, {17}) && battle.receive(8, {17}) && battle.receive(9, {17}), "late input failed");
    check(battle.core.RollbackFrame() == 9, "wrong first changed tick");
    check(battle.timeline.Rewind(battle.core, 9, 1), "rewind failed");
    step(9, {17}, false);
    check(battle.timeline.Confirmed(battle.core) == Netplay::INVALID_FRAME, "published partial replay");
    step(10, direct, false);
    check(battle.timeline.FinishCorrection(battle.core), "replay did not close");
    check(battle.timeline.Confirmed(battle.core) == 10, "missing corrected input");
    step(11, {1}, true); // no new touch delta, bomb or pause
    check(battle.receive(11, {1}) && !battle.core.HasRollbackRequest(), "neutral edges forced a rewind");

    match.rollback = false;
    match.delay = 2;
    check(battle.reset(match, seat), "could not open delayed match");
    check(battle.capture(2, {1}), "delayed capture failed");
    for (Word frame = 0; frame < 2; ++frame) {
        check(battle.prepare(frame, row, speculative) && !speculative && row[0] == Input{} && row[1] == Input{},
              "non-neutral delay");
        check(battle.timeline.Finish(battle.core, frame, battle.decision), "delay frame failed");
    }
    check(!battle.prepare(2, row, speculative), "predicted in strict mode");
    check(battle.receive(2, direct), "direct input failed");
    step(2, direct, false);
}
} // namespace

int main() {
    check(!BattleInputs::valid({65536}) && !BattleInputs::valid({0, 2}) &&
              !BattleInputs::valid({0, 1, std::numeric_limits<float>::quiet_NaN(), 0}),
          "invalid T19N input accepted");
    for (Word seat : {0u, 1u})
        exercise(seat);
}
