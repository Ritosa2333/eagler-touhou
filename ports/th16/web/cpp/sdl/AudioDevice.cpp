#define MA_NO_DEVICE_IO
#define MA_NO_RESOURCE_MANAGER
#define MA_NO_MP3
#define MA_NO_FLAC
#define MA_NO_ENCODING
#define MA_NO_THREADING
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wunused-function"
#pragma clang diagnostic ignored "-Wunused-parameter"
#pragma clang diagnostic ignored "-Wunused-variable"
#pragma clang diagnostic ignored "-Wunused-but-set-variable"
#pragma clang diagnostic ignored "-Wsign-compare"
#pragma clang diagnostic ignored "-Wimplicit-fallthrough"
#pragma clang diagnostic ignored "-Wshadow"
#pragma clang diagnostic ignored "-Wtautological-compare"
#if defined(_WIN32) && !defined(__EMSCRIPTEN__)
#include <cstdint>
#pragma push_macro("__forceinline")
#endif
#include "../../../portable/sdl/third_party/stb_vorbis.h"
#if defined(_WIN32) && !defined(__EMSCRIPTEN__)
#pragma pop_macro("__forceinline")
#endif
#undef L
#undef C
#undef R
#define MINIAUDIO_IMPLEMENTATION
#include "../../../portable/sdl/third_party/miniaudio.h"
#pragma clang diagnostic pop

#include "../game/FilePath.hpp"
#include <cerrno>
#include "AudioDevice.hpp"
#include <eagler/audio/MiniaudioSeek.hpp>
#include <eagler/audio/MusicFile.hpp>
#if TH_ENABLE_THPRAC
#include "BgmPitch.hpp"
#endif

// 共享网页音效输出：预录 se_*.wav 走 WebAudio 独立声部，绕开混音队列的缓冲延迟；
// 非 Emscripten 构建里所有 web_sfx 命令返回 0，自动回落到 miniaudio 声部。
#include <eagler/audio/WebSfx.hpp>
// 原生设备回调期间 SDL 持有流锁；主线程改动混音器时取同一把锁
#include <eagler/audio/SdlStreamLock.hpp>

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <memory>
#include <vector>

#ifdef TH16_AUDIO_SDL
#include <eagler/audio/SdlPlayback.hpp>
#endif

namespace th16::sdl {

namespace web_sfx = eagler::audio::web_sfx;

namespace {

constexpr u32 kMixRate = 44100;
constexpr u32 kMixChannels = 2;

// DirectSound 百分之一 dB → 线性增益
float amplitude(i32 hundredths_db) { return std::pow(10.0f, float(hundredths_db) / 2000.0f); }

// DirectSound 声像（-10000..10000，衰减一侧）→ miniaudio balance（-1..1）
float balance(i32 pan) {
    return pan >= 0 ? 1.0f - std::pow(10.0f, -float(pan) / 2000.0f) : std::pow(10.0f, float(pan) / 2000.0f) - 1.0f;
}

std::string stem_of(const std::string& wave) {
    std::string s = wave;
    const size_t slash = s.find_last_of("/\\");
    if (slash != std::string::npos) s = s.substr(slash + 1);
    if (s.size() >= 4 && s.compare(s.size() - 4, 4, ".wav") == 0) s.resize(s.size() - 4);
    return s;
}

// thbgm.dat 内一段 16 位 PCM 的 miniaudio 数据源：按需 fread，循环点由 ma_data_source 基类处理
struct PcmFileSource {
    ma_data_source_base base{};
    FILE* file = nullptr;
    u64 begin = 0;
    u64 frames = 0;
    u64 cursor = 0;
    u32 channels = 2;
    u32 rate = 44100;
    u32 block = 4;

    static PcmFileSource& self(ma_data_source* ds) { return *reinterpret_cast<PcmFileSource*>(ds); }

    static ma_result on_read(ma_data_source* ds, void* out, ma_uint64 count, ma_uint64* read) {
        PcmFileSource& s = self(ds);
        if (read != nullptr) *read = 0;
        if (s.cursor >= s.frames) return MA_AT_END;
        const u64 n = std::min<u64>(count, s.frames - s.cursor);
        if (std::fseek(s.file, long(s.begin + s.cursor * s.block), SEEK_SET) != 0) return MA_IO_ERROR;
        const size_t got = std::fread(out, s.block, size_t(n), s.file);
        s.cursor += got;
        if (read != nullptr) *read = got;
        if (got == 0) return MA_AT_END;
        return MA_SUCCESS;
    }
    static ma_result on_seek(ma_data_source* ds, ma_uint64 frame) {
        PcmFileSource& s = self(ds);
        if (frame > s.frames) return MA_BAD_SEEK;
        s.cursor = frame;
        return MA_SUCCESS;
    }
    static ma_result on_format(ma_data_source* ds, ma_format* format, ma_uint32* channels, ma_uint32* rate,
                               ma_channel* map, size_t map_cap) {
        PcmFileSource& s = self(ds);
        if (format != nullptr) *format = ma_format_s16;
        if (channels != nullptr) *channels = s.channels;
        if (rate != nullptr) *rate = s.rate;
        if (map != nullptr) ma_channel_map_init_standard(ma_standard_channel_map_default, map, map_cap, s.channels);
        return MA_SUCCESS;
    }
    static ma_result on_cursor(ma_data_source* ds, ma_uint64* cursor) { *cursor = self(ds).cursor; return MA_SUCCESS; }
    static ma_result on_length(ma_data_source* ds, ma_uint64* length) { *length = self(ds).frames; return MA_SUCCESS; }
};

const ma_data_source_vtable kPcmFileVtable{PcmFileSource::on_read, PcmFileSource::on_seek, PcmFileSource::on_format,
                                           PcmFileSource::on_cursor, PcmFileSource::on_length, nullptr, 0};

#if defined(TH16_DEVICE_AUDIO)
// thbgm.dat 的一段 16 位 PCM，整段读入内存：音频回调只读内存，不碰文件
struct PcmTrack {
    u32 offset = 0, size = 0, frames = 0, channels = 0, rate = 0;
    std::vector<i16> samples;
};

struct PcmMemorySource {
    ma_data_source_base base{};
    std::shared_ptr<const PcmTrack> track;
    u64 cursor = 0;

