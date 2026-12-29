#pragma once

#include <SDL3/SDL_events.h>
#include <cstdint>

namespace th17::desktop {
struct State {
    unsigned stage = 0, cursor = 0, expected = 0;
    std::uint64_t score = 0;
    bool active = false, loading = false, completed = false, exiting = false;
};

struct FrameTiming {
    std::uint64_t update_draw = 0, present = 0, audio = 0;
};

bool frame(bool replay_measurement, FrameTiming* timing);
bool event(const SDL_Event& event);
State state();
bool open_replay(const char* path, unsigned stage);
bool return_to_title();
void shutdown();
}

extern "C" {
int th17_initialize();
void th17_loop_start();
void th17_loop_pause(unsigned enabled);
void th17_music_enabled(unsigned enabled);
void th17_always_hitbox(unsigned enabled);
void th17_touch(unsigned type, int id, float x, float y);
void th17_touch_cancel();
void th17_set_native_volume(int music, int effects, bool committed);
const char* th17_error();
int th17_save_scores();
void th17_render_scale(unsigned scale);
}
