#pragma once

#include <cstddef>
#include <cstdint>
#include <vector>

namespace th08::desktop {
struct TickTiming {
    std::uint64_t logic=0, draw=0, present=0, audio=0;
    bool submitted=false;
};
TickTiming last_tick_timing();
void request_stop();
#ifdef TH08_NATIVE_ROOM
void request_room_return();
#endif
bool practice_enabled();
int practice_locale();
bool write_practice_file(const char* filename, const void* data, std::size_t size);
std::vector<char> read_practice_file(const char* filename);
void th08_midi_event(int operation, const unsigned char* data, unsigned size, unsigned time);

// Desktop counterparts of the browser frame/input services used by the SDL host.
inline int th08_browser_keyboard(){return 0;}
inline void th08_reset_browser_keyboard(){}
inline int th08_frame_ready(){return 1;}
inline int th08_keyboard_gamepad_dpad(){return 0;}
int th08_limit_presentation_to_60();
void th08_frame_finished(int result, double milliseconds);
}