    static PcmMemorySource& self(ma_data_source* ds) { return *reinterpret_cast<PcmMemorySource*>(ds); }

    static ma_result on_read(ma_data_source* ds, void* out, ma_uint64 count, ma_uint64* read) {
        PcmMemorySource& s = self(ds);
        if (read != nullptr) *read = 0;
        if (s.cursor >= s.track->frames) return MA_AT_END;
        const u64 n = std::min<u64>(count, u64(s.track->frames) - s.cursor);
        std::memcpy(out, s.track->samples.data() + size_t(s.cursor) * s.track->channels,
                    size_t(n) * s.track->channels * sizeof(i16));
        s.cursor += n;
        if (read != nullptr) *read = n;
        return n == 0 ? MA_AT_END : MA_SUCCESS;
    }
    static ma_result on_seek(ma_data_source* ds, ma_uint64 frame) {
        PcmMemorySource& s = self(ds);
        if (frame > s.track->frames) return MA_BAD_SEEK;
        s.cursor = frame;
        return MA_SUCCESS;
    }
    static ma_result on_format(ma_data_source* ds, ma_format* format, ma_uint32* channels, ma_uint32* rate,
                               ma_channel* map, size_t map_cap) {
        PcmMemorySource& s = self(ds);
        if (format != nullptr) *format = ma_format_s16;
        if (channels != nullptr) *channels = s.track->channels;
        if (rate != nullptr) *rate = s.track->rate;
        if (map != nullptr) ma_channel_map_init_standard(ma_standard_channel_map_default, map, map_cap, s.track->channels);
        return MA_SUCCESS;
    }
    static ma_result on_cursor(ma_data_source* ds, ma_uint64* cursor) { *cursor = self(ds).cursor; return MA_SUCCESS; }
    static ma_result on_length(ma_data_source* ds, ma_uint64* length) {
        PcmMemorySource& s = self(ds);
        *length = s.track->frames;
        return MA_SUCCESS;
    }
};
const ma_data_source_vtable kPcmMemoryVtable{PcmMemorySource::on_read, PcmMemorySource::on_seek, PcmMemorySource::on_format,
                                             PcmMemorySource::on_cursor, PcmMemorySource::on_length, nullptr, 0};
#endif

#if TH_ENABLE_THPRAC
struct TunedSource {
    ma_data_source_base base{};
    ma_data_source* original = nullptr;
    float pitch_correction = 1.f;
    float sample_rate = 44100.f;
    std::unique_ptr<std::array<BgmPitch, 2>> channels;

    static TunedSource& self(ma_data_source* source) { return *reinterpret_cast<TunedSource*>(source); }

    static ma_result read(ma_data_source* source, void* output, ma_uint64 frames, ma_uint64* count) {
        auto& tuned = self(source);
        ma_uint64 received = 0;
        const auto result = ma_data_source_read_pcm_frames(tuned.original, output, frames, &received);
        if (count) *count = received;
        if (output && tuned.channels) {
            auto* pcm = static_cast<i16*>(output);
            for (ma_uint64 frame = 0; frame < received; ++frame) {
                for (int channel = 0; channel < 2; ++channel, ++pcm) {
                    const float sample = (*tuned.channels)[channel].sample_at_pitch(float(*pcm) / 32768.f,
                        tuned.pitch_correction, tuned.sample_rate);
                    *pcm = i16(std::clamp(sample * 32768.f, -32768.f, 32767.f));
                }
            }
        }
        return result;
    }

