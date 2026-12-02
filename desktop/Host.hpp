#pragma once

#include <cstdint>
#include <string>

namespace th11::desktop {
struct Paths {
    std::string assets, saves, font;
};
inline Paths paths;

struct ReplayFrame {
    unsigned stage = 0, cursor = 0, consumed = 0, expected = 0;
    std::uint64_t score = 0;
    bool active = false, loading = false, result = false, replay = false, finished = false;
};

struct FrameTiming {
    std::uint64_t update_draw = 0, present = 0, audio = 0;
};

void schedule(void (*callback)(void*), void* data, int delay);
void set_replay_file(std::string path);
bool open_replay(const std::string& path, unsigned stage = 0);
bool frame(bool single_tick, FrameTiming* timing);
ReplayFrame status();
void request_close();
}  // namespace th11::desktop

extern "C" {
int th11_initialize();
const char* th11_error();
void th11_loop_start();
int th11_save_scores();
void th11_audio_close();
int th14_replay_open_ready();
}
