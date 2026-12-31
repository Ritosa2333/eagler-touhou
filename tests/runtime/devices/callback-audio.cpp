#include "sdl/AudioDevice.hpp"
#include <SDL3/SDL.h>
#include <algorithm>
#include <cassert>
#include <cstring>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <vector>

using Bytes = std::vector<unsigned char>;
static void word(Bytes& out, size_t at, unsigned value) {
    for (int i = 0; i < 4; ++i) out[at + i] = static_cast<unsigned char>(value >> (8 * i));
}

// Stereo PCM with a single marker half way through the buffer. Seeking to
// frame 512 must yield that marker without consuming any earlier samples.
static void sample(Bytes& bytes) {
    bytes.assign(44 + 4096, 0);
    std::memcpy(bytes.data(), "RIFF", 4);
    word(bytes, 4, bytes.size() - 8);
    std::memcpy(bytes.data() + 8, "WAVEfmt ", 8);
    word(bytes, 16, 16);
    word(bytes, 20, 1 | (2 << 16));
    word(bytes, 24, 44100);
    word(bytes, 28, 44100 * 4);
    word(bytes, 32, 4 | (16 << 16));
    std::memcpy(bytes.data() + 36, "data", 4);
    word(bytes, 40, 4096);
    word(bytes, 44 + 512 * 4, 0x40004000);
}

static bool missing = false;
#if defined(CHECK_TH11)
using th11::sdl::AudioDevice;
using Assets = th11::GameResources;
namespace th11 { std::string sdl_host_path(const char*) { std::abort(); } }
bool th11::GameResources::read(const std::string&, Bytes& out) {
    if (missing) return false;
    sample(out);
    return true;
}
bool th11::GameResources::animation(u32, const std::string&) { std::abort(); }
bool th11::GameResources::read_ecl(const std::string&, EclResource&) { std::abort(); }
static auto frames(AudioDevice& device) { return device.statistics()[2]; }
static void play(AudioDevice& device) {
    device.sound_position(1, 512);
    device.sound_play(1);
}
#elif defined(CHECK_TH15) || defined(CHECK_TH17)
#if defined(CHECK_TH17)
namespace title = th17;
#else
namespace title = th15;
#endif
using title::sdl::AudioDevice;
struct Assets final : title::AssetSource {
    bool read(const std::string& name, Bytes& out) override {
        if (missing) return false;
        sample(out);
        if (name == "thbgm.fmt") {
            Bytes table(52);
            std::memcpy(table.data(), "probe.wav", 9);
            word(table, 16, 16);
            word(table, 20, 4096);
            word(table, 28, 4096);
            std::memcpy(table.data() + 32, out.data() + 20, 16);
            out.swap(table);
        }
        return true;
    }
};
static auto frames(AudioDevice& device) { return device.statistics()[2]; }
static void play(AudioDevice& device) {
    device.sound_position(0, 512);
    device.sound_play(0, 0);
}
#else
using th16::sdl::AudioDevice;
using Assets = th16::Archive;
// Only the asset lookup is replaced in this target. Exercise the actual
// mixer, voice definitions, PCM decoder and SDL callback without a game DAT.
th16::i32 th16::Archive::find(const char*) const { return missing ? -1 : 0; }
bool th16::Archive::read(u32, Bytes& out) { sample(out); return true; }
static auto frames(AudioDevice& device) { return device.device_counters().frames; }
static void play(AudioDevice& device) {
    device.sfx_output().set_position(0, 512 * 4);
    device.sfx_output().play(0, 0);
}
#endif

static void awaitCallback(AudioDevice& device) {
    const auto before = frames(device);
    for (int i = 0; i < 200 && frames(device) == before; ++i) SDL_Delay(5);
    assert(frames(device) > before);
}

