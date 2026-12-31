// Exercise the actual TH20 DirectSound-shaped mixer and proactive queue
// using the Windows SDK's original structures and SDL's dummy device.
#include <windows.h>
#include <mmsystem.h>
#include "platform/Audio.hpp"
#include <SDL3/SDL.h>
#include <algorithm>
#include <cassert>
#include <cstring>

extern "C" SDL_IOStream* th20_music_stream();
extern "C" void sdl_music_resource_changed();
static bool installed = false;

// Only replace access to the absolute virtual music directory. Keep SDL's
// stream, the actual decoder and the game's fallback behavior in the test.
extern "C" SDL_IOStream* SDLCALL TestAudioFile(const char* path, const char* mode) {
    assert(!std::strcmp(path, "/bgm-ogg/th20_01.ogg") && !std::strcmp(mode, "rb"));
    static const char damaged[] = "OggS";
    return installed ? SDL_IOFromConstMem(damaged, sizeof damaged) : nullptr;
}

static void checkOptionalTrack() {
    auto* stream = th20_music_stream();
    assert(stream && SDL_SeekIO(stream, 16, SDL_IO_SEEK_SET) == 16);
    auto readSilence = [&] {
        unsigned char pcm[64];
        std::memset(pcm, 0xff, sizeof pcm);
        SDL_ClearError();
        assert(SDL_ReadIO(stream, pcm, sizeof pcm) == sizeof pcm);
        for (auto byte : pcm) assert(!byte);
        return std::strstr(SDL_GetError(), "th20_01.ogg") != nullptr;
    };
    assert(!readSilence()); // optional file absent
    installed = true;
    sdl_music_resource_changed();
    assert(readSilence());  // now present but damaged
    assert(!readSilence()); // repeated refills do not repeat the warning
    sdl_music_resource_changed();
    assert(readSilence());
    assert(SDL_CloseIO(stream));
}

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

#ifdef TEST_PLAYBACK_RETRY
#include "playback-retry.hpp"

static void retryPlayback() {
    using namespace th20::web::audio;
    assert(device().initialize(2, 44100, 16));
    rejectPause = true;
    pause(true);
    assert(!rejectPause && !statistics().paused && statistics().error == 2);
    const auto playing = statistics().mixed_frames;
    pump();
    assert(statistics().mixed_frames > playing);
    pause(true);
    assert(statistics().paused);
    shutdown();

    // Start a fresh stream so the previous failure cannot mask this one.
    assert(device().initialize(2, 44100, 16) && !statistics().error);
    pump();
    pause(true);
    assert(statistics().paused);
    const auto before = statistics().mixed_frames;
    rejectResume = true;
    pause(false);
    assert(!rejectResume && statistics().paused && statistics().error == 2);
    SDL_Delay(100);
    pump();
    assert(statistics().mixed_frames == before);
    pause(false);
    assert(!statistics().paused);
    for (int i = 0; i < 200 && statistics().mixed_frames == before; ++i) {
        SDL_Delay(5);
        pump();
    }
    assert(statistics().mixed_frames > before);
    shutdown();
}
#endif

int main() {
    using namespace th20::web::audio;
    assert(SDL_SetHintWithPriority(SDL_HINT_AUDIO_DRIVER, "unavailable", SDL_HINT_OVERRIDE));
    assert(!device().initialize(2, 44100, 16));
    assert(!ready() && statistics().error != 0);
    assert(SDL_SetHintWithPriority(SDL_HINT_AUDIO_DRIVER, "dummy", SDL_HINT_OVERRIDE));
    checkOptionalTrack();
#ifdef TEST_PLAYBACK_RETRY
    retryPlayback();
#endif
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
