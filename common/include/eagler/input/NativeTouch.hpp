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
// Launcher language for local notices, or -1 when no touch profile is loaded.
int Locale();
bool Healthy();
bool GetVolumes(int& music,int& effects);
void SetVolumes(int music,int effects,bool notify=true);
void SetReplayMode(bool replay);
bool SetGameState(bool replayRules, bool practice, bool practiceOpen);
bool SetGameState(bool replayRules, bool practice, bool practiceOpen, bool resultMenu);
void SetCallbacks(void (*preferences)(int music,int effects,bool fire),void (*preview)(int music,int effects),void (*rotate)());
bool CapturesInput();
// A panel may have opened and closed without a game tick. Each input
// source keeps its own cursor and acknowledges the opening independently.
bool PanelOpenedSince(std::uint64_t& cursor);
// For games that support per-finger cancellation. Retire just this SDL
// contact and return its game pointer id, or zero for controls and stale ids.
int CancelFinger(const SDL_TouchFingerEvent&);
bool ProcessEvent(const SDL_Event&, Pointer);
// A panel takes ownership of outstanding releases. Retire the game's
// gestures before another event can arrive, even between simulation ticks.
// Run after dispatch, since a title may also clear the host's contacts.
template<class CancelTouch>
bool ProcessEvent(const SDL_Event& event, Pointer pointer, CancelTouch cancelTouch) {
    const bool captured = CapturesInput();
    const bool handled = ProcessEvent(event, pointer);
    if (!captured && CapturesInput()) cancelTouch();
    return handled;
}
Controls Sample();
// A change of movement mode also invalidates the title's live pointer target.
template<class Controller> bool SyncControls(Controller& gestures){
    if(!Configured())return false;
    const auto c=Sample();
    gestures.enabled=c.enabled;gestures.unlimited=c.mode==1;
    gestures.two_finger=c.twoFinger;gestures.double_tap=c.doubleTap;gestures.sensitivity=c.sensitivity;
    const bool changed=gestures.set_mode(c.mode);
    gestures.controls(c.fire,c.focus,c.bomb,c.escape,c.joystickX,c.joystickY);
    return changed;
}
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