    static ma_result seek(ma_data_source* source, ma_uint64 frame) {
        return ma_data_source_seek_to_pcm_frame(self(source).original, frame);
    }
    static ma_result format(ma_data_source* source, ma_format* format, ma_uint32* channels, ma_uint32* sample_rate,
                            ma_channel* map, size_t capacity) {
        return ma_data_source_get_data_format(self(source).original, format, channels, sample_rate, map, capacity);
    }
    static ma_result cursor(ma_data_source* source, ma_uint64* frame) {
        return ma_data_source_get_cursor_in_pcm_frames(self(source).original, frame);
    }
    static ma_result length(ma_data_source* source, ma_uint64* frames) {
        return ma_data_source_get_length_in_pcm_frames(self(source).original, frames);
    }
};
const ma_data_source_vtable kTunedSourceVtable{TunedSource::read, TunedSource::seek, TunedSource::format,
                                             TunedSource::cursor, TunedSource::length, nullptr, 0};
#endif

}  // namespace

struct AudioDevice::Impl {
    struct Voice {
        ma_decoder decoder{};
        ma_sound sound{};
        bool decoded = false;
        bool attached = false;
        ~Voice() {
            web_sfx::erase(&sound);
            if (attached) ma_sound_uninit(&sound);
            if (decoded) ma_decoder_uninit(&decoder);
        }
    };

    // 一首乐曲的数据源：thbgm.dat 的 PCM 文件段（浏览器）、内存 PCM 段（原生）或 OGG 解码器三者其一
    struct TrackSource {
        PcmFileSource pcm{};
        ma_decoder decoder{};
#if defined(TH16_DEVICE_AUDIO)
        PcmMemorySource memory{};
        std::shared_ptr<const PcmTrack> track;
        std::vector<u8> encoded;
#endif
        bool pcm_live = false;
        bool decoder_live = false;

        ma_data_source* get() {
#if defined(TH16_DEVICE_AUDIO)
            return pcm_live ? reinterpret_cast<ma_data_source*>(&memory) : reinterpret_cast<ma_data_source*>(&decoder);
#else
            return pcm_live ? reinterpret_cast<ma_data_source*>(&pcm) : reinterpret_cast<ma_data_source*>(&decoder);
#endif
        }
        void close() {
#if defined(TH16_DEVICE_AUDIO)
            if (pcm_live) ma_data_source_uninit(&memory.base);
            memory.cursor = 0;
            track.reset();
            encoded.clear();
            encoded.shrink_to_fit();
#else
            if (pcm_live) ma_data_source_uninit(&pcm.base);
            if (pcm.file != nullptr) std::fclose(pcm.file);
            pcm.file = nullptr;
#endif
            if (decoder_live) ma_decoder_uninit(&decoder);
            pcm_live = decoder_live = false;
        }
        ~TrackSource() { close(); }
    };

    // 串流器：数据源之外只剩 DirectSound 缓冲（ma_sound）
    struct Stream {
        ma_sound sound{};
        bool attached = false;
        bool looped = false;
#if TH_ENABLE_THPRAC
        TunedSource tuned;
        bool tuned_live = false;
#endif
        BgmEntry entry;
        std::unique_ptr<TrackSource> source;

        void close() {
            if (attached) ma_sound_uninit(&sound);
            attached = false;
#if TH_ENABLE_THPRAC
            if (tuned_live) ma_data_source_uninit(&tuned.base);
            tuned_live = false;
            tuned.channels.reset();
#endif
            source.reset();
        }
        ~Stream() { close(); }
    };

    struct SfxOutput final : SoundOutput {
        Impl* impl = nullptr;
        bool available(i32 voice) const override { return impl->voice(voice) != nullptr; }
        bool playing(i32 voice) override {
            const auto guard = impl->lock();
            Voice* v = impl->voice(voice);
            if (v == nullptr) return false;
            return web_sfx::contains(&v->sound) ? web_sfx::playing(&v->sound) : ma_sound_is_playing(&v->sound);
        }
        void stop(i32 voice) override {
            const auto guard = impl->lock();
            if (Voice* v = impl->voice(voice)) {
                web_sfx::stop(&v->sound);
                ma_sound_stop(&v->sound);
            }
        }
        void set_position(i32 voice, u32 byte) override {
            // 声部缓冲为解码后的 PCM；原版只传 0
            const auto guard = impl->lock();
            if (Voice* v = impl->voice(voice)) {
                web_sfx::seek(&v->sound, byte / 4, kMixRate);
                eagler::audio::SeekVoice(&v->sound, byte / 4);
            }
        }
        void set_pan(i32 voice, i32 pan) override {
            const auto guard = impl->lock();
            if (Voice* v = impl->voice(voice)) {
                web_sfx::pan(&v->sound, balance(pan));
                ma_sound_set_pan_mode(&v->sound, ma_pan_mode_balance);
                ma_sound_set_pan(&v->sound, balance(pan));
            }
        }
        void set_volume(i32 voice, i32 volume) override {
            const auto guard = impl->lock();
            if (Voice* v = impl->voice(voice)) {
                web_sfx::volume(&v->sound, amplitude(volume));
                ma_sound_set_volume(&v->sound, amplitude(volume));
            }
        }
        void play(i32 voice, u32 flags) override {
            const auto guard = impl->lock();
            if (Voice* v = impl->voice(voice)) {
                ma_sound_set_looping(&v->sound, (flags & 1u) ? MA_TRUE : MA_FALSE);
                if (!web_sfx::play(&v->sound, (flags & 1u) != 0)) ma_sound_start(&v->sound);
            }
        }
    };

