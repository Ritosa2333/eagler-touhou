#pragma once
#include <SDL3/SDL_audio.h>

namespace eagler::audio {
// SDL holds this recursive lock while invoking a stream callback. Device
// pause, resume and destruction must happen after this guard is released.
class SdlStreamLock {
public:
#ifndef __EMSCRIPTEN__
    explicit SdlStreamLock(SDL_AudioStream* stream)
        : stream_(stream && SDL_LockAudioStream(stream) ? stream : nullptr) {}
    ~SdlStreamLock() { if (stream_) SDL_UnlockAudioStream(stream_); }
#else
    explicit SdlStreamLock(SDL_AudioStream*) {}
#endif
    SdlStreamLock(const SdlStreamLock&) = delete;
    SdlStreamLock& operator=(const SdlStreamLock&) = delete;
private:
#ifndef __EMSCRIPTEN__
    SDL_AudioStream* stream_;
#endif
};
}
