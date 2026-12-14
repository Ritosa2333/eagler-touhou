#include "audio_driver.hpp"

#include <SDL3/SDL.h>

#include <algorithm>
#include <iostream>
#include <new>
#include <utility>

namespace th04 {

AudioDriver::~AudioDriver() {
    shutdown();
}

void SDLCALL sdl_audio_callback_trampoline(
    void* userdata, SDL_AudioStream* stream, int additional_amount, int /*total_amount*/
) {
    auto* self = static_cast<AudioDriver*>(userdata);
    if (self && additional_amount > 0) {
        self->fill_stream(stream, additional_amount);
    }
}

void AudioDriver::fill_stream(SDL_AudioStream* stream, int additional_bytes) {
    if (additional_bytes <= 0) { return; }
    constexpr std::size_t bytes_per_frame = sizeof(std::int16_t) * kChannels;
    // Round up a partial frame so the entire requested byte deficit is filled.
    std::size_t remaining = (static_cast<std::size_t>(additional_bytes) + bytes_per_frame - 1) / bytes_per_frame;
    while (remaining != 0) {
        const std::size_t frames = std::min(remaining, kChunkFrames);
        {
            std::lock_guard<std::mutex> lock(mutex_);
            if (render_cb_) {
                render_cb_(scratch_pcm_.data(), frames);
            } else {
                std::fill_n(scratch_pcm_.data(), frames * kChannels, std::int16_t{0});
            }
        }
        if (!SDL_PutAudioStreamData(stream, scratch_pcm_.data(), static_cast<int>(frames * bytes_per_frame))) {
            SDL_LogError(SDL_LOG_CATEGORY_AUDIO, "SDL_PutAudioStreamData failed: %s", SDL_GetError());
            return;
        }
        remaining -= frames;
    }
}

bool AudioDriver::init(RenderCallback render_cb) {
    shutdown();
    render_cb_ = std::move(render_cb);
    try {
        scratch_pcm_.resize(kChunkFrames * kChannels);
    } catch (const std::bad_alloc&) {
        std::cerr << "[th04-port] Not enough memory for audio scratch buffer\n";
        render_cb_ = nullptr;
        return false;
    }

    if (!SDL_WasInit(SDL_INIT_AUDIO)) {
        if (!SDL_InitSubSystem(SDL_INIT_AUDIO)) {
            return false;
        }
    }

    SDL_AudioSpec spec{};
    spec.format = SDL_AUDIO_S16;
    spec.channels = kChannels;
    spec.freq = kSampleRate;

    stream_ = SDL_OpenAudioDeviceStream(
        SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK,
        &spec,
        &sdl_audio_callback_trampoline,
        this
    );
    if (!stream_) {
        return false;
    }

    if (!SDL_ResumeAudioStreamDevice(stream_)) {
        shutdown();
        return false;
    }
    return true;
}

void AudioDriver::shutdown() noexcept {
    if (stream_) {
        SDL_DestroyAudioStream(stream_);
        stream_ = nullptr;
    }
    std::lock_guard<std::mutex> lock(mutex_);
    render_cb_ = nullptr;
}

} // namespace th04