    struct StreamOutput final : MusicOutput {
        Impl* impl = nullptr;
        AudioDevice* owner = nullptr;
        // 0x471270：Stop + SetCurrentPosition(0)；close_file 时另关 thbgm.dat 读取器
        void stop(bool close_file) override {
            const auto guard = impl->lock();
            Stream& s = impl->stream;
            if (s.attached) {
                ma_sound_stop(&s.sound);
                eagler::audio::SeekVoice(&s.sound, 0);
            }
            if (close_file) s.close();
        }
        // 0x470bb0：重建 DirectSound 缓冲（音量回到配置值）并绑定曲目
        void open(const BgmEntry& entry) override { owner->open_stream(entry); }
        void seek(const BgmEntry&, u32 offset) override {
            const auto guard = impl->lock();
            Stream& s = impl->stream;
            if (s.attached) eagler::audio::SeekVoice(&s.sound, offset / std::max<u32>(1, s.entry.block_align));
        }
        void play(bool looped, u32 offset) override {
            const auto guard = impl->lock();
            Stream& s = impl->stream;
            if (!s.attached) return;
            s.looped = looped;
            ma_sound_set_looping(&s.sound, looped ? MA_TRUE : MA_FALSE);
            eagler::audio::SeekVoice(&s.sound, offset / std::max<u32>(1, s.entry.block_align));
        }
        void start() override {
            const auto guard = impl->lock();
            Stream& s = impl->stream;
            if (s.attached) ma_sound_start(&s.sound);
        }
        void pause() override {
            const auto guard = impl->lock();
            Stream& s = impl->stream;
            if (s.attached) ma_sound_stop(&s.sound);
        }
        void resume() override {
            const auto guard = impl->lock();
            Stream& s = impl->stream;
            if (s.attached) ma_sound_start(&s.sound);
        }
        void halt() override {
            const auto guard = impl->lock();
            Stream& s = impl->stream;
            if (s.attached) ma_sound_stop(&s.sound);
        }
        void set_volume(i32 base) override { owner->apply_music_volume(base); }
        // 0x471b00：换曲保持播放时刻
        void switch_loop(const BgmEntry& entry) override {
            const double at = position_seconds();
            owner->open_stream(entry);
            restart_at(at);
        }
        double position_seconds() override {
            const auto guard = impl->lock();
            Stream& s = impl->stream;
            if (!s.attached) return 0.0;
            ma_uint64 cursor = 0;
            ma_sound_get_cursor_in_pcm_frames(&s.sound, &cursor);
            return double(cursor) / double(std::max<u32>(1, s.entry.sample_rate));
        }
        // 0x471c90：Stop → 字节偏移 = int(采样率 × 秒) × 块长 − 块长（≥ 0）→ 重开并从该偏移播放
        void restart_at(double seconds) override {
            const auto guard = impl->lock();
            Stream& s = impl->stream;
            if (!s.attached) return;
            const u32 block = std::max<u32>(1, s.entry.block_align);
            i64 frame = i64(double(s.entry.sample_rate) * seconds) - 1;
            if (frame < 0) frame = 0;
            ma_sound_stop(&s.sound);
            ma_sound_set_looping(&s.sound, s.looped ? MA_TRUE : MA_FALSE);
            eagler::audio::SeekVoice(&s.sound, ma_uint64(frame));
            ma_sound_start(&s.sound);
            (void)block;
        }
    };

    ma_engine engine{};
    bool engine_ready = false;
    bool ready = false;
    bool suspended = false;
    bool refill = true;
    bool music_on = true;
    float music_speed = 1.f, music_pitch = 1.f;
    i32 music_base = 0;          // 最近一次 0x4711f0 的 base（关/开音乐时按它重算增益）
    u32 min_queued = 0xffffffffu;
    u64 mixed_frames = 0;
    u32 mix_failures = 0;
    std::array<std::unique_ptr<Voice>, kSoundVoiceCount> voices;
    std::array<std::vector<u8>, kSoundSampleCount> samples;
    Stream stream;
    SfxOutput sfx;
    StreamOutput music;
#ifdef TH16_AUDIO_SDL
    SDL_AudioStream* sdl_stream = nullptr;
#endif
#if defined(TH16_DEVICE_AUDIO)
    std::array<std::shared_ptr<const PcmTrack>, 2> pcm_cache;
    unsigned cache_next = 0;
    u64 callback_frames = 0;
    u32 callback_chunks = 0, callback_failures = 0;

