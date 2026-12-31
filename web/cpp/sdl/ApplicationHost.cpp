#ifdef __ANDROID__
#include "PlayerFront.hpp"
#include <eagler/presentation/AndroidSurface.hpp>
#endif
#include <eagler/wasm/Export.hpp>
#include <eagler/presentation/Extrapolation.hpp>
#include "../platform/Application.hpp"
#include "../platform/FrameTiming.hpp"
#include <SDL3/SDL.h>
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#include <emscripten/html5.h>
#else
#include "Host.hpp"
#endif
#include <cmath>
#include "FrameCadence.hpp"
#include "PresentationCadence.hpp"
#include "Renderer.hpp"
#ifdef __ANDROID__
extern "C" void sdl_poll_game_events(th10::browser::Application*);
#endif
#ifdef TH_ENABLE_THPRAC
#include "ThpracUi.hpp"
#include "../game/PracticeConfig.hpp"
#endif
#include <algorithm>
#include <cstddef>
#include <cstring>

extern "C" void sdl_audio_pump();
extern "C" void sdl_audio_pause(th10::u32);
extern "C" void sdl_native_input(th10::browser::Application*);
#ifdef __EMSCRIPTEN__
EM_JS(int, browser_prepare_frame, (), { return Module['runtimePrepare'] ? Module['runtimePrepare']() : 0; });
EM_JS(int, th10_limit_presentation_to_60, (), { return Module['eaglerOptions']?.limitPresentationTo60 ? 1 : 0; });
EM_JS(void, browser_finish_frame, (int result,double milliseconds), { Module['runtimeFinish'](result,milliseconds); });
EM_JS(void, browser_loop_stopped, (), { if(Module['runtimeStopped'])Module['runtimeStopped'](); });
#else
static int browser_prepare_frame(){return 1;}
static int th10_limit_presentation_to_60(){return th10::desktop::limit_presentation();}
static void browser_finish_frame(int result,double){th10::desktop::frame_finished(result);}
static void browser_loop_stopped(){}
#endif
namespace {
double host_clock_ms(){
#ifdef __EMSCRIPTEN__
    return emscripten_get_now();
#else
    return double(SDL_GetTicksNS())/1e6;
#endif
}
th10::browser::Application* application=nullptr;
#ifdef TH_ENABLE_THPRAC
th10::PracticeCadence practice_cadence;
#endif
void reset_practice_cadence(){
#ifdef TH_ENABLE_THPRAC
    practice_cadence.reset();
#endif
}
unsigned loop_epoch=0;bool running=false,suspended=false,presentation_primed=false;double elapsed=0,last=-1,audio_remainder=0,callback_begin=0;touhou::sdl::FrameCadence cadence;touhou::sdl::PresentationCadence presentation;
bool interpolation_ready(){if(!application||application->stopped||!application->initialized||application->world&&application->world->loading)return false;const th10::i32 screen=application->value.screen;return screen==1||screen==4||screen==7||screen==14;}
bool frame(double timestamp,void* epoch){
    if(!running||uintptr_t(epoch)!=loop_epoch)return false;
    const double delta=th10::browser::frame_elapsed(timestamp,last);
    callback_begin=host_clock_ms();
    // Browser responsibilities end at resource readiness and input snapshots.
    // The C++ ApplicationLoop owns deadlines, logic, draw and the original
    // 60Hz cadence, independent of display callback frequency.
    const int ready=browser_prepare_frame();if(!running)return false;
    if(ready<=0||suspended){reset_practice_cadence();sdl_audio_pause(1);cadence.reset();presentation.reset();presentation_primed=false;return true;}
    sdl_audio_pause(0);elapsed+=delta;audio_remainder+=delta*1000;
    const auto milliseconds=th10::u32(std::floor(audio_remainder));audio_remainder-=milliseconds;
    application->audio.advance(milliseconds);
    if(application->world&&application->world->loading){
        reset_practice_cadence();
        // Share the exact object creation sequence with the synchronous test
        // entry point, but yield between owners on the browser thread. Keep
        // gameplay/RNG/recording frozen until the original loading barrier.
        const double deadline=host_clock_ms()+2.;
        do{application->world->advance_loading_step();}while(application->world->loading&&host_clock_ms()<deadline);
        application->sync_views();
#ifdef __ANDROID__
        // A single loading owner can outlast Android's surface teardown.
        // Let SDL release or restore the EGL context before the next draw.
        SDL_PumpEvents();
        if(!eagler::presentation::android_surface::CanSubmitAndroidFrame(SDL_GL_GetCurrentContext()!=nullptr)){
            return true; // The outer lifecycle pump owns suspension and reset.
        }
#endif
        if(application->world->loading){application->engine.device.present_frame();sdl_audio_pump();browser_finish_frame(0,host_clock_ms()-callback_begin);cadence.reset();presentation.reset();presentation_primed=false;return true;}
    }
    // Some Emscripten SDL builds fall back to millisecond gettimeofday for
    // performance counters. Use the display's timestamp for cadence, avoiding
    // a late/early callback's CPU work moving the next deadline across a VSync.
    // Match TH08: locked presentation uses the authored fixed-tick draw, with
    // no extra interpolated draws. Keep logic/input and audio cadence intact.
#ifdef __ANDROID__
    const bool follow_swap=touhou::sdl::current()->timing.SingleStep();
#else
    constexpr bool follow_swap=false;
#endif
    const bool limit60=follow_swap||th10_limit_presentation_to_60()!=0;
#ifdef __ANDROID__
    const bool native_deadline_sampling=!limit60;
#else
    constexpr bool native_deadline_sampling=false;
#endif
    const bool presentation_ready=interpolation_ready()&&!limit60,fast=touhou::sdl::PresentationCadence::fast_sample(delta);if(presentation_ready)presentation.advance(delta);else presentation.reset();if(!presentation_ready||!native_deadline_sampling&&(!presentation.high_refresh||!fast))presentation_primed=false;
    // Each synchronized tick consumes a full step. Discard the old high-refresh
    // fraction so it cannot advance the first frame after high refresh resumes.
    if(follow_swap)cadence.reset();
    const double simulation_delta=follow_swap?touhou::sdl::FrameCadence::interval:delta;
    unsigned ticks=cadence.advance(simulation_delta);int result=0;sdl_defer(1);
#ifdef TH_ENABLE_THPRAC
    const double period=th10::browser::ThpracUi::simulation_interval(*application);
    if(period!=practice_cadence.period){practice_cadence.period=period;practice_cadence.reset();}
    if(std::abs(period-1./60.)>1e-12){ticks=practice_cadence.advance(delta);presentation.reset();presentation_primed=false;}
    else practice_cadence.reset();
#endif
    const bool tick_due=ticks!=0;
#ifdef __ANDROID__
    const bool local=playerfront::requested && application->value.screen==7
        && !(application->state.game.flags&0x20) && !application->state.practice.replay
        && application->world && application->world->actors.session
        && !(application->world->actors.session->session_flags&0x74) && !application->world->motion.playing;
    if(tick_due||!limit60)playerfront::begin(local);
#endif
    for(unsigned tick=0;tick<ticks&&!result;++tick){sdl_native_input(application);result=application->step(true);}
    const bool high=(presentation.high_refresh||native_deadline_sampling)&&interpolation_ready();if(high&&(fast||native_deadline_sampling)&&!presentation_primed&&tick_due)presentation_primed=true;const bool interpolate=high&&(fast||native_deadline_sampling)&&presentation_primed;float frame_alpha=1.0f;
    sdl_defer(0);bool presented=false;
    const bool frozen=application->world&&application->world->actors.session
        && (application->world->actors.session->session_flags&0x74);
    // Android already has a draw when a gameplay tick ran. Submit it once
    // and reserve the additional draw for display-only callbacks.
    const bool use_tick_draw=native_deadline_sampling&&tick_due&&application->value.screen==7&&
        application->world&&application->world->actors.session&&!frozen;
    if(!result&&high&&!use_tick_draw){
        frame_alpha=interpolate?eagler::presentation::ExtrapolationWeight(cadence.interpolation_alpha()):1.0f;
#ifdef __ANDROID__
        if(!tick_due&&!frozen&&application->value.screen==7&&application->world&&application->world->actors.player)
            sdl_poll_game_events(application);
#endif
        presented=application->presentation_draw(frame_alpha,interpolate,!frozen);
    }else presented=sdl_commit()!=0;
    if(presented&&application)application->presentation_frame();
    sdl_audio_pump();browser_finish_frame(result,host_clock_ms()-callback_begin);
    return running;
}
}
extern "C" {
EAGLER_WASM_EXPORT("sdl_loop_time") double sdl_loop_time(){return elapsed+(running&&!suspended?std::max(0.,host_clock_ms()-callback_begin)/1000.:0.);}
// A deterministic, stopped-loop entry point for replay/regression runners.
// It shares native input, audio progression and the same Application tick.
EAGLER_WASM_EXPORT("sdl_loop_tick") int sdl_loop_tick(th10::browser::Application* app,double seconds,th10::u32 milliseconds){
    if(running)return -1;elapsed+=seconds;app->audio.advance(milliseconds);sdl_native_input(app);return app->step(true);
}
EAGLER_WASM_EXPORT("sdl_loop_pause") void sdl_loop_pause(th10::u32 pause){reset_practice_cadence();suspended=pause!=0;last=-1;cadence.reset();presentation.reset();presentation_primed=false;sdl_audio_pause(pause);}
EAGLER_WASM_EXPORT("sdl_loop_start") void sdl_loop_start(th10::browser::Application* app){
    reset_practice_cadence();application=app;elapsed=audio_remainder=0;cadence.reset();presentation.reset();presentation_primed=false;last=-1;callback_begin=host_clock_ms();running=true;++loop_epoch;
#ifdef __EMSCRIPTEN__
    emscripten_request_animation_frame_loop(frame,reinterpret_cast<void*>(uintptr_t(loop_epoch)));
#endif
}
#ifndef __EMSCRIPTEN__
bool sdl_desktop_frame(){
    double stamp=host_clock_ms();
#ifdef __ANDROID__
    const auto scheduled=touhou::sdl::current()->timing.frame_ms;
    if(scheduled>=0)stamp=scheduled;
#endif
    return frame(stamp,reinterpret_cast<void*>(uintptr_t(loop_epoch)));
}
#endif
EAGLER_WASM_EXPORT("sdl_loop_stop") void sdl_loop_stop(){
    reset_practice_cadence();if(!running&&!application)return;running=false;++loop_epoch;sdl_audio_pause(1);browser_loop_stopped();application=nullptr;
}
}
