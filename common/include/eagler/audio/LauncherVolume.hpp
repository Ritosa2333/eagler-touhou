#pragma once

#include <SDL3/SDL.h>
#ifdef EAGLER_NATIVE_TOUCH
#include <eagler/input/NativeTouch.hpp>
#endif
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif
#include <charconv>
#include <cstdlib>
#include <optional>
#include <string_view>

namespace eagler::audio {

// One game runtime per process. The title mixer owns the gain curves.
class LauncherVolume {
#ifdef __EMSCRIPTEN__
    std::optional<int> music_, effects_;
#elif !defined(__ANDROID__)
    static std::optional<int> Percent(const char* key) {
#if defined(_WIN32) || (defined(__linux__) && !defined(__ANDROID__))
        const char* raw = std::getenv(key);
        if (!raw) return {};
        const std::string_view text(raw);
        unsigned percent = 0;
        const auto end = text.data() + text.size();
        const auto result = std::from_chars(text.data(), end, percent);
        if (result.ec != std::errc{} || result.ptr != end || percent > 100) return {};
        return static_cast<int>(percent);
#else
        (void)key;
        return {};
#endif
    }

    std::optional<int> music_ = Percent("EAGLER_BGM_VOLUME");
    std::optional<int> effects_ = Percent("EAGLER_SFX_VOLUME");
    const std::optional<int> initialMusic_ = music_, initialEffects_ = effects_;
    const std::optional<int> scope_ = Percent("EAGLER_VOLUME_GLOBAL");
#endif

public:
#ifdef __EMSCRIPTEN__
    void Receive(int music, int effects) {
        music_ = music;
        effects_ = effects;
#ifdef EAGLER_NATIVE_TOUCH
        touch::SetVolumes(music, effects, false);
#endif
    }
#endif
    template<class M, class S>
    void Load(M& music, S& effects) const {
#ifdef __ANDROID__
        int m, s;
        if (touch::GetVolumes(m, s)) {
            music = static_cast<M>(m);
            effects = static_cast<S>(s);
        }
#else
        if (music_) music = static_cast<M>(*music_);
        if (effects_) effects = static_cast<S>(*effects_);
#endif
    }

#if defined(EAGLER_NATIVE_TOUCH) && !defined(__ANDROID__) && !defined(__EMSCRIPTEN__)
    template<void (*Apply)(int, int, bool)>
    static void BindTouch();
#endif

    void Commit(int music, int effects) {
#ifdef __EMSCRIPTEN__
        if (music_ == music && effects_ == effects) return;
        Receive(music, effects);
        EM_ASM({ Module.onGameVolume?.($0, $1); }, music, effects);
#else
#ifdef EAGLER_NATIVE_TOUCH
        touch::SetVolumes(music, effects);
#endif
#ifndef __ANDROID__
        Publish(music, effects);
#endif
#endif
    }

#if !defined(__ANDROID__) && !defined(__EMSCRIPTEN__)
private:
    void Publish(int music, int effects) {
        if (music == music_ && effects == effects_) return;
        if (!initialMusic_ || !initialEffects_ || !scope_ || *scope_ > 1) return;
        // Publish both channels together, even on a change back to the initial value.
        const char* run = std::getenv("EAGLER_VOLUME_RUN");
        const bool tagged = run && std::string_view(run).size() == 36 &&
            std::string_view(run).find_first_not_of("0123456789abcdef-") == std::string_view::npos;
        char data[192];
        const int length = SDL_snprintf(data, sizeof(data),
            "{\"global\":%d,\"initial\":%d,\"initialSfx\":%d,\"bgmVolume\":%d,\"sfxVolume\":%d%s%s%s}",
            *scope_, *initialMusic_, *initialEffects_, music, effects,
            tagged ? ",\"volumeRun\":\"" : "", tagged ? run : "", tagged ? "\"" : "");
        constexpr auto path = ".eagler-volume.json";
        constexpr auto temp = ".eagler-volume.json.tmp";
        auto* file = SDL_IOFromFile(temp, "wb");
        const bool written = file && SDL_WriteIO(file, data, length) == size_t(length);
        if (!file || !SDL_CloseIO(file) || !written || !SDL_RenamePath(temp, path)) {
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "Saving volumes: %s", SDL_GetError());
            return;
        }
        music_ = music;
        effects_ = effects;
    }
#endif
};
inline LauncherVolume launcherVolume;

#if defined(EAGLER_NATIVE_TOUCH) && !defined(__ANDROID__) && !defined(__EMSCRIPTEN__)
template<void (*Apply)(int, int, bool)>
void LauncherVolume::BindTouch() {
    // Bind after Configure. Initial placement and volume are not user edits.
    int music, effects;
    if (!touch::GetVolumes(music, effects)) return;
    launcherVolume.Load(music, effects);
    touch::SetVolumes(music, effects);
    touch::SetCallbacks([](int m, int s, bool) {
        Apply(m, s, true);
        // The panel already holds this value. Do not notify it a second time.
        launcherVolume.Publish(m, s);
    }, [](int m, int s) { Apply(m, s, false); }, nullptr);
}
#endif
}
