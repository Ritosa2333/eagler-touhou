#include <eagler/netplay/FrameDriver.hpp>
#include <cstdint>

using namespace Netplay;

struct Pc98Rollback {
    RollbackCore core;
    FrameDriver::Timeline timeline;
    bool importing = false;
    bool exact = false;
    FrameDriver::Timeline::Recovery recovery = FrameDriver::Timeline::Recovery::BeforeStep;
    FrameDecision prepared{};
    std::uint32_t preparedFrame = INVALID_FRAME;
};

extern "C" {
Pc98Rollback *pc98_rollback_create(unsigned players, unsigned local, unsigned limit,
                                    unsigned held, unsigned directions, unsigned directionFrames) {
    auto *state = new Pc98Rollback;
    CoreConfig config{};
    config.playerCount = static_cast<std::uint8_t>(players);
    config.localPlayer = static_cast<std::uint8_t>(local);
    config.maxRollbackFrames = static_cast<std::uint8_t>(limit);
    config.predictableButtons = static_cast<std::uint16_t>(held);
    config.directionButtons = static_cast<std::uint16_t>(directions);
    config.maxDirectionPredictionFrames = static_cast<std::uint8_t>(directionFrames);
    config.predictAnalog = false;
    config.recheckPredictionFrontier = true;
    if (!state->core.Reset(config)) { delete state; return nullptr; }
    return state;
}
void pc98_rollback_destroy(Pc98Rollback *state) { delete state; }
static FrameInput input(unsigned buttons, unsigned mode, float x, float y, unsigned flags) {
    FrameInput value{};
    value.buttons = static_cast<std::uint16_t>(buttons);
    value.analogMode = static_cast<AnalogMode>(mode);
    value.x = x; value.y = y;
    value.unlimited = (flags & 1) != 0;
    value.touchUsed = (flags & 2) != 0;
    value.touchBomb = (flags & 4) != 0;
    return value;
}
int pc98_rollback_local(Pc98Rollback *state, unsigned frame, unsigned buttons,
                        unsigned mode, float x, float y, unsigned flags) {
    return state->core.ScheduleLocalInput(frame, input(buttons, mode, x, y, flags));
}
int pc98_rollback_remote(Pc98Rollback *state, unsigned slot, unsigned frame, unsigned buttons,
                         unsigned mode, float x, float y, unsigned flags) {
    return static_cast<int>(state->core.SubmitRemoteInput(static_cast<std::uint8_t>(slot), frame,
                                                         input(buttons, mode, x, y, flags)));
}
static int prepare(Pc98Rollback *state, unsigned frame, bool exact, bool present) {
    using Recovery = FrameDriver::Timeline::Recovery;
    state->importing = false;
    state->exact = exact;
    state->recovery = present && !state->timeline.Replaying() && state->core.HasRollbackRequest()
        ? Recovery::AfterPresent : Recovery::BeforeStep;
    state->prepared = state->timeline.Prepare(state->core, frame, exact, state->recovery);
    state->preparedFrame = state->prepared.canAdvance ? frame : INVALID_FRAME;
    return state->prepared.canAdvance;
}
int pc98_rollback_prepare(Pc98Rollback *state, unsigned frame) { return prepare(state, frame, false, false); }
int pc98_rollback_prepare_exact(Pc98Rollback *state, unsigned frame) { return prepare(state, frame, true, false); }
int pc98_rollback_prepare_present(Pc98Rollback *state, unsigned frame) { return prepare(state, frame, false, true); }
// TH04 builds one immutable worker batch ahead of the live cursor. Looking
// ahead does not authorize a commit or reserve a later live decision.
int pc98_rollback_plan(Pc98Rollback *state, unsigned frame) {
    state->preparedFrame = INVALID_FRAME;
    if (!state->timeline.Replaying() || frame < state->timeline.Next(state->core) ||
        frame >= state->timeline.ReplayEnd()) return 0;
    state->prepared = state->core.PrepareFrame(frame);
    return state->prepared.canAdvance;
}
int pc98_rollback_begin_dispatched(Pc98Rollback *state, unsigned frame) {
    if (frame != state->timeline.Next(state->core)) return 0;
    state->prepared = state->core.PrepareFrame(frame);
    state->preparedFrame = state->prepared.canAdvance ? frame : INVALID_FRAME;
    state->importing = true;
    state->exact = false;
    state->recovery = FrameDriver::Timeline::Recovery::BeforeStep;
    return state->prepared.canAdvance;
}
unsigned pc98_rollback_buttons(Pc98Rollback *state, unsigned slot) { return state->prepared.inputs[slot].buttons; }
unsigned pc98_rollback_mode(Pc98Rollback *state, unsigned slot) { return static_cast<unsigned>(state->prepared.inputs[slot].analogMode); }
float pc98_rollback_x(Pc98Rollback *state, unsigned slot) { return state->prepared.inputs[slot].x; }
float pc98_rollback_y(Pc98Rollback *state, unsigned slot) { return state->prepared.inputs[slot].y; }
unsigned pc98_rollback_flags(Pc98Rollback *state, unsigned slot) {
    const auto &value = state->prepared.inputs[slot];
    return unsigned(value.unlimited) | (unsigned(value.touchUsed) << 1) | (unsigned(value.touchBomb) << 2);
}
unsigned pc98_rollback_predicted(Pc98Rollback *state) { return state->prepared.predictedMask; }
static bool finishCorrection(Pc98Rollback *state) {
    auto &timeline = state->timeline;
    return !timeline.Replaying() || state->core.HasRollbackRequest() ||
           timeline.Next(state->core) != timeline.ReplayEnd() || timeline.FinishCorrection(state->core);
}
static bool commit(Pc98Rollback *state, unsigned frame, bool dispatched) {
    if (frame == INVALID_FRAME || state->preparedFrame != frame ||
        frame != state->timeline.Next(state->core) || (state->importing && !dispatched)) return false;
    state->preparedFrame = INVALID_FRAME;
    if (!state->timeline.Finish(state->core, frame, state->prepared, state->exact, state->recovery)) {
        // A worker can already have executed a prediction before authority
        // arrived. Record the actual decision, then repair it before release.
        // Synchronous callers must always pass the exact prepared decision.
        if (!dispatched || !state->core.MarkSimulated(frame, state->prepared)) return false;
        state->core.RefreshPredictions();
    }
    return finishCorrection(state);
}
int pc98_rollback_commit(Pc98Rollback *state, unsigned frame) { return commit(state, frame, false); }
int pc98_rollback_commit_dispatched(Pc98Rollback *state, unsigned frame) { return commit(state, frame, true); }
unsigned pc98_rollback_settled(Pc98Rollback *state) { return state->timeline.ConfirmedPrefix(state->core); }
unsigned pc98_rollback_dirty(Pc98Rollback *state) { return state->core.RollbackFrame(); }
int pc98_rollback_rewind(Pc98Rollback *state, unsigned frame) {
    if (!state->timeline.Rewind(state->core, frame, 1)) return 0;
    state->preparedFrame = INVALID_FRAME;
    return 1;
}
// TH03's charge observations can disagree even with exact keyboard input.
int pc98_rollback_rewind_auxiliary(Pc98Rollback *state, unsigned frame) {
    if (!state->timeline.Rewind(state->core, frame, 1, frame)) return 0;
    state->preparedFrame = INVALID_FRAME;
    return 1;
}
unsigned pc98_rollback_confirmed(Pc98Rollback *state, unsigned slot) { return state->core.ConfirmedThrough(static_cast<std::uint8_t>(slot)); }
int pc98_rollback_retire(Pc98Rollback *state, unsigned slot, unsigned frame) { return state->core.RetireRemoteFrom(static_cast<std::uint8_t>(slot),frame); }
void pc98_rollback_refresh(Pc98Rollback *state) { state->core.RefreshPredictions(); finishCorrection(state); }
void pc98_rollback_discard(Pc98Rollback *state, unsigned frame) { state->core.DiscardSimulatedBefore(frame); }
void pc98_rollback_set_decision(Pc98Rollback *state, unsigned slot, unsigned buttons,
                                 unsigned mode, float x, float y, unsigned flags, unsigned predicted) {
    if (!state->importing || slot >= state->core.Configuration().playerCount) return;
    state->prepared.inputs[slot] = input(buttons,mode,x,y,flags);
    if(predicted) state->prepared.predictedMask |= static_cast<std::uint8_t>(1u<<slot);
    else state->prepared.predictedMask &= static_cast<std::uint8_t>(~(1u<<slot));
}
}
