#pragma once
#include <SDL3/SDL.h>

static bool rejectPause, rejectResume;
static SDL_AudioStream* rejectedResumeStream;

extern "C" bool SDLCALL TestPauseAudioStreamDevice(SDL_AudioStream* stream) {
    if (rejectPause) {
        rejectPause = false;
        return SDL_SetError("pause rejected");
    }
    return SDL_PauseAudioStreamDevice(stream);
}

extern "C" bool SDLCALL TestResumeAudioStreamDevice(SDL_AudioStream* stream) {
    if (rejectResume) {
        rejectResume = false;
        rejectedResumeStream = stream;
        return SDL_SetError("resume rejected");
    }
    return SDL_ResumeAudioStreamDevice(stream);
}
