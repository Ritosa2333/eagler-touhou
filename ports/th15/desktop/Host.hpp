#pragma once

#include <SDL3/SDL_events.h>
#include <cstdint>

namespace th15::desktop {
inline bool practice_enabled = true;
#ifdef THPRAC_PORTABLE
inline int practice_locale = -1; // Use the fork configuration unless overridden by the launcher.
#else
inline int practice_locale = 0;
#endif
struct State {
    unsigned stage = 0, cursor = 0, expected = 0;
    std::uint64_t score = 0;
    bool active = false, loading = false, completed = false, exiting = false;
};
struct FrameTiming {
    std::uint64_t update_draw = 0, present = 0, audio = 0;
};

bool frame(bool benchmark, FrameTiming* timing);
bool event(const SDL_Event& event);
State state();
bool return_to_title();
void shutdown();
}

extern "C" {
int th15_initialize();
void th15_loop_start();
void th15_loop_pause(unsigned enabled);
void th15_always_hitbox(unsigned enabled);
const char* th15_error();
int th15_save_scores();
void th15_render_scale(unsigned scale);
void th15_music_enabled(unsigned enabled);
void th15_set_native_volume(int music,int effects,bool committed);
void th15_touch(unsigned type,int id,float x,float y);
const char* eagler_replay_inspect(const unsigned char* bytes, unsigned size);
int eagler_replay_open(const char* path, unsigned stage);
}
