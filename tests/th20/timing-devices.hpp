#pragma once
#include <cassert>
#include <cmath>
#include <cstdint>

#define EM_BOOL bool
#define EM_TRUE true
#define EM_FALSE false
#define EM_JS(type, name, args, ...) type name args
using BOOL = int;

static double wall_ms, preparation_ms;
static int samples, updates, draws;
static unsigned audio_ms;
static bool (*callback)(double, void*);
static void* argument;
void emscripten_request_animation_frame_loop(decltype(callback) fn, void* arg) {
    callback = fn;
    argument = arg;
}
double emscripten_get_now() { return wall_ms; }
int browser_prepare_frame() { wall_ms += preparation_ms; return 1; }
void browser_finish_frame(int result, double) { assert(result == 0); }
void browser_loop_stopped() {}
extern "C" void sdl_native_input() { ++samples; }
extern "C" double sdl_loop_time();

namespace th20::web {
namespace audio {
void pause(bool) {}
void advance(std::uint32_t amount) { audio_ms += amount; }
void pump() {}
}
namespace time { void sleep(std::uint32_t) {} }
}

namespace th20::source::program_entry {
struct WindowStatePrefix {
    int quit_requested{}, display_mode{}, draw_counter{};
    unsigned flags{}, reset_delay{};
    double previous_time{}, current_time{}, next_update_time{};
} window_state;
struct Device {
    void bind_texture(void*) {}
    void BeginScene() {}
    void SetTexture(int, void*) {}
    void EndScene() {}
    void Release() {}
} display;
struct GraphicsStatePrefix {
    Device *device = &display, *direct3d = nullptr;
    struct { int PresentationInterval = 1, Windowed = 1; } presentation;
    struct { int frame_skip{}; } configuration;
} graphics_state;
Device* device(const GraphicsStatePrefix&) noexcept;
unsigned graphics_event_flags, render_value_005c5af8;
double update_duration;
int sprite_controller, scheduler_environment, *function_controller = &scheduler_environment;
namespace scheduler {
int dispatch_update(int, int) { ++updates; assert(samples == updates); return 1; }
void dispatch_draw(int, int) { ++draws; }
}
namespace unrecovered {
double read_clock(WindowStatePrefix&) { return std::floor(sdl_loop_time() * 1.e6) / 1.e6; }
void prepare_sprite_draw(int) {}
void reset_sprite_queue(int) {}
void select_viewport(GraphicsStatePrefix&, int) {}
void fn_004d9e30(GraphicsStatePrefix&) { assert(false); }
void fn_004dda60(GraphicsStatePrefix&) {}
void fn_004193e0(WindowStatePrefix&) {}
void fn_004199a0(WindowStatePrefix&) {}
void fn_00419a50(WindowStatePrefix&) {}
}
}
