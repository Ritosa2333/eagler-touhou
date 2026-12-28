#pragma once

#include <cstdint>

namespace eagler::input
{
enum class AnalogMode : std::uint8_t
{
    None = 0,
    Joystick = 1,
    DirectTouch = 2,
    // Fresh displacement, not the legacy snapshot of pending movement.
    // Begin resets the previous gesture's simulation-side remainder.
    DirectTouchDelta = 3,
    DirectTouchBegin = 4,
};

// One transport-neutral logical input sample. Buttons remain game-defined;
// the optional two-axis channel lets clients carry joystick or direct-pointer
// movement without letting host input leak into unsynchronized simulation.
struct FrameInput
{
    std::uint16_t buttons = 0;
    AnalogMode analogMode = AnalogMode::None;
    float x = 0.0f;
    float y = 0.0f;
    bool unlimited = false;
    bool touchUsed = false;
    bool touchBomb = false;

    FrameInput() = default;
    FrameInput(std::uint16_t value) : buttons(value) {}
};

inline bool operator==(const FrameInput &left, const FrameInput &right)
{
    return left.buttons == right.buttons && left.analogMode == right.analogMode &&
           left.x == right.x && left.y == right.y && left.unlimited == right.unlimited &&
           left.touchUsed == right.touchUsed && left.touchBomb == right.touchBomb;
}

inline bool operator!=(const FrameInput &left, const FrameInput &right)
{
    return !(left == right);
}
} // namespace eagler::input
