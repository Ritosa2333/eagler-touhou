#pragma once

#include <eagler/input/NativeTouch.hpp>
#include <eagler/audio/LauncherVolume.hpp>
#ifdef __ANDROID__
#include "TouchHost.hpp"
#endif

namespace eagler::touch {

// Android must receive the initial panel state. On desktop only changes
// made after configuration should be written to the launcher's receipt.
template<void (*Apply)(int, int, bool)>
bool Initialize(const char* config, GameControls game = {}) {
#ifdef __ANDROID__
    initialize_android_touch(Apply);
#endif
    if (!Configure(config, game)) return false;
#ifndef __ANDROID__
    audio::LauncherVolume::BindTouch<Apply>();
#endif
    return true;
}

}
