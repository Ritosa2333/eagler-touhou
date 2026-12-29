#include "Multiplayer.hpp"
#include "Supervisor.hpp"
#include "utils.hpp"

#include <iostream>

u16 g_CurFrameInput = 0;
u16 g_CurFrameGameInputs[TH06_MULTI_MAX_PLAYERS] = {};
u16 g_LastFrameInput = 0;
u16 g_LastFrameGameInputs[TH06_MULTI_MAX_PLAYERS] = {};
u16 g_IsEighthFrameOfHeldInput = 0;
u16 g_NumOfFramesInputsWereHeld = 0;

#include "../runtime/callback/player-input.hpp"

int main()
{
    CheckPlayerInputs([] {
        g_LastFrameGameInputs[0] = 0x10;
        g_LastFrameGameInputs[1] = 0;
        assert(!WAS_PRESSED_GAME(0x20));
        g_LastFrameGameInputs[0] = 0;
        assert(WAS_PRESSED_GAME(0x10));
    });
    std::cout << "TH06 netplay input lanes: PASS\n";
    return 0;
}
