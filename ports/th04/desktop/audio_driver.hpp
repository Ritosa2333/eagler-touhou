#pragma once

#include <cstddef>
#include <cstdint>
#include <functional>
#include <mutex>
#include <vector>

struct SDL_AudioStream;

namespace th04 {

// 基于 SDL3 SDL_OpenAudioDeviceStream 的跨平台立体声 44.1kHz PCM 音频输出驱动
class AudioDriver {
public:
    static constexpr int kSampleRate = 44100;
    static constexpr int kChannels = 2;
    static constexpr std::size_t kChunkFrames = 4096;

    using RenderCallback = std::function<void(std::int16_t* out_interleaved, std::size_t frame_count)>;

    AudioDriver() = default;
    ~AudioDriver();

    AudioDriver(const AudioDriver&) = delete;
    AudioDriver& operator=(const AudioDriver&) = delete;

    // 初始化音频设备并开始播放；若无音频设备则安全降级为静音（返回 false 但不崩溃）
    bool init(RenderCallback render_cb);
    void shutdown() noexcept;
    bool is_running() const noexcept { return stream_ != nullptr; }

    // 允许主线程在切换 BGM / 触发 SE 时加锁访问合成器状态
    std::mutex& mutex() noexcept { return mutex_; }

private:
    void fill_stream(SDL_AudioStream* stream, int additional_bytes);
    friend void sdl_audio_callback_trampoline(void* userdata, SDL_AudioStream* stream, int additional_amount, int total_amount);

    SDL_AudioStream* stream_ = nullptr;
    RenderCallback render_cb_;
    std::mutex mutex_;
    std::vector<std::int16_t> scratch_pcm_;
};

} // namespace th04