#if defined(CHECK_TH15) || defined(CHECK_TH17) || defined(TH16_HAS_SDL)
// Both voices have a single marker at frame 512. Interrupt the track halfway
// through a mixer read-ahead while another voice keeps its own cursor.
static void checkSeek(AudioDevice& device) {
    const auto fire = [&] {
#if defined(CHECK_TH15) || defined(CHECK_TH17)
        device.sound_stop(0);
        device.sound_position(0, 0);
        device.sound_play(0, 0);
#else
        auto& fx = device.sfx_output();
        fx.stop(0);
        fx.set_position(0, 0);
        fx.play(0, 0);
#endif
    };
    const auto seek = [&](unsigned frame) {
#if defined(CHECK_TH15) || defined(CHECK_TH17)
        assert(device.seek_music((frame + .25) / 44100));
#else
        th16::BgmEntry entry{"probe.wav", 44, 4096, 0, 4096};
        device.music_output().seek(entry, frame * 4);
#endif
    };
    const auto position = [&] {
#ifdef TH16_HAS_SDL
        return device.music_output().position_seconds();
#else
        std::string wave;
        double seconds = 0;
        assert(device.current_music(wave, seconds) && wave == "probe.wav");
        return seconds;
#endif
    };
    float pcm[2 * 1024]{};
    // A saved position follows the mix, not the next 512-frame decoder read.
    seek(0);
    assert(device.mix(pcm, 100));
    const double saved = position();
    assert(unsigned(saved * 44100) == 100);
    seek(1021);
    assert(unsigned(position() * 44100) == 1021);
    assert(device.mix(pcm, 18));
    assert(unsigned(position() * 44100) == 15); // loop plus truncating seconds conversion
#ifdef TH16_HAS_SDL
    device.music_output().restart_at(saved); // TH16 deliberately rewinds one frame
#else
    assert(device.seek_music(saved));
#endif
    assert(device.mix(pcm, 416));
    assert(std::max(pcm[412 * 2], pcm[413 * 2]) > .01f);

    // Leave the marker pending in a pitch-enabled resampler, then move
    // to silence. Even the first frame must belong to the new position.
    seek(0);
    assert(device.mix(pcm, 513));
    seek(0);
    assert(device.mix(pcm, 1) && pcm[0] == 0 && pcm[1] == 0);
    fire();
    assert(device.mix(pcm, 32));
    seek(32);
    seek(512);
    assert(device.mix(pcm, 700));
    auto marker = [&](int frame) {
        // Pitch-enabled voices have one extra frame of resampler latency.
        return std::max(pcm[frame * 2], pcm[frame * 2 + 2]) > .01f;
    };
    assert(marker(0));   // new track position, no stale frames
    assert(marker(480)); // effect was already 32 frames in
#if defined(CHECK_TH15) || defined(CHECK_TH17)
    device.stop_music();
#else
    device.music_output().stop(true);
#endif
    fire();
    assert(device.mix(pcm, 768) && marker(512));
    fire();
    assert(device.mix(pcm, 1024) && marker(512));
}
#endif

