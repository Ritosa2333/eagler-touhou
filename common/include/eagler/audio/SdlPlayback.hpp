#pragma once
#include <SDL3/SDL.h>
#include <string>

namespace eagler::audio {

// Each successful open owns exactly one SDL audio subsystem reference. SDL
// starts the stream paused so the title can finish loading its mixer first.
// A null frame hint leaves device sizing to SDL and the environment.
inline SDL_AudioStream* OpenStereoPlayback(int rate, const char* frames = "1024",
        SDL_AudioStreamCallback callback = nullptr, void* userdata = nullptr) {
    if (frames) SDL_SetHint(SDL_HINT_AUDIO_DEVICE_SAMPLE_FRAMES, frames);
    if (!SDL_InitSubSystem(SDL_INIT_AUDIO)) return nullptr;
    const SDL_AudioSpec spec{SDL_AUDIO_F32, 2, rate};
    auto* stream = SDL_OpenAudioDeviceStream(SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK, &spec, callback, userdata);
    if (!stream) {
        const std::string reason = SDL_GetError();
        SDL_QuitSubSystem(SDL_INIT_AUDIO);
        SDL_SetError("%s", reason.c_str());
    }
    return stream;
}

inline void ClosePlayback(SDL_AudioStream*& stream) {
    if (!stream) return;
    SDL_DestroyAudioStream(stream);
    stream = nullptr;
    SDL_QuitSubSystem(SDL_INIT_AUDIO);
}

} // namespace eagler::audio
