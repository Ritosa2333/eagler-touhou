#include "callback-touch.cpp"
#include <cassert>
#include <cstdio>

// No window is needed to process the game's touch state transitions.
Supervisor g_Supervisor{};
GameManager::GameManager() {}
GameManager g_GameManager{};
GameWindow g_GameWindow{};
Gui g_Gui{};
extern "C" Uint64 SDLCALL SDL_GetTicks() { return 1000; }
extern "C" bool SDLCALL SDL_GetWindowSize(SDL_Window *, int *, int *) { return false; }

#ifdef TEST_TH06
bool Gui::HasCurrentMsgIdx() const { return false; }
bool Gui::IsDialogueSkippable() const { return false; }
bool Gui::IsWaitingForPlayerAdvance() const { return false; }
#else
i32 Gui::HasCurrentMsgIdx() { return 0; }
i32 Gui::IsDialogueSkippable() { return 0; }
i32 Gui::IsWaitingForPlayerAdvance() { return 0; }
#endif

int main()
{
    assert(Touch::DebugStateSelfTest());
    std::puts("Touch ownership, Ending taps and held skip, menu gestures and replay restarts: PASS");
}
