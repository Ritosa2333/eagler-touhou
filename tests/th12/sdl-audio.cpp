#include "Audio.hpp"
#include "Archive.hpp"
#include "RuntimeOptions.hpp"
#include <SDL3/SDL.h>
#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstdio>
#include <cstring>

using namespace th12host;

template<class T>
void put(std::vector<u8>& bytes, size_t offset, T value) {
    std::memcpy(bytes.data() + offset, &value, sizeof value);
}

std::vector<u8> wave() {
    std::vector<u8> bytes(44 + 4096 * 4);
    std::memcpy(bytes.data(), "RIFF", 4);
    put<u32>(bytes, 4, u32(bytes.size() - 8));
    std::memcpy(bytes.data() + 8, "WAVEfmt ", 8);
    put<u32>(bytes, 16, 16);
    put<u16>(bytes, 20, 1);
    put<u16>(bytes, 22, 2);
    put<u32>(bytes, 24, 44100);
    put<u32>(bytes, 28, 44100 * 4);
    put<u16>(bytes, 32, 4);
    put<u16>(bytes, 34, 16);
    std::memcpy(bytes.data() + 36, "data", 4);
    put<u32>(bytes, 40, 4096 * 4);
    for (size_t n = 44; n < bytes.size(); n += 4) {
        put<i16>(bytes, n, 8192);
        put<i16>(bytes, n + 2, -8192);
    }
    return bytes;
}

float peak(Audio& audio) {
    std::vector<float> pcm;
    if (testDevice) {
        testDevice->request(512);
        pcm.swap(testDevice->samples);
    } else {
        pcm.resize(512 * 2);
        assert(audio.mix(pcm.data(), 512));
    }
    float result = 0;
    for (float sample : pcm) {
        assert(std::isfinite(sample));
        result = std::max(result, std::abs(sample));
    }
    return result;
}

void check(Audio& audio, bool full) {
    runtime_options.full_music = full;
    runtime_options.music = true;
    assert(host::write_file("music/track.ogg", {'b', 'a', 'd'}));
    audio.play_music(0);
    assert(!audio.error.empty());
    assert(peak(audio) < 1e-6f);
    audio.effect(0, 0, false);
    assert(peak(audio) > .1f);
    audio.stop_effects();

    audio.pause_music(true);
    assert(host::write_file("music/track.ogg", wave()));
    audio.retry_music();
    assert(audio.error.empty());
    assert(audio.music_paused());
    assert(peak(audio) < 1e-6f);
    audio.pause_music(false);
    assert(peak(audio) > .1f);
    audio.pause_music(true);
    assert(peak(audio) < 1e-6f);
    audio.pause_music(false);
    assert(peak(audio) > .1f);

    runtime_options.music = false;
    audio.retry_music();
    assert(peak(audio) < 1e-6f);
    audio.effect(0, 0, false);
    assert(peak(audio) > .1f);
    audio.stop_effects();
    assert(peak(audio) < 1e-6f);
    runtime_options.music = true;
    audio.retry_music();
    assert(peak(audio) > .1f);
    audio.fade_music(.1);
    audio.update(.1);
    assert(peak(audio) < 1e-6f);
    std::printf("%s %s\n", testDevice ? "callback" : "offline", full ? "full" : "stream");
}

int main() {
    assert(host::write_file("default.ecl", {0}));
    assert(host::write_file("effect.wav", wave()));
    assert(host::make_directory("music"));
    std::vector<u8> format(52);
    std::memcpy(format.data(), "track.wav", 9);
    put<u32>(format, 28, 4096 * 4);
    put<u16>(format, 32, 1);
    put<u16>(format, 34, 2);
    put<u32>(format, 36, 44100);
    put<u16>(format, 44, 4);
    put<u16>(format, 46, 16);
    assert(host::write_file("thbgm.fmt", format));

    Archive archive;
    assert(archive.open(host::paths().data));
    ExeTables tables;
    for (auto& sound : tables.sounds) sound.id = -1;
    tables.sounds[0] = {0, "effect.wav", 0, false};
    SDL_AudioStream device;
    for (bool connected : {false, true}) {
        testDevice = connected ? &device : nullptr;
        Audio audio;
        assert(audio.initialize(archive, tables));
        audio.set_volumes(100, 100);
        check(audio, false);
        check(audio, true);
    }
}
