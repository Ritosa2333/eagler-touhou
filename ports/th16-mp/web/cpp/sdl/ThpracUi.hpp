#pragma once
#include "../game/Practice.hpp"

#include <array>
#include <eagler/thprac/PracticeInput.hpp>
#include <eagler/thprac/PracticeKeyMonitor.hpp>
#include <eagler/thprac/PracticePointer.hpp>
#include <eagler/thprac/PracticeSpeed.hpp>

namespace th16::sdl {
class Application;

class ThpracUi {
public:
    bool initialize(Application&);
    void shutdown();
    void key(int di, bool down);
    void clear();
    void poll(Application&, const u8* keys, u32 directions);
    bool captures_input() const;
    void render(Application&);
    void point(unsigned type, float x, float y);
    bool touch(unsigned type, int id, float x, float y);
    void cancel_pointer();
    void scroll(float amount);
    void presented();
    bool accepts_gamepad() const { return !disable_gamepad; }
    float frames_per_second(bool replay, u32 held) const;

private:
    bool open(int stage, int spell);
    void practice_window(Application&);
    void cheat_window(Application&);
    void advanced_window(Application&);
    void information_window(const Application&);
    void speed_options(Application&);
    void key_monitor_options();
    void render_key_monitor();
    bool pointer_inside(float x, float y) const;
    bool enabled = false, advanced = false, cheats = false, information = false;
    bool selection_open = false, new_selection = false, previous_open = false;
    bool previous_practice = false, capture_frame = false, keyboard_monitor = false;
    bool mouse_held = false, mouse_press = false;
    int pointer_id = 0;
    bool pointer_active = false;
    int ui_language = 1, warp = 0, chapter = 1;
    eagler::thprac::PracticeSpeed speed, pending_speed;
    bool unrestricted_fps = false, accelerate_touch = false;
    bool bgm_follows_game = false;
    float bgm_speed = 1.f, bgm_pitch_octaves = 0.f;
    bool input_diagnostics = false, disable_gamepad = false, about_license = false;
    u64 latency_started = 0;
    std::array<float,60> latencies{};
    size_t latency_count = 0, latency_cursor = 0;
    float mouse_x = -1, mouse_y = -1, mouse_wheel = 0;
    float touch_start_y = 0;
    bool touch_scroll = false;
    u32 directions = 0, held_buttons = 0, pressed_buttons = 0;
    PracticeSelection stage_settings, spell_settings;
    std::array<bool,256> keys{}, previous_keys{}, pressed{};
    PracticeSelection selection;
    eagler::thprac::PracticePointer pointer;

public:
    eagler::thprac::PracticeInput input;
    eagler::thprac::PracticeKeyMonitor key_monitor;
};
}
