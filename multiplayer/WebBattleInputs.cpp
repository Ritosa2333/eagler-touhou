#include "BattleInputs.hpp"

// One standalone WebAssembly instance per player session. No browser transport,
// game or renderer is linked into this module.
namespace {
using namespace th19::native;
BattleInputs battle;
std::array<Input, 2> controls;
}

extern "C" {
__attribute__((export_name("start"))) bool start(Word seat, Word window) {
    if (window > 12)
        return false;
    Match match;
    // The Web sampling clock submits the neutral lead-in like other rows.
    match.rollback = window != 0;
    return battle.reset(match, seat, window ? window : 1);
}
__attribute__((export_name("put"))) bool put(Word frame, Word remote, Word keys, Word direct, float x, float y) {
    const Input input{keys, direct, x, y};
    return remote ? battle.receive(frame, input) : battle.capture(frame, input);
}
__attribute__((export_name("prepare"))) int prepare(Word frame) {
    bool speculative;
    if (!battle.prepare(frame, controls, speculative))
        return 0;
    return speculative ? 2 : 1;
}
__attribute__((export_name("held"))) Word held(Word seat) { return seat < 2 ? controls[seat].keys : 0; }
__attribute__((export_name("finish"))) bool finish(Word frame) {
    return battle.timeline.Finish(battle.core, frame, battle.decision);
}
__attribute__((export_name("dirty"))) Word dirty() { return battle.core.RollbackFrame(); }
__attribute__((export_name("rewindFrames"))) bool rewindFrames(Word first) {
    return battle.timeline.Rewind(battle.core, first, 1);
}
__attribute__((export_name("corrected"))) bool corrected(bool boundary) {
    return battle.timeline.FinishCorrection(battle.core, boundary);
}
__attribute__((export_name("confirmed"))) Word confirmed() { return battle.timeline.Confirmed(battle.core); }
}
