#pragma once

#include "input/TouchController.hpp"

namespace th13test {
using touhou::input::TouchController;
using touhou::input::TouchSample;
using touhou::input::TouchState;

inline TouchState play_state() {
    TouchState s;
    s.context = 1;
    s.instance = 1;
    s.ready = true;
    s.x = 0;
    s.y = 200;
    s.fast = 4.5f;
    s.slow = 2.0f;
    s.min_x = -184;
    s.max_x = 184;
    s.min_y = 32;
    s.max_y = 432;
    return s;
}

inline void drag(TouchController& touch, const TouchState& state) {
    touch.pointer(0, 1, .5f, .5f, 0, state, false);
    touch.pointer(1, 1, .6f, .6f, 10, state, false);
}
}
