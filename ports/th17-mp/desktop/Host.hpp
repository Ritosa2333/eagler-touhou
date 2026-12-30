#pragma once

#include <SDL3/SDL_events.h>
#include <array>
#include <cstddef>
#include <cstdint>

namespace eagler::netplay { class RoomHost; }

namespace th17::desktop {
struct FrameTiming {
    std::uint64_t update_draw=0,present=0,audio=0;
};
struct RoomFrame {
    unsigned frame=0,confirmed=0,stage=0,corrections=0,resimulated=0,delay=0;
    unsigned score=0,recorded_score=0;
    bool open=false,active=false,spectator=false,ready=false,exiting=false,uploading=false;
    bool replay_complete=false,connected=false,peer_left=false,results=false;
    bool can_save_replay=false,can_control_spectator=false;
};

bool event(const SDL_Event& event);
bool frame(bool continuation,FrameTiming* timing,bool uncapped=false);
bool needs_service();
RoomFrame room_frame();
// Same scalar words as the optimized Web room fixture, including its state hash.
using RoomState=std::array<unsigned,39>;
RoomState room_state(unsigned confirmed=0);
bool open_room(const unsigned* words,unsigned size,const char* relay,const char* spectator);
void attach_room_chat(eagler::netplay::RoomHost& host);
bool open_replay(const unsigned char* bytes,std::size_t size,const unsigned* build);
bool leave_room();
bool save_replay();
void shutdown();
}

extern "C" {
int th17_initialize();
void th17_render_scale(unsigned scale);
void th17_loop_start();
void th17_loop_pause(unsigned enabled);
void th17_music_enabled(unsigned enabled);
void th17_always_hitbox(unsigned enabled);
void th17_touch(unsigned type, int id, float x, float y);
void th17_touch_cancel();
void th17_set_native_volume(int music, int effects, bool committed);
void th17_loop_stop();
const char* th17_error();
int th17_save_scores();
void th17_room_trace(unsigned enabled);
const char* th17_mp_spectator_state();
int th17_mp_spectator_control(const char* run,const char* action,unsigned target);
}