#if defined(CHECK_TH15) || defined(CHECK_TH17)
static void retryMusic(AudioDevice& device, bool damaged) {
    const auto directory = "missing-track-" + std::to_string(SDL_GetTicksNS());
    assert(std::filesystem::create_directory(directory));
    device.music_directory = directory;
    const auto select = [&] {
        return device.queue_music(2, -1, "probe.wav") && device.finish_music_requests();
    };
    assert(select() && device.error.empty());
    float pcm[128]{};
#if defined(CHECK_TH15)
    assert(device.seek_music(512.25 / 44100));
#endif
    assert(device.mix(pcm, 64));
    for (float value : pcm) assert(value == 0);

    // Native decoding sniffs the bytes. Deliver our one-marker WAV through
    // the optional track path, then repeat the same selection in this game.
    Bytes bytes;
    sample(bytes);
    const auto path = directory + "/probe.ogg";
    std::ofstream file(path, std::ios::binary);
    file.write(reinterpret_cast<const char*>(bytes.data()), damaged ? 8 : bytes.size());
    file.close();
    assert(file);
    const bool loaded = select();
    assert(std::filesystem::remove(path) && std::filesystem::remove(directory));
    if (damaged) {
        assert(!loaded && device.error.find(path) != std::string::npos);
        return;
    }
    assert(loaded && device.error.empty());
    device.pause_music(true);
    assert(device.seek_music(512.25 / 44100) && device.mix(pcm, 64));
    for (float value : pcm) assert(value == 0);
    device.pause_music(false);
    assert(device.mix(pcm, 64));
    assert(*std::max_element(pcm, pcm + 128) > 0.1f);
    checkSeek(device);
}
#elif defined(TH16_HAS_SDL)
static void retryMusic(AudioDevice& device, bool fallback) {
    const auto directory = "th16-track-" + std::to_string(SDL_GetTicksNS());
    assert(std::filesystem::create_directory(directory));
    device.music_directory = directory;
    device.thbgm_path = directory + "/thbgm.dat";
    auto& output = device.music_output();
    // Use the marker's payload as an archive entry starting at byte 44.
    th16::BgmEntry entry{"probe.wav", 44, 4096, 0, 4096};
    output.open(entry);
    assert(!device.music_open() && device.error.empty());

    Bytes bytes;
    sample(bytes);
    auto write = [&](const std::string& path, size_t size) {
        std::ofstream file(path, std::ios::binary);
        file.write(reinterpret_cast<const char*>(bytes.data()), size);
        file.close();
        assert(file);
    };
    write(device.thbgm_path, bytes.size() - 4);
    output.open(entry);
    assert(!device.music_open() && device.error.find("thbgm.dat") != std::string::npos);
    assert(device.error.find(directory) == std::string::npos);
    // The fallback decoder detects this in-memory WAV by its header.
    const auto optional = directory + "/probe.ogg";
    write(fallback ? optional : device.thbgm_path, bytes.size());
    output.open(entry);
    if (fallback) assert(std::filesystem::remove(optional));
    assert(std::filesystem::remove(device.thbgm_path) && std::filesystem::remove(directory));
    assert(device.music_open() && device.error.empty());
    output.play(true, 0);
    output.start();
    output.pause();
    output.seek(entry, 512 * 4);
    float pcm[128]{};
    assert(device.mix(pcm, 64));
    for (float value : pcm) assert(value == 0);
    output.resume();
    assert(device.mix(pcm, 64));
    assert(*std::max_element(pcm, pcm + 128) > 0.1f);
    checkSeek(device);
}
#endif

#ifdef TEST_PLAYBACK_RETRY
#include "playback-retry.hpp"

#ifdef CHECK_TH15
static thread_local std::string playbackWarning;
static void SDLCALL captureWarning(void*, int category, SDL_LogPriority priority, const char* message) {
    if (category == SDL_LOG_CATEGORY_AUDIO && priority == SDL_LOG_PRIORITY_WARN) playbackWarning = message;
}
#endif

static void refusePlayback(AudioDevice& device, bool pause) {
    auto& reject = pause ? rejectPause : rejectResume;
    const char* reason = pause ? "pause rejected" : "resume rejected";
#ifdef CHECK_TH15
    // TH15 stops the game on device.error. A retryable warning must neither
    // stop a running game nor overwrite a pre-existing mixer failure.
    const auto error = device.error;
    const auto priority = SDL_GetLogPriority(SDL_LOG_CATEGORY_AUDIO);
    SDL_LogOutputFunction output;
    void* userdata;
    SDL_GetLogOutputFunction(&output, &userdata);
    SDL_SetLogPriority(SDL_LOG_CATEGORY_AUDIO, SDL_LOG_PRIORITY_WARN);
    SDL_SetLogOutputFunction(captureWarning, nullptr);
    playbackWarning.clear();
#endif
    reject = true;
    device.suspend(pause);
    assert(!reject);
#ifdef CHECK_TH15
    SDL_SetLogOutputFunction(output, userdata);
    SDL_SetLogPriority(SDL_LOG_CATEGORY_AUDIO, priority);
    assert(playbackWarning.find(reason) != std::string::npos && device.error == error);
#else
    assert(device.error == reason);
#endif
}

