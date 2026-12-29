#pragma once
#include <cstdint>

#if defined(_WIN32)
#ifdef th04_engine_EXPORTS
#define TH04_API __declspec(dllexport)
#else
#define TH04_API __declspec(dllimport)
#endif
#else
#define TH04_API __attribute__((visibility("default")))
#endif

// Only the emulator library sees SDL2. All views are owned by the emulator
// and valid until the next advance or shutdown.
struct Th04Frame {
    const std::uint32_t* pixels;
    const float* samples;
    int sampleCount;
    int rate;
    unsigned displays;
    const char* program;
    unsigned gameTicks;
    int secondX;
};
extern "C" {
TH04_API void th04_engine_start(bool cooperative);
TH04_API int th04_engine_step(unsigned keys,unsigned second,Th04Frame* frame);
TH04_API void th04_engine_stop();
}
