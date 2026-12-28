#pragma once

#include <cstddef>
#include <cstdint>
#include <vector>
#include <SDL3/SDL_timer.h>
#include <eagler/input/LauncherKeyboard.hpp>

#ifdef EAGLER_NATIVE_TOUCH
#include <eagler/input/NativeTouch.hpp>
#include <eagler/input/SdlWindowInput.hpp>
#endif

namespace th08::desktop {
#ifdef EAGLER_NATIVE_TOUCH
template<class Runtime,class Controller>
void sync_controls(Runtime& runtime,Controller& touch,void (*cancel_touch)()){
    const auto& practice=runtime.app.session.practice;
    if(eagler::touch::SetGameState(practice.replay,practice.enabled,practice.menu))cancel_touch();
    const auto controls=eagler::touch::Sample();
    if(touch.set_mode(controls.mode))cancel_touch();
    touch.enabled=controls.enabled;touch.unlimited=controls.mode==1;
    touch.two_finger=controls.twoFinger;touch.double_tap=controls.doubleTap;touch.sensitivity=controls.sensitivity;
    touch.controls(controls.fire,controls.focus,controls.bomb,controls.escape,
        controls.joystickX*32767.f,controls.joystickY*32767.f);
}

template<class Runtime>
void apply_volume(Runtime& runtime,int music,int effects,bool committed){
    auto config=runtime.app.session.display_config;
    config.music_volume=std::int8_t(music);
    config.sound_volume=std::int8_t(effects);
    if(committed)runtime.app.session.display_config=config;
    runtime.apply_volume(config);
}
#endif
struct TickTiming {
    std::uint64_t logic=0, draw=0, present=0, audio=0;
    bool submitted=false;
};
// Presentation can occur inside an update or draw. Count its time once.
class PhaseTimer {
    std::uint64_t* destination;
    const std::uint64_t* presented;
    std::uint64_t started,submitted;
public:
    PhaseTimer(std::uint64_t* result,const std::uint64_t* present)
        :destination(result),presented(result?present:nullptr),started(result?SDL_GetTicksNS():0),
         submitted(presented?*presented:0){}
    ~PhaseTimer(){if(destination)*destination+=SDL_GetTicksNS()-started-(presented?*presented-submitted:0);}
    PhaseTimer(const PhaseTimer&)=delete;
    PhaseTimer& operator=(const PhaseTimer&)=delete;
};
class PresentationMeasurement {
    TickTiming& result;
    bool* enabled;
    const std::uint64_t* presented;
public:
    PresentationMeasurement(TickTiming& timing,bool* measure,std::uint64_t* present)
        :result(timing),enabled(measure),presented(present){
        result={};
        if(enabled){*enabled=true;*present=0;}
    }
    ~PresentationMeasurement(){if(enabled){*enabled=false;result.present=*presented;}}
    PresentationMeasurement(const PresentationMeasurement&)=delete;
    PresentationMeasurement& operator=(const PresentationMeasurement&)=delete;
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
inline void th08_reset_browser_keyboard(){eagler::input::Keyboard().Clear();}
inline int th08_frame_ready(){return 1;}
inline int th08_keyboard_gamepad_dpad(){return 0;}
int th08_limit_presentation_to_60();
void th08_frame_finished(int result, double milliseconds);
}
