#pragma once

#include <SDL3/SDL_events.h>
#include <SDL3/SDL_timer.h>
#include <cstdint>

extern "C" {
int th13_desktop_input(const char* path, bool replay);
void th13_desktop_bind(bool hitbox, bool music);
int th13_desktop_suspend(bool paused);
void th13_touch(unsigned type, int id, float x, float y);
int th13_initialize();
const char* th13_error();
unsigned th13_phase();
void th13_key(unsigned scan, unsigned down);
void th13_loop_start();
void th13_loop_stop();
int th13_mp_configure(const unsigned* words, unsigned count);
int th13_mp_connect(const char* url);
int th13_mp_spectator_connect(const char* url, const char* id);
int th13_mp_start();
const char* th13_mp_error();
const unsigned* th13_mp_status();
int th13_room_preview();
int th13_room_return_ready();
int th13_room_return();
const char* th13_mp_spectator_state();
int th13_mp_spectator_control(const char* run, const char* action, unsigned frame);
int th13_mp_spectator_save_replay();
int th13_mp_replay_load(const unsigned char* bytes, unsigned size, const unsigned* build);
const unsigned* eagler_replay_state();
int th13_replay_import(const unsigned char* bytes, unsigned size, const char* name);
int th13_desktop_frame(double delta_ms);
int th13_desktop_poll();
int th13_desktop_title();
void th13_desktop_shutdown();
}

bool th13_desktop_event(const SDL_Event& event);
void th13_desktop_request_replay();
void th13_browser_work_frame(double sequence, double begin, double end, int stage, int end_stage, int phase,
                             unsigned source, unsigned simulated, unsigned rollback, unsigned restores,
                             unsigned presentations, double presentation_at, int ok);

enum class FrameSection { Events, Network, Present, Audio, Count };
bool th13_desktop_timing();
void th13_desktop_record(FrameSection section, std::uint64_t work_ns);

class FrameSectionTimer {
public:
    explicit FrameSectionTimer(FrameSection section)
        : section_(section), enabled_(th13_desktop_timing()), start_(enabled_ ? SDL_GetTicksNS() : 0) {}
    ~FrameSectionTimer() {
        if (enabled_) th13_desktop_record(section_, SDL_GetTicksNS() - start_);
    }

private:
    FrameSection section_;
    bool enabled_;
    std::uint64_t start_;
};