static void retryPlayback(Assets& assets) {
    assert(SDL_SetHintWithPriority(SDL_HINT_AUDIO_DRIVER, "dummy", SDL_HINT_OVERRIDE));
    {
        AudioDevice mixer;
        assert(mixer.initialize(assets, false));
        mixer.suspend(true);
        mixer.suspend(false);
        assert(mixer.error.empty() && !(SDL_WasInit(SDL_INIT_AUDIO) & SDL_INIT_AUDIO));
        float pcm[128]{};
        assert(mixer.mix(pcm, 64));
        for (float sample : pcm) assert(sample == 0);
        play(mixer);
        assert(mixer.mix(pcm, 64));
        assert(*std::max_element(pcm, pcm + 128) > 0.1f);
    }
    AudioDevice device;
    assert(device.initialize(assets));
    awaitCallback(device);
    refusePlayback(device, true);
    awaitCallback(device);
    device.suspend(true);
    const auto stopped = frames(device);
    refusePlayback(device, false);
    // The device cannot consume samples while paused. Ask the callback
    // directly through SDL to check that the mixer also stayed paused.
    assert(SDL_AudioStreamDevicePaused(rejectedResumeStream));
    assert(SDL_ClearAudioStream(rejectedResumeStream));
    float pcm[128];
    assert(SDL_GetAudioStreamData(rejectedResumeStream, pcm, sizeof(pcm)) == 0);
    rejectedResumeStream = nullptr;
    SDL_Delay(75);
    assert(frames(device) == stopped);
    device.suspend(false);
    awaitCallback(device);
#ifdef CHECK_TH15
    device.update();
    device.pump();
    assert(device.error.empty());
    device.error = "earlier mixer failure";
    refusePlayback(device, true);
    device.suspend(true);
    assert(device.error == "earlier mixer failure");
#endif
}
#endif

int main() {
    Assets assets;
#ifdef TEST_PLAYBACK_RETRY
    retryPlayback(assets);
#endif
    for (int run = 0; run < 2; ++run) {
        assert(!(SDL_WasInit(SDL_INIT_AUDIO) & SDL_INIT_AUDIO));
        {
            AudioDevice device;
            assert(SDL_SetHintWithPriority(SDL_HINT_AUDIO_DRIVER, "unavailable", SDL_HINT_OVERRIDE));
            assert(!device.initialize(assets) && !device.error.empty());
            assert(SDL_SetHintWithPriority(SDL_HINT_AUDIO_DRIVER, "dummy", SDL_HINT_OVERRIDE));
            missing = true;
            assert(!device.initialize(assets) && !device.error.empty());
            assert(!(SDL_WasInit(SDL_INIT_AUDIO) & SDL_INIT_AUDIO));
            missing = false;
            assert(device.initialize(assets) && device.error.empty());
            awaitCallback(device);
            device.suspend(true);
            const auto paused = frames(device);
            SDL_Delay(75);
            assert(frames(device) == paused);
            float pcm[128]{};
#if defined(CHECK_TH15) || defined(CHECK_TH17) || defined(TH16_HAS_SDL)
            retryMusic(device, run != 0);
#endif
#if defined(TH11_MULTIPLAYER) || defined(TH15_MULTIPLAYER)
            device.spectator_silent(true);
            play(device);
            assert(device.mix(pcm, 64));
            for (float sample : pcm) assert(sample == 0);
            device.spectator_silent(false);
#endif
            play(device);
            assert(device.mix(pcm, 64));
            assert(*std::max_element(pcm, pcm + 128) > 0.1f);
            device.suspend(false);
            awaitCallback(device);
#if !defined(TH16_HAS_SDL)
            assert(!device.statistics()[3]);
            // Closing the game must release its own audio reference only.
            if (run) assert(SDL_InitSubSystem(SDL_INIT_AUDIO));
            device.close();
            assert(!device.statistics()[0]);
            if (run) {
                assert(SDL_WasInit(SDL_INIT_AUDIO) & SDL_INIT_AUDIO);
                SDL_QuitSubSystem(SDL_INIT_AUDIO);
            }
            assert(!(SDL_WasInit(SDL_INIT_AUDIO) & SDL_INIT_AUDIO));
            assert(device.initialize(assets));
            awaitCallback(device);
#else
            assert(!device.device_counters().failures);
#endif
        }
        assert(!(SDL_WasInit(SDL_INIT_AUDIO) & SDL_INIT_AUDIO));
    }
}
