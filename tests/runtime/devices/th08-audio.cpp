#include "platform/PlatformDevices.hpp"
#include "sdl/PlatformHost.hpp"
#include "Host.hpp"
#include <SDL3/SDL.h>

#include <array>
#include <cassert>
#include <vector>

namespace th08 {
bool RuntimeHost::ReadFile(const char*, std::vector<u8>&) { assert(false); return false; }
void desktop::th08_midi_event(int, const unsigned char*, unsigned, unsigned) { assert(false); }
extern "C" const u32* sdl_audio_stats();
}

namespace {
using namespace th08;

void wait_for_mix(bool audible) {
    const auto frames = sdl_audio_stats()[2];
    const auto deadline = SDL_GetTicks() + 2000;
    do {
        const auto* stats = sdl_audio_stats();
        assert(!stats[4]);
        // Slot ten holds the float bits of the last buffer's RMS.
        if (stats[2] > frames && (stats[10] != 0) == audible) return;
        SDL_Delay(5);
    } while (SDL_GetTicks() < deadline);
    assert(false && "no callback with the expected output level");
}

void playback() {
    auto& sound = sound_device();
    const WaveFormat format{1, 1, 22050, 22050, 1, 8};
    std::array<u8, 256> pcm{};
    pcm.fill(160);
    const auto open = [&] { return sound.create_pcm(1, format, pcm.data(), pcm.size()); };
    assert(SDL_SetHintWithPriority(SDL_HINT_AUDIO_DRIVER, "missing-test-driver", SDL_HINT_OVERRIDE));
    assert(open() < 0 && !sdl_audio_stats()[0] && sdl_audio_stats()[4]);
    assert(!SDL_WasInit(SDL_INIT_AUDIO));

    assert(SDL_SetHintWithPriority(SDL_HINT_AUDIO_DRIVER, "dummy", SDL_HINT_OVERRIDE));
    for (bool shared : {false, true}) {
        if (shared) assert(SDL_InitSubSystem(SDL_INIT_AUDIO));
        sdl_audio_pause(true);
        assert(open() == 0 && sdl_audio_stats()[0] && !sdl_audio_stats()[4]);
        assert(sound.play(1, 0, 1) == 0);
        sdl_audio_pause(false);
        wait_for_mix(true);
        assert(sound.volume(1, -10000) == 0);
        wait_for_mix(false);
        sdl_audio_pause(true);
        const auto paused = sdl_audio_stats()[2];
        SDL_Delay(80);
        assert(sdl_audio_stats()[2] == paused);
        assert(sound.position(1, 0) == 0);
        assert(sound.volume(1, 0) == 0);
        sdl_audio_pause(false);
        wait_for_mix(true);
        sound.release(1);
        sdl_audio_shutdown();
        sdl_audio_shutdown();
        assert(!sdl_audio_stats()[0] && !sdl_audio_stats()[3]);
        if (shared) {
            assert(SDL_WasInit(SDL_INIT_AUDIO));
            SDL_QuitSubSystem(SDL_INIT_AUDIO);
        }
        assert(!SDL_WasInit(SDL_INIT_AUDIO));
    }
}
}

int main() {
    playback();
    SDL_Quit();
}
