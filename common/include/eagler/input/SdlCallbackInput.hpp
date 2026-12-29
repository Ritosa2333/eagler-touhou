#pragma once

#include <eagler/input/LauncherGamepad.hpp>
#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/input/LauncherTouch.hpp>
#include <eagler/io/SdlCallbackLaunch.hpp>

namespace eagler::input {

template<void (*Volume)(int, int, bool)>
bool InitializeCallbackInput() {
    if (!touch::Initialize<Volume>(io::callbackLaunch.touch.c_str())) return false;
    int music = 100, effects = 100;
    audio::launcherVolume.Load(music, effects);
    Volume(music, effects, false);
    return true;
}

inline bool CallbackEvent(const SDL_Event& event, touch::Pointer pointer) {
    Gamepads().Handle(event);
    if (touch::ProcessEvent(event, pointer)) return true;
    if (!Keyboard().FullscreenShortcut(event)) Keyboard().Handle(event);
    return false;
}

inline void ShutdownCallbackInput() {
    CloseGamepads();
    touch::Shutdown();
}

}
