// Exercise the actual TH20 DirectSound-shaped mixer and proactive queue
// using the Windows SDK's original structures and SDL's dummy device.
#include <windows.h>
#include <mmsystem.h>
#include "platform/Audio.hpp"
#include <SDL3/SDL.h>
#include <algorithm>
#include <cassert>
#include <cstring>

// Pause remembers the playing bit before Stop and replays only those voices
// on resume. A completed one-shot must not be included in that set.
static void checkPauseState(th20::web::audio::SoundBuffer& sample) {
    using namespace th20::web::audio;
    void* data = nullptr;
    DWORD size = 0;
    assert(sample.Lock(1024, 4, &data, &size, nullptr, nullptr, 0) == S_OK && size == 4);
    const std::int16_t marker[]{16384, 16384};
    std::memcpy(data, marker, sizeof marker);
    assert(sample.Unlock(data, size, nullptr, 0) == S_OK);
    assert(sample.Play(0, 0, 0) == S_OK);
    DWORD status = 0;
    assert(sample.GetStatus(&status) == S_OK && status == DSBSTATUS_PLAYING);
    float pcm[4096]{};
    assert(render(pcm, 64) == 64);
    assert(*std::max_element(pcm, pcm + 128) > 0.1f);
    assert(sample.GetStatus(&status) == S_OK && status == DSBSTATUS_PLAYING);
    assert(render(pcm, 2048) == 2048);
    assert(sample.GetStatus(&status) == S_OK && status == 0);
    DWORD cursor = 0;
    assert(sample.GetCurrentPosition(&cursor, nullptr) == S_OK && cursor == 0);
    assert(sample.Stop() == S_OK);
    assert(sample.Play(0, 0, DSBPLAY_LOOPING) == S_OK);
    assert(render(pcm, 2048) == 2048);
    assert(*std::max_element(pcm, pcm + 4096) > 0.1f);
    assert(sample.GetStatus(&status) == S_OK && status == (DSBSTATUS_PLAYING | DSBSTATUS_LOOPING));
    assert(sample.Stop() == S_OK);
    assert(sample.GetStatus(&status) == S_OK && status == 0);
}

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
        checkPauseState(*sample);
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
