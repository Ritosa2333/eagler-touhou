#include "SoundPlayer.hpp"
#include <emscripten.h>
#define MINIAUDIO_IMPLEMENTATION
#include "miniaudio.h"

static void ObserveBgmPlayback(SoundPlayer& player, const SoundPlayerCommand& command)
{
#ifdef __EMSCRIPTEN__
    if (player.backgroundMusic && ma_sound_is_playing(player.backgroundMusic))
    {
        const char* path = command.arg1 >= 0 ? player.bgmFileNames[command.arg1] : command.string;
        EM_ASM({
            if (Module.eaglerOptions?.netplayRollbackAudit) {
                globalThis.__eaglerNetplayBgmStarted ||= [];
                globalThis.__eaglerNetplayBgmStarted.push(UTF8ToString($0));
            }
        }, path);
    }
#else
    (void)player; (void)command;
#endif
}

static ma_result PlayAndObserve(ma_sound *sound, SoundPlayer &player, const SoundPlayerCommand &command)
{
    const auto result = ma_sound_start(sound);
    if (sound == player.backgroundMusic && command.opcode == AUDIO_START)
        ObserveBgmPlayback(player, command);
    return result;
}

#define ma_sound_start(sound) PlayAndObserve(sound, *this, *commandCursor)
#include "SoundPlayer.cpp"
