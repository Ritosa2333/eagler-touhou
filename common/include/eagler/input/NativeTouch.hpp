#pragma once
#include <SDL3/SDL.h>
#include <cstdint>

namespace eagler::touch {
// The host owns contacts and window coordinates. Each game keeps its existing
// movement, dialogue, replay and practice rules.
using Pointer = void (*)(int type, int id, float gameX, float gameY);
enum class FireMode { Toggle, Held };
struct GameControls {
    FireMode fire=FireMode::Toggle;
    bool responsiveDefaults=true;
    bool tracker=false;
};
struct Controls {
    bool enabled=false,fire=true,focus=false,twoFinger=false,doubleTap=false;
    int mode=1;
    float sensitivity=1.5f,joystickX=0,joystickY=0;
    std::uint32_t bomb=0,escape=0;
};
bool Configure(const char* path, GameControls game = {});
bool Configured();
bool Healthy();
bool GetVolumes(int& music,int& effects);
void SetVolumes(int music,int effects);
void SetReplayMode(bool replay);
bool SetGameState(bool replayRules, bool practice, bool practiceOpen);
void SetCallbacks(void (*preferences)(int music,int effects,bool fire),void (*preview)(int music,int effects),void (*rotate)());
bool CapturesInput();
bool ProcessEvent(const SDL_Event&, Pointer);
Controls Sample();
bool KeyDown(int virtualKey);
bool KeyAllowed(SDL_Scancode);
bool PracticePanelsVisible();
bool PracticePanelsEnabled();
bool DisplayTimingVisible();
void SetDisplayTiming(bool active,bool supported,bool ready,double intervalMs,double peakMs,unsigned longIntervals,const char* profile=nullptr);
void Cancel();
void Render(SDL_Window*);
void Shutdown();
}
