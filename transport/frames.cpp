#include <eagler/netplay/FrameDriver.hpp>

// TH128 already authenticates and routes JSON messages in its room owner.
// Each epoch has its own history, including while the next stage is opening.
namespace {
struct Frames {
    Netplay::RollbackCore core;
    Netplay::FrameDriver::Timeline timeline;
    Netplay::FrameDecision decision;
    unsigned prepared = Netplay::INVALID_FRAME;
};
}

extern "C" {
Frames* th128_frames_create(unsigned players, unsigned seat, unsigned delay, unsigned window) {
    if (players < 2 || players > 3 || seat >= players || delay > 8 || window > 2) return nullptr;
    Netplay::CoreConfig config;
    config.playerCount = players;
    config.localPlayer = seat;
    config.inputDelay = delay;
    config.allowPrediction = window != 0;
    config.maxRollbackFrames = window ? window : 1;
    config.predictableButtons = 763;
    config.predictAnalog = false;
    config.recheckPredictionFrontier = true;
    auto* state = new Frames;
    if (!state->core.Reset(config)) { delete state; return nullptr; }
    // Every seat contributes the same neutral lead-in without sending it.
    for (unsigned frame = 0; frame < delay; ++frame)
        for (unsigned remote = 0; remote < players; ++remote)
            if (remote != seat) state->core.SubmitRemoteInput(remote, frame, {});
    return state;
}
void th128_frames_close(Frames* state) { delete state; }
bool th128_frames_put(Frames* state, unsigned seat, unsigned frame, unsigned keys) {
    const auto& config = state->core.Configuration();
    if (seat >= config.playerCount || frame < config.inputDelay || (keys & ~763u)) return false;
    const Netplay::FrameInput input(keys);
    if (seat == config.localPlayer)
        return state->core.ScheduleLocalInput(frame - config.inputDelay, input);
    using Result = Netplay::RemoteInputResult;
    const auto result = state->core.SubmitRemoteInput(seat, frame, input);
    return result == Result::Accepted || result == Result::Duplicate ||
           result == Result::PredictionCorrect || result == Result::RollbackRequired;
}
bool th128_frames_prepare(Frames* state, unsigned frame, bool exact) {
    state->decision = state->timeline.Prepare(state->core, frame, exact);
    state->prepared = state->decision.canAdvance ? frame : Netplay::INVALID_FRAME;
    return state->decision.canAdvance;
}
unsigned th128_frames_buttons(Frames* state, unsigned seat) {
    return seat < state->core.Configuration().playerCount ? state->decision.inputs[seat].buttons : 0;
}
bool th128_frames_finish(Frames* state, unsigned frame) {
    if (state->prepared != frame || !state->timeline.Finish(state->core, frame, state->decision))
        return false;
    state->prepared = Netplay::INVALID_FRAME;
    if (state->timeline.Replaying() && state->timeline.Next(state->core) == state->timeline.ReplayEnd())
        return state->timeline.FinishCorrection(state->core);
    return true;
}
unsigned th128_frames_dirty(Frames* state) { return state->core.RollbackFrame(); }
bool th128_frames_rewind(Frames* state, unsigned frame) {
    return state->timeline.Rewind(state->core, frame, 1);
}
unsigned th128_frames_confirmed(Frames* state) { return state->timeline.Confirmed(state->core); }
}
