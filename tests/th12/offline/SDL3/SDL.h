#pragma once
#include "SDL_audio.h"
#include <cstdlib>

constexpr int SDL_INIT_AUDIO = 1;
constexpr const char* SDL_HINT_AUDIO_DEVICE_SAMPLE_FRAMES = "frames";
inline bool SDL_InitSubSystem(int) { return true; }
inline bool SDL_SetHint(const char*, const char*) { return true; }
inline const char* SDL_GetError() { return "no device"; }
inline void SDL_free(void* ptr) { std::free(ptr); }
inline const char* SDL_getenv(const char*) { return nullptr; }
inline const char* SDL_GetBasePath() { return nullptr; }
inline char* SDL_GetPrefPath(const char*, const char*) { return nullptr; }
inline unsigned long long SDL_GetPerformanceCounter() { return 0; }
inline unsigned long long SDL_GetPerformanceFrequency() { return 1; }
