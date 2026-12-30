#pragma once
#include <cstdint>
#include <filesystem>

namespace soew::portable {
inline std::filesystem::path content, save, replay;
void PrepareReplay(const std::filesystem::path& path);
bool ReplayFailed();
#ifdef _WIN32
void* LockReplays(const std::filesystem::path& path);
void UnlockReplays(void* handle);
#endif
}

void host_present(const std::uint32_t* pixels, int w, int h);
void host_text(std::uint32_t*, int, int, int, int, int, int, int, int,
               const wchar_t*, int, const wchar_t*, int, int, unsigned, unsigned, int, unsigned);
void host_title(const wchar_t*);
void host_fullscreen(int);
void host_replay();
void host_exit();
int host_decode(const char*, int, wchar_t*, int);
int host_has_cell(wchar_t, int);
void host_paint_cells(std::uint32_t*, int, int, const wchar_t*, unsigned, int, int, unsigned, int);
void host_audio_write(unsigned, void*, const void*, unsigned);
void host_audio_pause(int);
void host_audio_reset(unsigned);
extern "C" {
double soew_web_touch_motion();
int soew_web_dialogue_fast_forward();
void soew_host_close();
void soew_host_audio_done(void*);
double soew_host_frame();
void soew_host_focus(bool);
void soew_host_key(unsigned, bool, bool, unsigned);
void soew_host_pointer(unsigned, int, int, int);
int soew_full_start(int, int, int, int, double, double);
int soew_full_import_replay();
int soew_full_input_scene(int, int);
void soew_full_audio_levels(double, double);
void soew_full_fullscreen_changed(bool);
void soew_full_virtual_reset();
int soew_full_virtual_input(unsigned, unsigned);
int soew_full_start_confirmed_coop(int, int, int, int, int, int, int, int, std::uint32_t, unsigned, int, int, int, int);
void soew_full_coop_audio_gate(int);
int soew_full_coop_paused();
int soew_full_coop_track();
int soew_full_coop_music(int);
unsigned soew_full_coop_frame();
int soew_full_coop_save(unsigned);
int soew_full_coop_confirm(unsigned);
int soew_full_coop_restore(unsigned);
int soew_full_confirmed_step(unsigned, double, double, double);
std::uint32_t soew_full_confirmed_hash();
unsigned soew_full_coop_effects();
}
