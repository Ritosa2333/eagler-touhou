#pragma once

#include "Versus.hpp"
#include <eagler/netplay/FrameDriver.hpp>

namespace th19::native {
// Selection has its own T19N cursor. This history starts at battle frame zero.
struct BattleInputs {
    Netplay::RollbackCore core;
    Netplay::FrameDriver::Timeline timeline;
    Netplay::FrameDecision decision;

    static bool valid(const Input &input);
    bool reset(const Match &match, Word side, Word window = 8);
    bool capture(Word frame, const Input &input);
    bool receive(Word frame, const Input &input);
    bool prepare(Word frame, std::array<Input, 2> &inputs, bool &tentative);
};
} // namespace th19::native