    // SDL 在设备回调期间持有这把递归锁；未开设备时为空锁
    eagler::audio::SdlStreamLock lock() const { return eagler::audio::SdlStreamLock(sdl_stream); }
    // 音频设备线程：按 ≤1024 帧取混音器输出送入播放流，直到补足设备要的字节数
    static void SDLCALL fill(void* userdata, SDL_AudioStream* output, int additional, int) {
        auto& a = *static_cast<Impl*>(userdata);
        if (a.suspended) return;
        constexpr int frame_bytes = int(sizeof(float) * kMixChannels);
        int remaining = additional / frame_bytes + (additional % frame_bytes != 0);
        while (remaining > 0) {
            const int frames = std::min(remaining, 1024);
            float pcm[1024 * kMixChannels];
            // 供不上数与主线程 pump 的处理同口径：计一次失败，设备下次来取时再试
            if (!a.mix(pcm, u32(frames))) { ++a.callback_failures; return; }
            if (!SDL_PutAudioStreamData(output, pcm, frames * frame_bytes)) { ++a.callback_failures; return; }
            ++a.callback_chunks;
            a.callback_frames += u64(frames);
            remaining -= frames;
        }
    }
    // 整段 PCM 在流锁之外读入内存；最近两段留在缓存，标题 ↔ 关卡、前奏 ↔ 循环段来回切不再读盘
    std::shared_ptr<const PcmTrack> load_pcm_track(const std::string& path, const BgmEntry& entry, std::string& why) {
        for (const auto& cached : pcm_cache)
            if (cached && cached->offset == entry.offset && cached->size == entry.size) return cached;
        auto track = std::make_shared<PcmTrack>();
        track->offset = entry.offset;
        track->size = entry.size;
        track->channels = entry.channels;
        track->rate = entry.sample_rate;
        track->frames = entry.size / std::max<u32>(1, entry.block_align);
        track->samples.resize(entry.size / sizeof(i16));
        if (FILE* file = open_binary_input(path.c_str())) {
            const bool positioned = std::fseek(file, long(entry.offset), SEEK_SET) == 0;
            const size_t got = positioned ? std::fread(track->samples.data(), sizeof(i16), track->samples.size(), file) : 0;
            std::fclose(file);
            if (got != track->samples.size()) { why = "audio: cannot read " + stem_of(entry.name) + " from thbgm.dat"; return nullptr; }
        } else {
            if (errno != ENOENT) why = "audio: cannot open thbgm.dat";
            return nullptr;
        }
        pcm_cache[cache_next] = track;
        cache_next ^= 1;
        return track;
    }
#else
    // 浏览器由主线程独占混音器，纯混音器没有播放流：流锁为空操作
    eagler::audio::SdlStreamLock lock() const { return eagler::audio::SdlStreamLock(nullptr); }
#endif
    bool mix(float*, u32);

    void close() {
#if defined(TH16_AUDIO_SDL)
        // 先停设备线程，再拆混音器
        eagler::audio::ClosePlayback(sdl_stream);
#endif
        stream.close();
        for (auto& v : voices) v.reset();
        if (engine_ready) ma_engine_uninit(&engine);
        engine_ready = ready = false;
    }
    ~Impl() { close(); }

