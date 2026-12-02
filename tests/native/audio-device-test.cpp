#define SDL_MAIN_HANDLED
#include "AudioDevice.hpp"
#include "game/Archive.hpp"
#include <SDL3/SDL_main.h>
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <stdexcept>
#include <string_view>
#include <unordered_map>

namespace {
void check(bool success, std::string_view message) {
    if (!success) throw std::runtime_error(std::string(message));
}

struct Assets final : th17::AssetSource {
    std::unique_ptr<void, decltype(&SDL_free)> bytes{nullptr, SDL_free};
    th17::Archive archive;
    std::unordered_map<std::string, th17::u32> entries;

    explicit Assets(const char* path) {
        size_t size = 0;
        bytes.reset(SDL_LoadFile(path, &size));
        check(bytes && size <= UINT32_MAX &&
              archive.open(static_cast<const th17::u8*>(bytes.get()), th17::u32(size)), "retail archive");
        for (th17::u32 index = 0; index < archive.entries.size(); ++index)
            entries.emplace(archive.entries[index].name, index);
    }

    bool read(const std::string& name, std::vector<th17::u8>& out) override {
        const auto entry = entries.find(name);
        return entry != entries.end() && archive.read(entry->second, out);
    }
};

void start_music(th17::sdl::AudioDevice& audio, Assets& assets, bool device) {
    if (!audio.initialize(assets, device) || !audio.music(0))
        throw std::runtime_error(audio.error);
}

void pcm_reference(Assets& assets, const char* music, const char* output) {
    th17::sdl::AudioDevice audio;
    audio.music_directory = music;
    start_music(audio, assets, false);
    audio.sound_restart(0, 0, -600, 1);

    std::ofstream trace(output);
    check(bool(trace), "PCM trace");
    trace << "block,pcm_hash\n";
    bool nonzero = false;
    for (unsigned block = 0; block < 120; ++block) {
        if (block == 30) check(audio.seek_music(1.25), "music seek");
        if (block == 50) audio.pause_music(true);
        if (block == 60) audio.pause_music(false);
        if (block == 80) audio.fade_music(30);
        if (block % 7 == 0) audio.sound_restart(block % 80, int(block * 13) - 500, -1200, 0);
        audio.update();

        std::array<float, 1024> pcm{};
        check(audio.mix(pcm.data(), 512), "manual mix");
        unsigned hash = 2166136261u;
        for (float sample : pcm) {
            check(std::isfinite(sample), "nonfinite PCM");
            nonzero = nonzero || sample != 0;
            const auto value = unsigned(int(std::lround(std::clamp(sample, -1.f, 1.f) * 32767.f)));
            for (unsigned shift = 0; shift < 32; shift += 8) {
                hash ^= (value >> shift) & 255;
                hash *= 16777619u;
            }
        }
        trace << block << ',' << hash << '\n';
    }
    check(nonzero, "silent reference");
    trace.close();
    check(bool(trace), "PCM trace write");
}

void device_cycle(Assets& assets, const char* music, unsigned cycle) {
    th17::sdl::AudioDevice audio;
    audio.music_directory = music;
    audio.music_volume = 0;
    start_music(audio, assets, true);
    const auto before = audio.statistics()[1];
    SDL_Delay(250);
    const auto after = audio.statistics()[1];
    check(after > before + 4, "device failed while game thread slept");

    audio.suspend(true);
    const auto paused = audio.statistics()[1];
    SDL_Delay(150);
    check(audio.statistics()[1] == paused, "paused device advanced");
    check(audio.seek_music(.5), "paused seek");
    audio.suspend(false);
    SDL_Delay(200);
    const auto resumed = audio.statistics()[1];
    check(resumed > paused + 4, "device did not resume");

    for (unsigned step = 0; step < 100; ++step) {
        audio.sound_restart(step % 80, int(step) - 50, -10000, 1);
        audio.sound_stop(step % 80);
        check(audio.seek_music(step * .01), "live seek");
        audio.pause_music(step % 2 != 0);
        std::string wave;
        double position = 0;
        check(audio.current_music(wave, position), "live cursor");
    }
    audio.pause_music(false);
    const auto error = audio.statistics()[3];
    check(!error, "PCM callback error");
    std::printf("%u,%u,%u,%u,%u,%u\n", cycle, before, after, paused, resumed, error);

    audio.close();
    start_music(audio, assets, true);
    SDL_Delay(60);
}

int run(int argc, char** argv) {
    try {
        check(argc == 4, "Use AUDIO_TEST th17.data MUSIC_DIR PCM_TRACE");
        Assets assets(argv[1]);
        pcm_reference(assets, argv[2], argv[3]);
        std::puts("cycle,before_chunks,after_wait_chunks,paused_chunks,resumed_chunks,error");
        for (unsigned cycle = 0; cycle < 5; ++cycle) device_cycle(assets, argv[2], cycle);
    } catch (const std::exception& error) {
        std::fprintf(stderr, "%s\n", error.what());
        SDL_Quit();
        return 1;
    }
    SDL_Quit();
    return 0;
}
}

int main(int argc, char** argv) {
    return SDL_RunApp(argc, argv, run, nullptr);
}
