#pragma once

#include "sdl/ApplicationState.hpp"
#include <eagler/input/LauncherGamepad.hpp>
#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/input/LauncherTouch.hpp>
#include <eagler/input/SdlWindowInput.hpp>
#include <eagler/presentation/SdlFullscreen.hpp>

namespace th13::sdl {

class NativeControls {
    inline static ApplicationState* active_ = nullptr;
    int bgm_ = 0, sfx_ = 0;
#ifndef __ANDROID__
    eagler::presentation::SdlFullscreen fullscreen_;
#endif

    static void volume(int bgm, int sfx, bool committed) {
        if (!active_) return;
        active_->apply_volumes(bgm, sfx);
        if (committed) {
            active_->files.bgm_volume = bgm;
            active_->files.effect_volume = sfx;
        }
    }

public:
    bool start(const std::string& path, bool replay) {
        if (!eagler::touch::Initialize<volume>(path.c_str())) return false;
        eagler::touch::SetReplayMode(replay);
        return true;
    }

    void bind(ApplicationState& app, bool hitbox, bool music) {
        active_ = &app;
        bgm_ = app.files.bgm_volume;
        sfx_ = app.files.effect_volume;
        app.audio_device.music_enabled = music;
        app.renderer.always_hitbox = hitbox;
    }

    void observe_volumes() {
        if (!active_) return;
        const auto& files = active_->files;
        if (bgm_ == files.bgm_volume && sfx_ == files.effect_volume) return;
        bgm_ = files.bgm_volume;
        sfx_ = files.effect_volume;
        eagler::audio::launcherVolume.Commit(bgm_, sfx_);
    }

    void clear() {
        eagler::touch::Cancel();
        eagler::input::Keyboard().Clear();
        eagler::input::Gamepads().Sample(0, false);
        if (active_) {
            active_->raw_pad_buttons = 0;
            if (active_->run) active_->run->battle.touch = {};
        }
    }

    bool handle(const SDL_Event& event, eagler::touch::Pointer pointer) {
        if (!eagler::input::IsGameWindowEvent(event)) return true;
        if (event.type == SDL_EVENT_FINGER_CANCELED) {
            if (const int id = eagler::touch::CancelFinger(event.tfinger)) pointer(3, id, 0, 0);
            return true;
        }
        if (eagler::input::CancelsPointerInput(event)) clear();
        eagler::input::Gamepads().Handle(event);
        if (eagler::touch::ProcessEvent(event, pointer)) return true;
#ifndef __ANDROID__
        if (eagler::input::Keyboard().FullscreenShortcut(event)) {
            if (event.type == SDL_EVENT_KEY_DOWN && !event.key.repeat) fullscreen_.Toggle(SDL_GL_GetCurrentWindow());
            return true;
        }
#endif
        eagler::input::Keyboard().Handle(event);
        return false;
    }

    void shutdown() {
        active_ = nullptr;
        eagler::input::CloseGamepads();
        eagler::touch::Shutdown();
    }
};

}