    Voice* voice(i32 id) { return id >= 0 && id < i32(voices.size()) ? voices[size_t(id)].get() : nullptr; }
};

AudioDevice::AudioDevice() : impl(std::make_unique<Impl>()) {
    impl->sfx.impl = impl.get();
    impl->music.impl = impl.get();
    impl->music.owner = this;
}

AudioDevice::~AudioDevice() = default;

SoundOutput& AudioDevice::sfx_output() { return impl->sfx; }
MusicOutput& AudioDevice::music_output() { return impl->music; }
bool AudioDevice::ready() const { return impl->ready; }
bool AudioDevice::music_open() const {
    const auto guard = impl->lock();
    return impl->stream.attached;
}
bool AudioDevice::music_playing() const {
    const auto guard = impl->lock();
    return impl->stream.attached && ma_sound_is_playing(&impl->stream.sound);
}
u64 AudioDevice::music_cursor() const {
    const auto guard = impl->lock();
    if (!impl->stream.attached) return 0;
    ma_uint64 cursor = 0;
    ma_sound_get_cursor_in_pcm_frames(&impl->stream.sound, &cursor);
    return cursor;
}

bool AudioDevice::initialize(Archive& archive, bool device) {
    Impl& a = *impl;
    if (a.ready) return true;
    // Failed sample loading or callback registration must not retain a
    // paused device or an initialized engine across a retry.
    struct Startup {
        Impl& mixer;
        ~Startup() { if (!mixer.ready) mixer.close(); }
    } startup{a};
    ma_engine_config config = ma_engine_config_init();
    config.noDevice = MA_TRUE;
    config.channels = kMixChannels;
    config.sampleRate = kMixRate;
    config.defaultVolumeSmoothTimeInPCMFrames = 0;
    if (ma_engine_init(&config, &a.engine) != MA_SUCCESS) { error = "audio: cannot initialize mixer"; return false; }
    a.engine_ready = true;

#ifdef TH16_AUDIO_SDL
    if (device) {
        a.sdl_stream = eagler::audio::OpenStereoPlayback(int(kMixRate));
        if (a.sdl_stream == nullptr) { error = std::string("audio: ") + SDL_GetError(); return false; }
    }
#else
    (void)device;
#endif

    for (size_t n = 0; n < a.samples.size(); ++n) {
        if (!archive.read(kSoundSamples[n], a.samples[n])) { error = std::string("audio: missing ") + kSoundSamples[n]; return false; }
    }
    // 0x45d510：声部按定义行 DAT_004a2a30 +0 匹配；同一采样可被多个声部共用（各自独立解码源）
    for (i32 v = 0; v < kSoundVoiceCount; ++v) {
        const SoundDefinition* def = nullptr;
        for (const SoundDefinition& row : kSoundDefinitions) {
            if (row.voice == v) { def = &row; break; }
        }
        if (def == nullptr || def->sample < 0 || def->sample >= kSoundSampleCount) continue;
        auto voice = std::make_unique<Impl::Voice>();
        const std::vector<u8>& bytes = a.samples[size_t(def->sample)];
        ma_decoder_config decode = ma_decoder_config_init(ma_format_f32, kMixChannels, kMixRate);
        if (ma_decoder_init_memory(bytes.data(), bytes.size(), &decode, &voice->decoder) != MA_SUCCESS) {
            error = std::string("audio: invalid wav ") + kSoundSamples[size_t(def->sample)];
            return false;
        }
        voice->decoded = true;
        if (ma_sound_init_from_data_source(&a.engine, &voice->decoder, MA_SOUND_FLAG_NO_SPATIALIZATION, nullptr, &voice->sound) != MA_SUCCESS) {
            error = "audio: cannot attach voice";
            return false;
        }
        voice->attached = true;
        if (device) {
            // 整段解码后交给共享网页输出；上传失败（非浏览器/无 AudioContext）则留在 miniaudio 声部
            ma_uint64 frames = 0, read = 0;
            if (ma_decoder_get_length_in_pcm_frames(&voice->decoder, &frames) == MA_SUCCESS && frames != 0 && frames <= UINT32_MAX / 8) {
                std::vector<float> pcm(size_t(frames) * kMixChannels);
                if (ma_decoder_read_pcm_frames(&voice->decoder, pcm.data(), frames, &read) == MA_SUCCESS && read == frames) {
                    web_sfx::upload(&voice->sound, pcm.data(), unsigned(frames), kMixChannels, kMixRate);
                }
                ma_decoder_seek_to_pcm_frame(&voice->decoder, 0);
            }
        }
        a.voices[size_t(v)] = std::move(voice);
    }
    a.ready = true;
#if defined(TH16_DEVICE_AUDIO)
    // 设备回调在恢复播放流之后才会运行，此时混音器已就绪
    if (a.sdl_stream != nullptr && !SDL_SetAudioStreamGetCallback(a.sdl_stream, Impl::fill, &a)) {
        a.ready = false;
        error = SDL_GetError();
        return false;
    }
#endif
#ifdef TH16_AUDIO_SDL
    if (a.sdl_stream && !SDL_ResumeAudioStreamDevice(a.sdl_stream)) {
        a.ready = false;
        error = SDL_GetError();
        return false;
    }
#endif
    error.clear();
    return true;
}

// 0x470bb0：释放旧缓冲、按条目重建；数据源：thbgm.dat 段（首选）或 OGG
void AudioDevice::open_stream(const BgmEntry& entry) {
    Impl& a = *impl;
    Impl::Stream& s = a.stream;
    error.clear();
    if (!a.music_on) {
        const auto guard = a.lock();
        s.close();
        s.entry = entry;
        return;
    }
    const u32 block = std::max<u32>(1, entry.block_align);
    const u64 frames = u64(entry.size) / block;
    auto next = std::make_unique<Impl::TrackSource>();
#if !defined(TH16_DEVICE_AUDIO)
    // 浏览器在主线程混音：先释放旧缓冲，再按条目重建
    s.close();
    s.entry = entry;
#endif
    bool opened = false;
    if (!thbgm_path.empty()) {
#if defined(TH16_DEVICE_AUDIO)
        next->track = a.load_pcm_track(thbgm_path, entry, error);
        if (next->track) {
            ma_data_source_config cfg = ma_data_source_config_init();
            cfg.vtable = &kPcmMemoryVtable;
            if (ma_data_source_init(&cfg, &next->memory.base) == MA_SUCCESS) {
                next->memory.track = next->track;
                next->pcm_live = true;
                opened = true;
            } else {
                next->track.reset();
            }
        }
#else
        if (FILE* f = open_binary_input(thbgm_path.c_str())) {
            ma_data_source_config cfg = ma_data_source_config_init();
            cfg.vtable = &kPcmFileVtable;
            if (ma_data_source_init(&cfg, &next->pcm.base) == MA_SUCCESS) {
                next->pcm.file = f;
                next->pcm.begin = entry.offset;
                next->pcm.frames = frames;
                next->pcm.cursor = 0;
                next->pcm.channels = entry.channels;
                next->pcm.rate = entry.sample_rate;
                next->pcm.block = block;
                next->pcm_live = true;
                opened = true;
            } else {
                std::fclose(f);
            }
        }
#endif
    }
    if (!opened) {
        const std::string path = music_directory + "/" + stem_of(entry.name) + ".ogg";
#if defined(TH16_DEVICE_AUDIO)
        FILE* file = open_binary_input(path.c_str());
        const bool missing = !file && errno == ENOENT;
#else
        const bool missing = eagler::audio::music_file_missing(path.c_str());
#endif
        if (missing) {
            const auto guard = a.lock();
            s.close();
            s.entry = entry;
            // A missing optional OGG must not hide a short read or a failed
            // open of an existing PCM archive.
            return;
        }
        ma_decoder_config cfg = ma_decoder_config_init(ma_format_s16, entry.channels, entry.sample_rate);
#if defined(TH16_DEVICE_AUDIO)
        if (file) {
            std::fseek(file, 0, SEEK_END);
            const long size = std::ftell(file);
            std::fseek(file, 0, SEEK_SET);
            next->encoded.resize(size > 0 ? size_t(size) : 0);
            const size_t got = next->encoded.empty() ? 0 : std::fread(next->encoded.data(), 1, next->encoded.size(), file);
            std::fclose(file);
            if (got != next->encoded.size()) next->encoded.clear();
        }
        if (next->encoded.empty() ||
            ma_decoder_init_memory(next->encoded.data(), next->encoded.size(), &cfg, &next->decoder) != MA_SUCCESS) {
            error = "audio: cannot open " + path;
            const auto guard = a.lock();
            s.close();
            s.entry = entry;
            return;
        }
#else
        if (ma_decoder_init_file(path.c_str(), &cfg, &next->decoder) != MA_SUCCESS) {
            error = "audio: cannot open " + path;
            return;
        }
#endif
        next->decoder_live = true;
        ma_uint64 length = 0;
        if (ma_decoder_get_length_in_pcm_frames(&next->decoder, &length) != MA_SUCCESS || length != frames) {
            error = "audio: PCM frame count differs from thbgm.fmt: " + path;
#if defined(TH16_DEVICE_AUDIO)
            const auto guard = a.lock();
#endif
            s.close();
            s.entry = entry;
            return;
        }
#if defined(TH16_DEVICE_AUDIO)
        if (!error.empty()) {
            SDL_LogWarn(SDL_LOG_CATEGORY_AUDIO, "%s. Using %s.ogg", error.c_str(), stem_of(entry.name).c_str());
            error.clear();
        }
#endif
    }
#if defined(TH16_DEVICE_AUDIO)
    // 流锁内接入：音频回调此刻不在混音器里，换源对它是一次原子替换
    const auto guard = a.lock();
    s.close();
    s.entry = entry;
#endif
    s.source = std::move(next);
    if (!attach_music_stream()) {
        s.close();
        return;
    }
    apply_music_volume(0);
}

bool AudioDevice::attach_music_stream() {
    const auto guard = impl->lock();
    auto& a = *impl;
    auto& s = a.stream;
    if (!s.source) return false;
    const u32 block = std::max<u32>(1, s.entry.block_align);
    auto* source = s.source->get();
    ma_uint32 flags = MA_SOUND_FLAG_NO_SPATIALIZATION | MA_SOUND_FLAG_NO_PITCH;
#if TH_ENABLE_THPRAC
    if (s.entry.channels == 2 && (a.music_speed != 1.f || a.music_pitch != 1.f)) {
        if (!s.tuned_live) {
            auto config = ma_data_source_config_init();
            config.vtable = &kTunedSourceVtable;
            if (ma_data_source_init(&config, &s.tuned.base) != MA_SUCCESS) {
                error = "audio: cannot initialize BGM pitch filter";
                return false;
            }
            s.tuned_live = true;
        }
        s.tuned.original = source;
        s.tuned.sample_rate = float(s.entry.sample_rate);
        s.tuned.pitch_correction = a.music_pitch / a.music_speed;
        if (std::abs(s.tuned.pitch_correction - 1.f) < 0.001f) s.tuned.channels.reset();
        else s.tuned.channels = std::make_unique<std::array<BgmPitch,2>>();
        ma_data_source_set_looping(source, MA_FALSE);
        source = &s.tuned.base;
        flags &= ~MA_SOUND_FLAG_NO_PITCH;
    } else s.tuned.channels.reset();
#endif
    ma_data_source_set_loop_point_in_pcm_frames(source, u64(s.entry.loop_start) / block, u64(s.entry.size) / block);
    if (ma_sound_init_from_data_source(&a.engine, source, flags, nullptr, &s.sound) != MA_SUCCESS) {
        error = "audio: cannot attach music stream";
        return false;
    }
    s.attached = true;
    if (!(flags & MA_SOUND_FLAG_NO_PITCH)) ma_sound_set_pitch(&s.sound, a.music_speed);
    return true;
}

void AudioDevice::set_music_tuning(float speed, float pitch) {
    const auto guard = impl->lock();
    auto& a = *impl;
    if (a.music_speed == speed && a.music_pitch == pitch) return;
    a.music_speed = speed;
    a.music_pitch = pitch;
    auto& s = a.stream;
    if (!s.attached) return;
    ma_uint64 position = 0;
    ma_sound_get_cursor_in_pcm_frames(&s.sound, &position);
    const bool playing = ma_sound_is_playing(&s.sound);
    ma_sound_uninit(&s.sound);
    s.attached = false;
    if (!attach_music_stream()) return;
    ma_sound_set_looping(&s.sound, s.looped ? MA_TRUE : MA_FALSE);
    eagler::audio::SeekVoice(&s.sound, position);
    apply_music_volume(a.music_base);
    if (playing) ma_sound_start(&s.sound);
}

// 0x4711f0：(1 − (1 − m/100)²) × (base + 5000) − 5000，m = 0 → -10000；未接 MusicManager 时按 m = 100
void AudioDevice::apply_music_volume(i32 base) {
    const auto guard = impl->lock();
    Impl::Stream& s = impl->stream;
    impl->music_base = base;
    if (!s.attached) return;
    const i32 ds = music != nullptr ? music->ds_volume(base) : base;
    ma_sound_set_volume(&s.sound, impl->music_on ? amplitude(ds) : 0.0f);
}

void AudioDevice::set_music_enabled(bool on) {
    impl->music_on = on;
    refresh_music_volume();
}

void AudioDevice::refresh_music_volume() {
    apply_music_volume(impl->music_base);
}

bool AudioDevice::music_enabled() const { return impl->music_on; }

#if defined(TH16_DEVICE_AUDIO)
AudioDevice::DeviceCounters AudioDevice::device_counters() const {
    const auto guard = impl->lock();
    return {impl->callback_frames, impl->callback_chunks, impl->callback_failures};
}
#endif

u32 AudioDevice::queued_frames() const {
#ifdef TH16_AUDIO_SDL
    if (impl->sdl_stream != nullptr) return u32(std::max(0, SDL_GetAudioStreamQueued(impl->sdl_stream)) / i32(sizeof(float) * kMixChannels));
#endif
    return 0;
}

u32 AudioDevice::take_min_queued_frames() {
    const u32 value = impl->min_queued == 0xffffffffu ? queued_frames() : impl->min_queued;
    impl->min_queued = 0xffffffffu;
    return value;
}

std::string AudioDevice::status() const {
    const Impl& a = *impl;
    i32 queued = -1;
#ifdef TH16_AUDIO_SDL
    if (a.sdl_stream != nullptr) queued = std::max(0, SDL_GetAudioStreamQueued(a.sdl_stream)) / i32(sizeof(float) * kMixChannels);
#endif
    const auto guard = impl->lock();
    char line[256];
    std::snprintf(line, sizeof(line), "ready=%d stream=%d queued=%d mixed=%llu mix_fail=%u music=%d/%d/%llu cur=%s q=%zu err=%s",
                  a.ready ? 1 : 0, queued >= 0 ? 1 : 0, queued, (unsigned long long)a.mixed_frames, a.mix_failures,
                  music_open() ? 1 : 0, music_playing() ? 1 : 0, (unsigned long long)music_cursor(),
                  music != nullptr && !music->current.empty() ? music->current.c_str() : "-", music != nullptr ? music->queue.size() : size_t(0),
                  error.c_str());
#if defined(TH16_DEVICE_AUDIO)
    // 原生追加设备回调的 帧数/块数/失败数
    return std::string(line) + " device=" + std::to_string(a.callback_frames) + '/' + std::to_string(a.callback_chunks) + '/' +
           std::to_string(a.callback_failures);
#else
    return line;
#endif
}

bool AudioDevice::Impl::mix(float* stereo, u32 frames) {
    if (!ready || stereo == nullptr) return false;
    ma_uint64 read = 0;
    if (ma_engine_read_pcm_frames(&engine, stereo, frames, &read) != MA_SUCCESS || read != frames) { ++mix_failures; return false; }
    for (u32 n = 0; n < frames * kMixChannels; ++n) stereo[n] = std::clamp(stereo[n], -1.0f, 1.0f);
    mixed_frames += frames;
    return true;
}

bool AudioDevice::mix(float* stereo, u32 frames) {
#if defined(TH16_DEVICE_AUDIO)
    const auto guard = impl->lock();
#endif
    return impl->mix(stereo, frames);
}

void AudioDevice::pump() {
#if defined(TH16_AUDIO_SDL) && !defined(TH16_DEVICE_AUDIO)
    Impl& a = *impl;
    if (!a.ready || a.sdl_stream == nullptr || a.suspended) return;
    // 队列保持在 2048..3072 帧之间（约 46..70 ms），每帧最多补三块
    constexpr i32 kLow = 2048, kHigh = 3072, kChunk = 1024;
    i32 queued = std::max(0, SDL_GetAudioStreamQueued(a.sdl_stream)) / i32(sizeof(float) * kMixChannels);
    a.min_queued = std::min(a.min_queued, u32(queued));
    if (!a.refill && queued < kLow) a.refill = true;
    if (!a.refill) return;
    if (queued >= kHigh) { a.refill = false; return; }
    float pcm[kChunk * kMixChannels];
    for (int n = 0; n < 3 && queued < kHigh; ++n) {
        const i32 frames = std::min(kChunk, kHigh - queued);
        if (!mix(pcm, u32(frames))) return;
        if (!SDL_PutAudioStreamData(a.sdl_stream, pcm, int(frames * sizeof(float) * kMixChannels))) return;
        queued += frames;
    }
    if (queued >= kHigh) a.refill = false;
#endif
}

void AudioDevice::suspend(bool value) {
    Impl& a = *impl;
#if defined(TH16_DEVICE_AUDIO)
    {
        // 回调按 suspended 决定是否供数：标志在流锁内改，设备的暂停 / 恢复在锁外做
        const auto guard = a.lock();
        if (a.suspended == value) return;
        a.suspended = value;
    }
#else
    if (a.suspended == value) return;
    a.suspended = value;
#endif
    web_sfx::suspend(value);
#ifdef TH16_AUDIO_SDL
    if (a.sdl_stream != nullptr) {
        if (value) SDL_PauseAudioStreamDevice(a.sdl_stream);
        else SDL_ResumeAudioStreamDevice(a.sdl_stream);
    }
#endif
}

}  // namespace th16::sdl
