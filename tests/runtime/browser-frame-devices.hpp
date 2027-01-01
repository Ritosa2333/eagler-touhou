#pragma once
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <eagler/presentation/Extrapolation.hpp>
#include "FrameCadence.hpp"
#ifdef HAS_INTERPOLATION
#include "PresentationCadence.hpp"
touhou::sdl::PresentationCadence presentation;
bool limit_presentation_60 = false;
#endif

using EM_BOOL = int;
constexpr EM_BOOL EM_FALSE = 0, EM_TRUE = 1;
EM_BOOL (*callback)(double, void*);
void* epoch;
void emscripten_request_animation_frame_loop(decltype(callback) next, void* owner) {
    callback = next;
    epoch = owner;
}

bool running = true, suspended = false;
unsigned loop_epoch = 0, steps = 0, reported = 0;
double previous_frame = -1, previous_period = 1. / 60., stamp = 0;
double emscripten_get_now() { return stamp; }
double runtime_milliseconds() { return stamp; }
bool sample_and_tick() { ++steps; return true; }
void th15_browser_frame(int, double, unsigned count, bool) { reported += count; }
void th17_browser_frame(int, double, unsigned count, bool) { reported += count; }
void th17_browser_frame_begin() {}

// The ordinary stage does not load resources or show practice controls.
bool loading_held = false, loading_preserve_keyboard = false;
bool practice_fast = false, practice_slow = false, practice_debug = false;
double presentation_start = -1, window_start = 0;
unsigned presentation_frames = 0, window_ticks = 0;
float presentation_fps = 60, measured_fps = 60;
void count_presentation(bool, double) {}
void reset_presentation_clock() {}
void clear_inputs(bool) {}
struct { bool hosted; int vk; } keyboard_map[1]{};
namespace th15 { enum class PauseScreen { Inactive }; }
struct Stage {
    struct { bool enabled, replay; eagler::thprac::PracticeSpeed speed; } practice;
    struct { bool practice_record; } progress;
    struct { float presentation_fps; }* display;
    struct {
        struct { bool defer; bool commit() { return true; } } backend;
        struct {
            bool enabled;
            void reset() {}
            bool present(decltype(backend)&, float, bool) { return true; }
        } presentation;
    } graphics;
    struct { void pump() {} } audio_device;
    struct { struct { th15::PauseScreen screen; } state; }* pause;
    bool loading_startup, exiting;
    int pending_load;
    bool loading_waiting() { return false; }
    bool advance_loading(double) { return false; }
    bool complete_loading() { return false; }
    bool scene() { return true; }
} stage{}, *app = &stage;
struct ThpracUi { static bool render(Stage&) { return true; } };

void check_display_times() {
    const auto check = [](double time, unsigned expected) {
        stamp = time;
        steps = reported = 0;
        const auto active = callback(time, epoch);
        if (!active || steps != expected || reported != expected)
            std::fprintf(stderr, "timestamp %.3f ms, expected %u steps, got %u, reported %u\n",
                         stamp, expected, steps, reported);
        assert(active && steps == expected && reported == expected);
    };
    constexpr double frame = 1000. / 60.;
    double now = 40000;
    check(now, 0);
    check(now += frame, 1);
    for (double gap : {100., 35., 680.}) {
        check(now += gap, 1);
        check(now, 0);
        check(now += frame, 1);
    }
    for (double back : {20., 35., 100.}) {
        check(now - back, 0);
        check(now, 0);
        check(now += frame, 1);
    }
}
