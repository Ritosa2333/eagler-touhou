#pragma once
#include <cassert>
#include <cstddef>
#include <mutex>
#include <vector>

struct SDL_AudioSpec { int format, channels, freq; };
constexpr int SDL_AUDIO_F32 = 1, SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK = 1;
struct SDL_AudioStream;
using SDL_AudioStreamCallback = void (*)(void*, SDL_AudioStream*, int, int);

struct SDL_AudioStream {
    std::recursive_mutex mutex;
    SDL_AudioStreamCallback get = nullptr;
    void* context = nullptr;
    bool paused = true;
    std::vector<float> samples;

    void request(int frames) {
        std::lock_guard guard(mutex);
        assert(get && !paused);
        samples.clear();
        const int bytes = frames * 2 * sizeof(float);
        get(context, this, bytes, bytes);
        assert(samples.size() == std::size_t(frames * 2));
    }
};

inline SDL_AudioStream* testDevice = nullptr;

inline SDL_AudioStream* SDL_OpenAudioDeviceStream(int, const SDL_AudioSpec* spec, SDL_AudioStreamCallback, void*) {
    assert(spec->format == SDL_AUDIO_F32 && spec->channels == 2 && spec->freq == 44100);
    return testDevice;
}
inline bool SDL_LockAudioStream(SDL_AudioStream* stream) { stream->mutex.lock(); return true; }
inline bool SDL_UnlockAudioStream(SDL_AudioStream* stream) { stream->mutex.unlock(); return true; }
inline bool SDL_SetAudioStreamGetCallback(SDL_AudioStream* stream, SDL_AudioStreamCallback get, void* context) {
    stream->get = get;
    stream->context = context;
    return true;
}
inline bool SDL_PutAudioStreamData(SDL_AudioStream* stream, const void* data, int bytes) {
    const auto* pcm = static_cast<const float*>(data);
    stream->samples.insert(stream->samples.end(), pcm, pcm + bytes / sizeof(float));
    return true;
}
inline int SDL_GetAudioStreamQueued(SDL_AudioStream* stream) { return int(stream->samples.size() * sizeof(float)); }
inline bool SDL_ClearAudioStream(SDL_AudioStream* stream) { stream->samples.clear(); return true; }
inline bool SDL_PauseAudioStreamDevice(SDL_AudioStream* stream) { stream->paused = true; return true; }
inline bool SDL_ResumeAudioStreamDevice(SDL_AudioStream* stream) { stream->paused = false; return true; }
inline void SDL_DestroyAudioStream(SDL_AudioStream* stream) { stream->get = nullptr; }
