// Compiled against each variant's real AudioDevice and miniaudio mixer.
#include "AudioDevice.hpp"
#include <fstream>
#include <cmath>

namespace {
struct Files final : th15::AssetSource {
    bool read(const std::string& name, std::vector<th15::u8>& out) override {
        std::ifstream file(name == "thbgm.fmt" ? "/fixture/thbgm.fmt" : "/fixture/tone.wav", std::ios::binary | std::ios::ate);
        if (!file) return false;
        out.resize(static_cast<size_t>(file.tellg()));
        file.seekg(0);
        return bool(file.read(reinterpret_cast<char*>(out.data()), out.size()));
    }
} files;
std::string error;
}

extern "C" {
const char* missing_music_error() { return error.c_str(); }
int missing_music_case(int scenario) {
    th15::sdl::AudioDevice audio;
    auto fail = [&](const char* stage) { error = std::string(stage) + ": " + audio.error; return 0; };
    if (!audio.initialize(files, false)) return fail("initialize");
    audio.music_enabled = scenario != 3;
    const bool prepared = audio.prepare_music("th15_01.wav");
    if (scenario == 1) {
        if (prepared || audio.error.find("Unable to decode") == std::string::npos) return fail("damaged music accepted");
        return 1;
    }
    if (!prepared || !audio.music_file("th15_01.wav") || !audio.seek_music(0.01)) return fail("select/seek");
    audio.pause_music(true); audio.pause_music(false); audio.fade_music(30); audio.update();
    float pcm[256 * 2]{};
    if (!audio.mix(pcm, 256)) return fail("mix");
    double energy = 0;
    for (float sample : pcm) energy += std::abs(sample);
    if ((scenario == 2) != (energy > 0)) return fail("music output");
    if (scenario == 2) {
        if (!audio.music_file("th15_02.wav") || !audio.seek_music(0.01)) return fail("switch to missing music");
        if (!audio.mix(pcm, 256)) return fail("missing track mix");
        for (float sample : pcm) if (sample != 0) return fail("previous music continued");
        if (!audio.music_file("th15_01.wav")) return fail("return to available music");
    }
    audio.stop_music();
    audio.sound_volume(0, 0); audio.sound_play(0, 0);
    if (!audio.mix(pcm, 256)) return fail("SFX mix");
    energy = 0;
    for (float sample : pcm) energy += std::abs(sample);
    if (!(energy > 0)) return fail("SFX became silent");
    if (!audio.error.empty()) return fail("unexpected error");
    return 1;
}
}
