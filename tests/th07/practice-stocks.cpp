// The F2–F4 settings are private to the practice overlay. Link its real
// getters with Player.cpp so replay and last-life policy run on each debit.
#define TH_ENABLE_THPRAC
#include "PracticeRuntime.cpp"

void configureStocks(bool lives, bool bombs, bool power, bool mapLastLife) {
    PracticeRuntime::g_Overlay.infiniteLives = lives;
    PracticeRuntime::g_Overlay.infiniteBombs = bombs;
    PracticeRuntime::g_Overlay.infinitePower = power;
    PracticeRuntime::g_AdvancedOptions.mapInfiniteLivesToNoContinue = mapLastLife;
}

// Hold the overlay clock still while each player callback runs for one step.
extern "C" Uint64 SDLCALL SDL_GetTicksNS() { return 0; }
