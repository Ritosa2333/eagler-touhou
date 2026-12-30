#pragma once
#include <eagler/netplay/NetplayInput.hpp>
#include <cassert>

inline void CheckPlayerInputs(void (*checkEdges)() = nullptr)
{
    Netplay::FrameInput inputs[3];
    inputs[0].buttons = 0x10;
    inputs[1].buttons = 0x20;
    inputs[1].analogMode = Netplay::AnalogMode::DirectTouch;
    inputs[1].x = 6.5f;
    inputs[1].y = -2.25f;
    inputs[1].unlimited = true;
    inputs[1].touchUsed = true;
    inputs[1].touchBomb = true;

    Netplay::Input::SetPlayerInputOverrides(inputs, 2);
    assert(g_CurFrameGameInputs[0] == 0x10);
    assert(g_CurFrameGameInputs[1] == 0x20);

    if (checkEdges) checkEdges();
    float x = 0.0f;
    float y = 0.0f;
    bool unlimited = false;
    assert(!Netplay::Input::ReplayDirectTouch(0, &x, &y, &unlimited));
    assert(Netplay::Input::ReplayDirectTouch(1, &x, &y, &unlimited));
    assert(x == 6.5f && y == -2.25f && unlimited);
    assert(!Netplay::Input::PlayerTouchUsed(0));
    assert(Netplay::Input::PlayerTouchUsed(1));
    assert(Netplay::Input::PlayerTouchBomb(1));
    assert(!Netplay::Input::ReplayDirectTouch(2, &x, &y, &unlimited));

    inputs[0].buttons = 0x40;
    Netplay::Input::SetPlayerInputOverrides(inputs, 1);
    assert(g_LastFrameGameInputs[0] == 0x10 && g_LastFrameGameInputs[1] == 0x20);
    assert(g_CurFrameGameInputs[0] == 0x40 && g_CurFrameGameInputs[1] == 0);
    assert(!Netplay::Input::ReplayDirectTouch(1, &x, &y, &unlimited));
    Netplay::Input::ClearPlayerButtonOverrides();
    assert(!Netplay::Input::PlayerButtonOverridesActive());
    assert(!Netplay::Input::ReplayDirectTouch(1, &x, &y, &unlimited));
}
