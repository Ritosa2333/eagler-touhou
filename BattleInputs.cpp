#include "BattleInputs.hpp"
#include <cmath>

// T19N owns its input codec. It uses the common core without linking the
// separate binary protocol or accepting that protocol's other analog lanes.
bool Netplay::IsValidFrameInput(const FrameInput &input) {
    return input.buttons <= 2047 &&
           (input.analogMode == AnalogMode::None || input.analogMode == AnalogMode::DirectTouchDelta) &&
           !input.unlimited && !input.touchUsed && !input.touchBomb &&
           std::abs(input.x) <= 512 && std::abs(input.y) <= 512;
}

namespace th19::native {
namespace {
Netplay::FrameInput sample(const Input &input) {
    Netplay::FrameInput value(static_cast<std::uint16_t>(input.keys));
    if (input.direct)
        value.analogMode = Netplay::AnalogMode::DirectTouchDelta;
    value.x = input.x;
    value.y = input.y;
    return value;
}
} // namespace

bool BattleInputs::valid(const Input &input) {
    return input.keys <= 2047 && input.direct <= 1 && Netplay::IsValidFrameInput(sample(input));
}

bool BattleInputs::reset(const Match &match, Word side, Word window) {
    if (side > 1 || match.delay > 8 || !window || window > 12)
        return false;
    timeline = {};
    Netplay::CoreConfig config;
    config.localPlayer = side;
    config.inputDelay = match.delay;
    config.allowPrediction = match.rollback;
    config.maxRollbackFrames = window;
    // Match the Web session's confirmed hold and short direction taps. Touch
    // displacement, bomb and pause belong to a single sampled tick.
    config.prediction = Netplay::InputPrediction::ConfirmedHold;
    config.predictableButtons = 2047 & ~(4 | 1024);
    config.directionButtons = 0xf0;
    config.predictAnalog = false;
    if (!core.Reset(config))
        return false;
    for (Word i = 0; i < match.delay; ++i)
        if (!receive(i, {}))
            return false;
    return true;
}

bool BattleInputs::capture(Word frame, const Input &input) {
    const auto delay = core.Configuration().inputDelay;
    return frame >= delay && valid(input) && core.ScheduleLocalInput(frame - delay, sample(input));
}

bool BattleInputs::receive(Word frame, const Input &input) {
    if (!valid(input))
        return false;
    using Result = Netplay::RemoteInputResult;
    const auto result = core.SubmitRemoteInput(1 - core.Configuration().localPlayer, frame, sample(input));
    return result == Result::Accepted || result == Result::Duplicate ||
           result == Result::PredictionCorrect || result == Result::RollbackRequired;
}

bool BattleInputs::prepare(Word frame, std::array<Input, 2> &inputs, bool &tentative) {
    decision = timeline.Prepare(core, frame);
    if (!decision.canAdvance)
        return false;
    const auto through = core.ConfirmedThroughAllRemotes();
    tentative = through == Netplay::INVALID_FRAME || frame > through;
    for (Word seat = 0; seat < inputs.size(); ++seat) {
        const auto &value = decision.inputs[seat];
        inputs[seat] = {value.buttons, value.analogMode == Netplay::AnalogMode::DirectTouchDelta,
                        value.x, value.y};
    }
    return true;
}
} // namespace th19::native
