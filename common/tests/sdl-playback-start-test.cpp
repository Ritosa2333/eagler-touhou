#include <eagler/audio/SdlPlaybackStart.hpp>
#include <SDL3/SDL_hints.h>
#include <atomic>
#include <cstdio>

static void SDLCALL supply(void* userdata, SDL_AudioStream* stream, int needed, int)
{
    if (needed <= 0) return;
    float samples[512]{};
    if (SDL_PutAudioStreamData(stream, samples, sizeof(samples)))
        static_cast<std::atomic<int>*>(userdata)->fetch_add(1);
}

int main()
{
    SDL_SetHintWithPriority(SDL_HINT_AUDIO_DRIVER, "unavailable-test-driver", SDL_HINT_OVERRIDE);
    eagler::audio::SdlPlaybackStart start;
    SDL_AudioStream* stream = nullptr;
    std::atomic<int> calls{0};
    auto pump = [&](bool suspended) {
        start.Pump(stream, suspended, {SDL_AUDIO_F32, 2, 44100}, supply, &calls);
    };
    pump(false);
    if (stream) return 1;
    SDL_SetHintWithPriority(SDL_HINT_AUDIO_DRIVER, "dummy", SDL_HINT_OVERRIDE);
    SDL_Delay(300);
    pump(true);
    if (stream) return 2;
    pump(false);
    if (!stream) return 3;
    auto* first = stream;
    for (int i = 0; i < 100 && !calls.load(); ++i) {
        pump(false);
        SDL_Delay(10);
    }
    if (first != stream || !calls.load()) return 4;
    SDL_DestroyAudioStream(stream);
    SDL_Quit();
    std::puts("Playback recovered after a failed first open, with no stream opened while suspended");
}
