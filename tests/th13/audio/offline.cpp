#include "offline.hpp"
#include "game/Types.hpp"
#include <functional>
#include <memory>

// Compile the real mixer in this test target. No test entry points in the player.
#define private public
#include "sdl/AudioDevice.hpp"
#undef private
#include "sdl/AudioDevice.cpp"

namespace th13test {
bool load_effects(th13::sdl::AudioDevice& audio, const std::string& root) {
    if (!audio.load_effects(root)) return false;
#ifdef TH13_AUDIO_IMMEDIATE_TEST
    audio.impl->stats.device = true;
    audio.impl->immediate_output = true;
    if (!audio.impl->initialize_immediate(audio.error)) return false;
#endif
    audio.impl->stats.ready = true;
    return true;
}

bool load_music(th13::sdl::AudioDevice& audio, const std::string& root, const std::string& archive) {
    if (!load_effects(audio, root)) return false;
    std::string why;
    if (audio.impl->open_music(root + "/thbgm.fmt", archive, why)) return true;
    audio.close();
    audio.error = why;
    return false;
}
}
