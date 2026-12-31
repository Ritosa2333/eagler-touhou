#pragma once

#include <SDL3/SDL.h>
#include <algorithm>

namespace eagler::audio {

// Main-thread, push-based stereo float output. The mixer and the decision to
// suspend pumping belong to the host, which may also drive separate WebSfx.
class SdlPlaybackQueue {
public:
    enum class Status { idle, filled, mix_failed, submit_failed };
    struct Result {
        int queued_before = 0;
        int blocks = 0;
        int frames = 0;
        Status status = Status::idle;
    };

    SdlPlaybackQueue() = default;
    SdlPlaybackQueue(const SdlPlaybackQueue&) = delete;
    SdlPlaybackQueue& operator=(const SdlPlaybackQueue&) = delete;
    ~SdlPlaybackQueue() { close(); }

    // The device stays paused while the host loads its voices.
    bool open(int sample_rate) {
        if (stream_) return true;
        SDL_SetHint(SDL_HINT_AUDIO_DEVICE_SAMPLE_FRAMES, "1024");
        if (!SDL_InitSubSystem(SDL_INIT_AUDIO)) return false;
        const SDL_AudioSpec spec{SDL_AUDIO_F32, 2, sample_rate};
        stream_ = SDL_OpenAudioDeviceStream(SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK, &spec, nullptr, nullptr);
        return stream_ != nullptr;
    }

    void close() {
        if (stream_) SDL_DestroyAudioStream(stream_);
        stream_ = nullptr;
        refilling_ = true;
    }

    bool is_open() const { return stream_ != nullptr; }

    bool set_paused(bool paused) {
        return stream_ && (paused ? SDL_PauseAudioStreamDevice(stream_) : SDL_ResumeAudioStreamDevice(stream_));
    }

    int queued_frames() const {
        return stream_ ? std::max(0, SDL_GetAudioStreamQueued(stream_)) / frame_bytes : 0;
    }

    template<class Mix>
    Result pump(Mix mix) {
        Result result;
        if (!stream_) return result;
        // Sample once. The device can drain concurrently, so chasing the live
        // queue here would make the amount of work per display frame unbounded.
        result.queued_before = queued_frames();
        if (!refilling_ && result.queued_before >= low_water) return result;
        refilling_ = true;
        while (result.queued_before + result.frames < high_water) {
            const int count = std::min(chunk, high_water - result.queued_before - result.frames);
            float pcm[chunk * 2]{};
            if (!mix(pcm, count)) {
                result.status = Status::mix_failed;
                return result;
            }
            if (!SDL_PutAudioStreamData(stream_, pcm, count * frame_bytes)) {
                result.status = Status::submit_failed;
                return result;
            }
            ++result.blocks;
            result.frames += count;
        }
        refilling_ = false;
        result.status = Status::filled;
        return result;
    }

private:
    static constexpr int frame_bytes = 2 * sizeof(float);
    static constexpr int chunk = 1024, low_water = 2048, high_water = 3072;
    SDL_AudioStream* stream_ = nullptr;
    bool refilling_ = true;
};

} // namespace eagler::audio
