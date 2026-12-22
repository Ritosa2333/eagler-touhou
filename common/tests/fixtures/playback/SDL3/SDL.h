#pragma once

#include <cassert>
#include <cstring>
#include <vector>

// Script the device independently of the mixer and the machine's audio clock.
constexpr int SDL_AUDIO_F32 = 1, SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK = 2, SDL_INIT_AUDIO = 3;
constexpr auto SDL_HINT_AUDIO_DEVICE_SAMPLE_FRAMES = "SDL_AUDIO_DEVICE_SAMPLE_FRAMES";
struct SDL_AudioSpec { int format, channels, freq; };
struct SDL_AudioStream {
    int queued = 0, queries = 0, failed_write = 0;
    bool paused = true;
    std::vector<int> writes;
};
inline SDL_AudioStream device;
inline bool init_ok = true, open_ok = true;
inline int opens = 0, closes = 0;

inline bool SDL_SetHint(const char* hint, const char* value) {
    assert(!std::strcmp(hint, SDL_HINT_AUDIO_DEVICE_SAMPLE_FRAMES) && !std::strcmp(value, "1024"));
    return true;
}
inline bool SDL_InitSubSystem(int flags) {
    assert(flags == SDL_INIT_AUDIO);
    return init_ok;
}
inline SDL_AudioStream* SDL_OpenAudioDeviceStream(int id, const SDL_AudioSpec* spec, void*, void*) {
    assert(id == SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK);
    assert(spec->format == SDL_AUDIO_F32 && spec->channels == 2 && spec->freq == 44100);
    ++opens;
    device = {};
    return open_ok ? &device : nullptr;
}
inline void SDL_DestroyAudioStream(SDL_AudioStream* stream) { assert(stream == &device); ++closes; }
inline bool SDL_PauseAudioStreamDevice(SDL_AudioStream* stream) { stream->paused = true; return true; }
inline bool SDL_ResumeAudioStreamDevice(SDL_AudioStream* stream) { stream->paused = false; return true; }
inline int SDL_GetAudioStreamQueued(SDL_AudioStream* stream) { ++stream->queries; return stream->queued; }
inline bool SDL_PutAudioStreamData(SDL_AudioStream* stream, const void* pcm, int bytes) {
    assert(bytes > 0 && bytes % 8 == 0 && static_cast<const float*>(pcm)[0] == bytes / 8);
    stream->writes.push_back(bytes);
    return int(stream->writes.size()) != stream->failed_write;
}
