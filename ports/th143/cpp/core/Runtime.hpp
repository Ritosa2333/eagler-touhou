#pragma once

#include <cstdint>

struct Command{float texture,x0,y0,w0,h0,x,y,w,h,rotation,alpha,r,g,b,blend,layer;};
struct BootState{int screen=0,substate=0,selected=0,frame=0,ready=0,unknown=0,lastUnknown=0,message=0,bgm=100,se=80,page=0,screenFrame=0,detail=0,track=0,audioSerial=0,scene=0,request=0,requestSerial=0,itemSlot=0,primary=0,secondary=0,primaryId=0,secondaryId=0;};
namespace stage {
struct BgTriangle {float key;float vertices[30];};
}

#ifndef __EMSCRIPTEN__
const stage::BgTriangle* stage_draw_mesh(unsigned offset, unsigned count);
bool stage_unpaused();
struct PlayerView { bool active; float x,y,fast,slow; };
PlayerView stage_player();

extern "C" {
int boot_load(int slot,const uint8_t* data,uint32_t size);
void boot_start();
void boot_host_config(int music,int effects);
void boot_resources_ready();
void boot_step(uint32_t pressed);
void boot_declaration(int day,float width,int lines);
void boot_set_scene_record(int day,int scene,int attempts,int clears,int score,int mask);
const int* boot_progress_state();
int boot_progress_size();
int boot_progress_revision();
int boot_progress_restore(const int*,int size);
void boot_progress_migrate();
void boot_progress_clock(double seconds,int eligible);
int boot_story_mode(int day,int scene);
void boot_fps(float fps,int visible);
int boot_commands();
const Command* boot_draw_buffer();
const BootState* boot_state();
int boot_sound_count();
const int* boot_sound_buffer();
void boot_sound_consume();
void stage_host_options(int alwaysHitbox);
void stage_host_motion(float x,float y,int mode);
int stage_load_story(const uint8_t*,int size);
void stage_story_mode(int mode);
int stage_load_data(const uint8_t*,uint32_t size);
int stage_start(int day,int scene);
void stage_return_to_select();
const int* stage_record();
const int* stage_save_stats();
void stage_restore_record(int attempts,int clears,int score,int mask);
void stage_input(uint32_t held);
const int* stage_camera_state();
void stage_camera_ready(int ready);
void stage_seed(uint32_t seed);
int stage_replay_load(const uint8_t*,int size);
void stage_replay_clear();
int stage_replay_mode();
int stage_replay_frame();
const float* stage_host_applied();
const int* stage_preview_state();
int boot_preview_revision();
void boot_preview_available(int day,int scene,int available);
void stage_replay_finalize(const char*,double,float);
const char* boot_replay_name();
double boot_replay_timestamp();
void stage_replay_clock(double seconds);
void stage_replay_fps(float fps);
int stage_replay_body_size();
const uint8_t* stage_replay_body_ptr();
void boot_replay_ready(int ready);
int boot_replay_entry(int slot,const uint8_t*meta,const char*row,const char*saveRow);
const int* boot_replay_save_state();
void boot_replay_saved(int success);
}
#endif
