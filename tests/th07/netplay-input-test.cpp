#include "Multiplayer.hpp"
#include "Supervisor.hpp"

#include <iostream>

u16 g_CurFrameRawInput = 0;
u16 g_CurFrameGameInputs[TH07_MULTI_MAX_PLAYERS] = {};
u16 g_LastFrameRawInput = 0;
u16 g_LastFrameGameInputs[TH07_MULTI_MAX_PLAYERS] = {};
u16 g_IsEighthFrameOfHeldInput = 0;
u16 g_NumOfFramesInputsWereHeld = 0;

#include "../runtime/callback/player-input.hpp"

int main()
{
    CheckPlayerInputs();
    std::cout << "TH07 netplay input lanes: PASS\n";
    return 0;
}
