#pragma once

#include <SDL3/SDL_events.h>
#include <cstddef>
#include <cstdint>

namespace eagler::netplay { class RoomHost; }

namespace th15::desktop {
struct FrameTiming {
    std::uint64_t update_draw=0,present=0,audio=0;
};
struct RoomFrame {
    unsigned frame=0,confirmed=0,stage=0,corrections=0,resimulated=0,delay=0;
    bool open=false,active=false,spectator=false,ready=false,exiting=false,uploading=false;
    bool replay_complete=false,startup_failed=false;
    unsigned score=0,recorded_score=0;
    bool results=false,connected=false,peer_left=false;
    bool can_save_replay=false,can_control_spectator=false;
};

bool event(const SDL_Event& event);
bool frame(double seconds,bool continuation,FrameTiming* timing);
bool needs_service();
RoomFrame room_frame();
bool open_room(const unsigned* words,unsigned size,const char* relay,const char* spectator,unsigned viewers);
bool open_replay(const unsigned char* bytes,std::size_t size,const unsigned* build);
void attach_room_chat(eagler::netplay::RoomHost& host);
bool leave_room();
bool save_replay();
void shutdown();
}

extern "C" {
int th15_initialize();
void th15_render_scale(unsigned scale);
void th15_loop_start();
void th15_loop_stop();
void th15_loop_pause(unsigned enabled);
void th15_always_hitbox(unsigned on);
void th15_music_enabled(unsigned enabled);
void th15_set_native_volume(int music,int effects,bool committed);
void th15_touch(unsigned type,int id,float x,float y);
void th15_touch_cancel();
const char* th15_error();
const char* th15_mp_error();
int th15_save_scores();
const char* th15_mp_spectator_state();
int th15_mp_spectator_control(const char* run,const char* action,unsigned target);
}
