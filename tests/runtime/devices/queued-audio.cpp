// Exercise the actual TH20 DirectSound-shaped mixer and proactive queue
// using the Windows SDK's original structures and SDL's dummy device.
#include <windows.h>
#include <mmsystem.h>
#include "platform/Audio.hpp"
#include <SDL3/SDL.h>
#include <cassert>

int main() {
    using namespace th20::web::audio;
    assert(SDL_SetHintWithPriority(SDL_HINT_AUDIO_DRIVER, "unavailable", SDL_HINT_OVERRIDE));
    assert(!device().initialize(2, 44100, 16));
    assert(!ready() && statistics().error != 0);
    assert(SDL_SetHintWithPriority(SDL_HINT_AUDIO_DRIVER, "dummy", SDL_HINT_OVERRIDE));
    for (int run = 0; run < 2; ++run) {
        assert(device().initialize(2, 44100, 16));
        assert(ready() && !statistics().error);
        DSBUFFERDESC desc{};
        desc.dwBufferBytes = 4096;
        SoundBuffer* sample = nullptr;
        assert(device().CreateSoundBuffer(&desc, &sample, nullptr) == S_OK);
        assert(sample->SetCurrentPosition(1024) == S_OK);
        DWORD cursor = 0;
        assert(sample->GetCurrentPosition(&cursor, nullptr) == S_OK && cursor == 1024);
        auto before = statistics().mixed_frames;
        SDL_Delay(75);
        assert(statistics().mixed_frames == before);
        pump();
        assert(statistics().mixed_frames > before && !statistics().error);
        pause(true);
        before = statistics().mixed_frames;
        SDL_Delay(100);
        pump();
        assert(statistics().mixed_frames == before && statistics().paused);
        pause(false);
        for (int i = 0; i < 200 && statistics().mixed_frames == before; ++i) {
            SDL_Delay(5);
            pump();
        }
        assert(statistics().mixed_frames > before && !statistics().paused);
        sample->Release();
        shutdown();
        shutdown();
        assert(!ready() && !(SDL_WasInit(SDL_INIT_AUDIO) & SDL_INIT_AUDIO));
    }
}
