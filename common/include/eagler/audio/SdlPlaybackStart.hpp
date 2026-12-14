#pragma once

#include <SDL3/SDL_audio.h>
#include <SDL3/SDL_init.h>
#include <SDL3/SDL_log.h>
#include <SDL3/SDL_timer.h>

namespace eagler::audio {

// Called on the host thread. The mixer can already have music queued while
// Windows is still starting the default output device.
class SdlPlaybackStart {
    Uint64 nextAttempt_ = 0;
    unsigned failures_ = 0;

public:
    void RetryOnFocus() { nextAttempt_ = 0; failures_ = 0; }

    void Pump(SDL_AudioStream*& stream, bool suspended, const SDL_AudioSpec& format,
              SDL_AudioStreamCallback callback, void* owner)
    {
        if (stream || suspended || failures_ >= 5) return;
        const auto now = SDL_GetTicks();
        if (now < nextAttempt_) return;
        if (SDL_WasInit(SDL_INIT_AUDIO) || SDL_InitSubSystem(SDL_INIT_AUDIO)) {
            stream = SDL_OpenAudioDeviceStream(SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK, &format, callback, owner);
            if (stream && SDL_ResumeAudioStreamDevice(stream)) {
                if (failures_) SDL_Log("Audio playback recovered after %u failed attempts", failures_);
                RetryOnFocus();
                return;
            }
        }
        SDL_LogWarn(SDL_LOG_CATEGORY_AUDIO, "Audio playback start failed: %s", SDL_GetError());
        if (stream) SDL_DestroyAudioStream(stream);
        stream = nullptr;
        nextAttempt_ = now + (250u << failures_++);
    }
};

} // namespace eagler::audio
