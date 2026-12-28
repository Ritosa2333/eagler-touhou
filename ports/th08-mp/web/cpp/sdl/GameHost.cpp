#if defined(EAGLER_WEB_ROOM_HUD) || defined(TH08_NATIVE_ROOM)
#include <eagler/overlay/RoomChat.hpp>
#endif
#include <eagler/wasm/Export.hpp>
#include <eagler/presentation/Extrapolation.hpp>
#include <eagler/thprac/PracticePointer.hpp>
#include <eagler/input/BrowserGamepad.hpp>
#ifdef TH_NATIVE_PLATFORM
#include "PlatformHost.hpp"
#include "../platform/MonotonicClock.hpp"
#include "GraphicsHost.hpp"
#include "FrameCadence.hpp"
#include "PresentationCadence.hpp"
#include "Renderer.hpp"
#include "../game/PresentationAudit.hpp"
#include "ThpracUi.hpp"
#include "../../../portable/input/TouchController.hpp"
#include <SDL3/SDL.h>
#include <memory>
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
#include <eagler/netplay/FrameBudget.hpp>
#include "../multiplayer/NetworkFrameSchedule.hpp"
#include "../multiplayer/RollbackDriver.hpp"
#endif
#ifdef TH_MULTIPLAYER_FIXTURES
#include "../multiplayer/MotionCadenceProbe.hpp"
#endif
#ifdef __EMSCRIPTEN__
#include <emscripten/html5.h>
// New browser shells own all DOM keys; old shells keep the SDL fallback.
EM_JS(int, th08_browser_keyboard, (), {return typeof Module['resetBrowserKeyboard']==='function';});
EM_JS(void, th08_reset_browser_keyboard, (), {Module['resetBrowserKeyboard']?.();});
EM_JS(int, th08_frame_ready, (), {return Module['runtimePrepare']?Module['runtimePrepare']():1;});
EM_JS(void, th08_frame_finished, (int result,double ms), {if(Module['runtimeFinish'])Module['runtimeFinish'](result,ms);});
EM_JS(int, th08_limit_presentation_to_60, (), {return Module['eaglerOptions']?.limitPresentationTo60?1:0;});
EM_JS(int, th08_keyboard_gamepad_dpad, (), {
    let pads;
    try { pads = navigator.getGamepads?.() ?? []; } catch { return 0; }
    let bits = 0;
    for (const pad of pads) {
        if (!pad || !pad.buttons || pad.buttons.length < 16) continue;
        if (!/keyboard|\bkb\b/i.test(String(pad.id || 0))) continue;
        if (pad.buttons[12]?.pressed) bits |= 1;
        if (pad.buttons[13]?.pressed) bits |= 2;
        if (pad.buttons[14]?.pressed) bits |= 4;
        if (pad.buttons[15]?.pressed) bits |= 8;
    }
    return bits;
});
#else
#include "Host.hpp"
using th08::desktop::th08_browser_keyboard;
using th08::desktop::th08_reset_browser_keyboard;
using th08::desktop::th08_frame_ready;
using th08::desktop::th08_frame_finished;
using th08::desktop::th08_limit_presentation_to_60;
using th08::desktop::th08_keyboard_gamepad_dpad;
#endif
namespace th08 {
void sdl_validate_capture();
namespace {
#if defined(TH_PRESENTATION_AUDIT)
struct AuditTimingSample {
    double timestamp_ms=0;
    float delta_ms=0,alpha=1;
    u32 flags=0,simulation_frame=0;
    float camera[26]{};
};
static_assert(sizeof(AuditTimingSample)==128);
constexpr u32 audit_timing_capacity=512;
AuditTimingSample audit_timing[audit_timing_capacity]{};u32 audit_timing_next=0,audit_timing_count=0;
// total milliseconds, maximum milliseconds, call count for Update, semantic
// Draw, presentation Draw, and audio work. Diagnostic builds only.
double audit_phase_profile[12]{};
void audit_phase(u32 slot,double started){const double ms=monotonic_ms()-started;auto* p=audit_phase_profile+slot*3;p[0]+=ms;p[1]=std::max(p[1],ms);p[2]+=1;}
void camera_values(float* out,const SceneCamera& c){
    for(const auto& v:{c.position,c.target_offset,c.up,c.eye_offset}){*out++=v.x;*out++=v.y;*out++=v.z;}*out=c.field_of_view;
}
#endif
std::unique_ptr<BrowserRuntime> runtime;touhou::input::TouchController touch;
struct Key{
    const char* code;const char* sdl;u32 scan,vk;bool hosted=false;SDL_Scancode native=SDL_SCANCODE_UNKNOWN;
#ifndef __EMSCRIPTEN__
    bool pressed=false;
#endif
};
#include "../../../portable/input/KeyboardMap.inc"
SDL_Gamepad* gamepad=nullptr;u32 prepared=0;bool running=false,suspended=false;double elapsed=0,last=-1,frame_begin=0;u32 frames=0,loop_epoch=0,warm_mask=0;touhou::sdl::FrameCadence cadence;touhou::sdl::PresentationCadence display_cadence;touhou::sdl::PresentationGate presentation_gate;
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
multiplayer::NetworkFrameSchedule network_schedule;
std::uint64_t network_session=0;
u32 network_generation=0;
bool network_identity_valid=false;
touhou::input::TouchState forward_touch_state;
int forward_touch_stage=-1;
bool forward_interpolation_ready=false;
#ifdef TH_MULTIPLAYER_FIXTURES
bool fixture_full_hidden_draw=false;
double fixture_cadence[8]{};
#endif
#endif
PracticeCadence practice_cadence;double practice_period=1./60.;
void reset_cadence(){practice_cadence.reset();cadence.reset();
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    network_schedule.reset();network_identity_valid=false;
#ifdef TH_MULTIPLAYER_FIXTURES
    multiplayer::motion_probe::Reset();
#endif
#endif
}
constexpr SDL_GamepadButton gamepad_slots[]={
    SDL_GAMEPAD_BUTTON_SOUTH,SDL_GAMEPAD_BUTTON_EAST,SDL_GAMEPAD_BUTTON_WEST,SDL_GAMEPAD_BUTTON_NORTH,
    SDL_GAMEPAD_BUTTON_LEFT_SHOULDER,SDL_GAMEPAD_BUTTON_RIGHT_SHOULDER,SDL_GAMEPAD_BUTTON_BACK,
    SDL_GAMEPAD_BUTTON_START,SDL_GAMEPAD_BUTTON_LEFT_STICK,SDL_GAMEPAD_BUTTON_RIGHT_STICK,SDL_GAMEPAD_BUTTON_GUIDE,
};
int gamepad_axis(SDL_GamepadAxis axis){const int value=SDL_GetGamepadAxis(gamepad,axis);return value<0?value*1000/32768:value*1000/32767;}
constexpr const char* warmAnimations[]={"etama.anm","enemy.anm","front.anm","times.anm","stg1bg.anm","stg1enm.anm","eff01.anm","stg1txt.anm","stg2bg.anm","stg2enm.anm","eff02.anm","stg2txt.anm","player00.anm","player01.anm","player02.anm","player03.anm","staff01.anm"};
constexpr u32 warmCount=sizeof(warmAnimations)/sizeof(*warmAnimations);
touhou::input::TouchState read_touch_state(){touhou::input::TouchState s;if(!runtime)return s;
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    auto& a=runtime->app;auto& g=a.game;
    if(a.session.netplay.ReadOnly()){s.context=3;return s;}
    if(a.supervisor.state.active==i32(th08::Scene::Ending)){s.context=2;return s;}
    if(a.in_game()&&(g.globals.game_flags&8)){s.context=3;return s;}
    if(!a.in_game()||a.loading_game()||!g.ready()||g.paused||g.menus.context.pause_state||(g.globals.game_flags&0x60))return s;
    const auto seat=a.session.local_player;if(seat>=a.session.player_count)return s;
    auto& player=g.pilot(seat);const auto& p=player.status();if(p.context.game_over)return s;
    s.context=g.dialogue.present()?2:1;s.choice=g.dialogue.choosing();s.ready=p.life.state==0||p.life.state==3;
    s.instance=i32(g.globals.stage+1+a.session.netplay.Generation()*16);
    s.x=p.motion.movement.position.x;s.y=p.motion.movement.position.y;
    s.fast=player.profile(false).normal_speed*player.timing.rate;s.slow=player.profile(true).focus_speed*player.timing.rate;
    s.min_x=p.input.minimum.x;s.min_y=p.input.minimum.y;s.max_x=s.min_x+p.input.extent.x;s.max_y=s.min_y+p.input.extent.y;return s;
#else
    const auto& a=runtime->app;const auto& g=a.game;const auto& p=g.player_state;
    if(a.supervisor.state.active==i32(th08::Scene::Ending)){s.context=2;return s;}
    if(a.in_game()&&(g.globals.game_flags&8)){s.context=3;return s;}
    if(!a.in_game()||a.loading_game()||!g.ready()||g.paused||g.menus.context.pause_state||p.context.game_over||(g.globals.game_flags&0x60))return s;
    s.context=g.dialogue.present()?2:1;s.choice=g.dialogue.choosing();s.ready=p.life.state!=1&&p.life.state!=2;s.instance=g.globals.stage+1;
    s.x=p.motion.movement.position.x;s.y=p.motion.movement.position.y;s.fast=g.shots[0].settings().normal_speed*g.player.timing.rate;s.slow=g.shots[1].settings().focus_speed*g.player.timing.rate;
    s.min_x=p.input.minimum.x;s.min_y=p.input.minimum.y;s.max_x=s.min_x+p.input.extent.x;s.max_y=s.min_y+p.input.extent.y;return s;
#endif
}
touhou::input::TouchState touch_state(){
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    // Physical events may arrive while the world is a historical prefix.
    // Keep accumulating them against the last live context; only the next
    // once-only forward capture is allowed to consume their movement/edges.
    if(runtime&&runtime->app.session.netplay.Correcting())return forward_touch_state;
    forward_touch_state=read_touch_state();
    forward_touch_stage=runtime&&runtime->app.in_game()?runtime->app.game.globals.stage:-1;
    return forward_touch_state;
#else
    return read_touch_state();
#endif
}
int touch_stage(){
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    if(runtime&&runtime->app.session.netplay.Correcting())return forward_touch_stage;
#endif
    return runtime&&runtime->app.in_game()?runtime->app.game.globals.stage:-1;
}
void sync_touch_context(const touhou::input::TouchState& state){const int previous=touch.current_context();if(runtime&&previous!=state.context&&(previous==1||previous==2)&&state.context!=1&&state.context!=2)runtime->motion.touch_cancel(touch_stage());}
// Ownership is acquired on pointer-down and retained through release, even
// when the drag leaves an ImGui window. Other fingers remain game-owned.
eagler::thprac::PracticePointer practice_pointers;
void pointer(int type,int id,float x,float y){
    if(type<0||type>2||!std::isfinite(x)||!std::isfinite(y))return;
    using Route=eagler::thprac::PracticePointer::TouchRoute;
    if(type==0&&practice_pointers.route(1,id,false))ThpracUi::cancel_pointer();
    const auto decision=practice_pointers.route_touch(unsigned(type),id,type==0&&ThpracUi::captures_pointer(x*640.f,y*480.f),type==0&&ThpracUi::passive_pointer(x*640.f,y*480.f),x*640.f,y*480.f);
    if(decision.route==Route::Pending)return;
    if(decision.route==Route::Tap){ThpracUi::mouse(1,decision.x,decision.y);ThpracUi::mouse(2,x*640.f,y*480.f);return;}
    if(decision.route==Route::Ui){ThpracUi::mouse(type==0?1:type==1?0:2,x*640.f,y*480.f);return;}
    const auto state=touch_state();sync_touch_context(state);const auto now=SDL_GetTicks();
    const auto forward=[&](int kind,float nx,float ny){if(runtime&&(state.context==1||state.context==2))runtime->motion.touch_event(touch_stage(),kind,id,nx,ny);touch.pointer(kind,id,nx,ny,now,state,runtime&&runtime->keyboard_state()[16]);};
    if(decision.route==Route::BeginGame)forward(0,decision.x/640.f,decision.y/480.f);
    forward(type,x,y);
}
void cancel_touch(){practice_pointers.reset();ThpracUi::cancel_pointer();if(runtime){runtime->motion.touch_cancel(touch_stage());runtime->motion.target(0,0,0);}touch.cancel_transient();}
bool read_interpolation_ready(){
    if(!runtime||runtime->app.loading_game()||runtime->app.title.modal())return false;
    if(runtime->app.title.active())return true;
    if(!runtime->app.in_game())return false;
    const auto& g=runtime->app.game;
    return g.menus.context.supervisor_state==2&&!g.control.state.load_state&&(g.globals.game_flags&0x60)!=0x20;
}
bool interpolation_ready(){
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    if(runtime&&runtime->app.session.netplay.Correcting())return forward_interpolation_ready;
    return forward_interpolation_ready=read_interpolation_ready();
#else
    return read_interpolation_ready();
#endif
}
void poll(){if(!runtime)return;
#ifdef EAGLER_NATIVE_TOUCH
    desktop::sync_controls(*runtime,touch,cancel_touch);
#endif
    SDL_Event event;while(SDL_PollEvent(&event)){
#ifdef EAGLER_NATIVE_TOUCH
    if(!eagler::input::IsGameWindowEvent(event))continue;
    if((!eagler::touch::CapturesInput()||eagler::input::CancelsPointerInput(event))&&eagler::overlay::HandleRoomChatEvent(event))continue;
    if(eagler::touch::ProcessEvent(event,pointer))continue;
    if(event.type==SDL_EVENT_WINDOW_PIXEL_SIZE_CHANGED)cancel_touch();
#elif defined(EAGLER_WEB_ROOM_HUD) || defined(TH08_NATIVE_ROOM)
    if(eagler::overlay::HandleRoomChatEvent(event))continue;
#endif
#ifndef __EMSCRIPTEN__
    if(event.type==SDL_EVENT_QUIT||event.type==SDL_EVENT_WINDOW_CLOSE_REQUESTED)desktop::request_stop();
    if(event.type==SDL_EVENT_WINDOW_FOCUS_LOST){
        SDL_ResetKeyboard();
        for(auto& key:keyboard_map)key.pressed=false;
    }
#ifdef TH08_NATIVE_ROOM
    if(event.type==SDL_EVENT_KEY_DOWN&&!event.key.repeat&&runtime->app.session.netplay.Spectator()){
        if(event.key.scancode==SDL_SCANCODE_ESCAPE){desktop::request_room_return();continue;}
        if(auto* driver=runtime->network_driver()){
            auto& network=driver->Network();
            const auto& playback=network.StagePlayback();
            const auto run=Netplay::SpectatorStageView::Run(playback);
            if(event.key.scancode==SDL_SCANCODE_SPACE){
                network.SpectatorControl(run.c_str(),playback.Paused()?"play":"pause",0);continue;
            }
            if(event.key.scancode==SDL_SCANCODE_END){network.SpectatorControl(run.c_str(),"live",0);continue;}
            if(event.key.scancode==SDL_SCANCODE_LEFT||event.key.scancode==SDL_SCANCODE_RIGHT){
                const auto position=playback.Position();
                const auto target=event.key.scancode==SDL_SCANCODE_LEFT?
                    position-std::min(position,300u):std::min(playback.Edge(),position+300u);
                network.SpectatorControl(run.c_str(),"seek",target);continue;
            }
        }
    }
#endif
    if(event.type==SDL_EVENT_KEY_DOWN&&!event.key.repeat)
        for(auto& key:keyboard_map)if(key.native==event.key.scancode)key.pressed=true;
#endif
    ThpracUi::process_event(event);
    if(event.type==SDL_EVENT_FINGER_CANCELED)cancel_touch();
    if(event.type==SDL_EVENT_FINGER_DOWN||event.type==SDL_EVENT_FINGER_MOTION||event.type==SDL_EVENT_FINGER_UP)pointer(event.type==SDL_EVENT_FINGER_DOWN?0:event.type==SDL_EVENT_FINGER_MOTION?1:2,int(event.tfinger.fingerID),event.tfinger.x,event.tfinger.y);
    if(event.type==SDL_EVENT_GAMEPAD_ADDED&&!gamepad)gamepad=SDL_OpenGamepad(event.gdevice.which);
    if(event.type==SDL_EVENT_GAMEPAD_REMOVED&&gamepad&&SDL_GetGamepadID(gamepad)==event.gdevice.which){SDL_CloseGamepad(gamepad);gamepad=nullptr;}
    }
    auto* keys=runtime->keyboard_state();std::memset(keys,0,256);
    const bool* physical=th08_browser_keyboard()?nullptr:SDL_GetKeyboardState(nullptr);
    for(auto& key:keyboard_map){
        bool down=key.hosted||(physical&&key.native!=SDL_SCANCODE_UNKNOWN&&physical[key.native]);
#ifndef __EMSCRIPTEN__
#ifdef EAGLER_NATIVE_TOUCH
        down=down||eagler::touch::KeyDown(key.vk);
#endif
        down=down||key.pressed;
        key.pressed=false;
#endif
        if(!down)continue;
        keys[key.vk]=128;
        if(key.vk>=160&&key.vk<=165)keys[16+(key.vk-160)/2]=128;
    }
    const int mappedPad=eagler::input::BrowserGamepadState();eagler::input::ApplyGamepadVirtualKeys(keys,mappedPad);
    if(mappedPad<0&&gamepad&&SDL_GamepadConnected(gamepad)){u8 buttons[128]{};for(size_t i=0;i<sizeof(gamepad_slots)/sizeof(*gamepad_slots);++i)buttons[i]=SDL_GetGamepadButton(gamepad,gamepad_slots[i])?128:0;
        int x=gamepad_axis(SDL_GAMEPAD_AXIS_LEFTX),y=gamepad_axis(SDL_GAMEPAD_AXIS_LEFTY);
        const int dx=int(SDL_GetGamepadButton(gamepad,SDL_GAMEPAD_BUTTON_DPAD_RIGHT))-int(SDL_GetGamepadButton(gamepad,SDL_GAMEPAD_BUTTON_DPAD_LEFT));
        const int dy=int(SDL_GetGamepadButton(gamepad,SDL_GAMEPAD_BUTTON_DPAD_DOWN))-int(SDL_GetGamepadButton(gamepad,SDL_GAMEPAD_BUTTON_DPAD_UP));
        if(dx)x=dx*1000;if(dy)y=dy*1000;runtime->controller_state(x,y,buttons,128,true);
    }else runtime->controller_state(0,0,nullptr,0,false);
    const int keyboardDpad=th08_keyboard_gamepad_dpad();
    if(keyboardDpad&1)keys[38]=128;if(keyboardDpad&2)keys[40]=128;if(keyboardDpad&4)keys[37]=128;if(keyboardDpad&8)keys[39]=128;
#ifdef EAGLER_NATIVE_TOUCH
    desktop::sync_controls(*runtime,touch,cancel_touch);
    if(eagler::touch::CapturesInput()||eagler::overlay::RoomChatCapturesKeyboard()){
        cancel_touch();
        std::memset(keys,0,256);
        runtime->controller_state(0,0,nullptr,0,false);
        runtime->set_device_motion(0,0,0,false,false);
        return;
    }
#endif
    const auto state=touch_state();sync_touch_context(state);
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    const auto& net=runtime->app.session.netplay;
    const bool sample=!net.Configured()||net.Retired()||(net.CanCapture()&&!net.HasCapture(net.NextCaptureFrame()));
    if(net.Playback()&&(keys[27]&128))runtime->exit_replay();
    if(sample){
#endif
    const auto input=touch.sample(state,SDL_GetTicks(),keys[16],keys[37]||keys[38]||keys[39]||keys[40]);for(int i=0;i<256;i++)if(input.keys[i])keys[i]=128;
    runtime->motion.target(input.motion,input.x,input.y);
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    float fresh_x=0,fresh_y=0;bool touch_begin=false;
    if(input.motion&&touch.take_player_delta(state,fresh_x,fresh_y,touch_begin))
        runtime->set_device_touch_delta(input.motion,fresh_x,fresh_y,touch_begin,
            touch.enabled&&(state.context==1||state.context==2),input.keys[88]);
    else runtime->set_device_motion(input.motion,input.motion?input.x-state.x:0,input.motion?input.y-state.y:0,
        touch.enabled&&(state.context==1||state.context==2),input.keys[88]);
    }
#endif
    ThpracUi::update_input(*runtime);
    if(ThpracUi::captures_game_input())for(const int vk:{16,27,37,38,39,40,88,90})keys[vk]=0;
}
int tick(){poll();if(runtime)runtime->app.session.practice.input.gui_tick();return !runtime||!runtime->step(false,frame_begin)?runtime&&(runtime->status(2)||runtime->status(4))?2:1:0;}
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
#ifdef TH_MULTIPLAYER_FIXTURES
u32 audio_service_calls=0;
#endif
bool service_frame_audio(){
#ifdef TH_MULTIPLAYER_FIXTURES
    ++audio_service_calls;
#endif
    return runtime&&runtime->audio_tick(u32(elapsed*1000));
}
#endif
bool frame(double now,void* epoch
#ifndef __EMSCRIPTEN__
           ,desktop::TickTiming* timing=nullptr,touhou::sdl::Renderer* renderer=nullptr
#endif
){if(!running||uintptr_t(epoch)!=loop_epoch)return false;const double delta=last<0?0:std::max(0.,(now-last)/1000.);last=now;frame_begin=monotonic_ms();
    if(suspended||!th08_frame_ready()){sdl_audio_pause(true);reset_cadence();display_cadence.reset();presentation_gate.reset();return true;}sdl_audio_pause(false);int result=0;
#ifdef TH_MULTIPLAYER_FIXTURES
    multiplayer::motion_probe::BeginDisplay();
#endif
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    // Receive and acknowledge input at display cadence even while the logical
    // clock is braking. This only pumps the channel; Step still owns capture,
    // correction and every authoritative update/draw pair.
    {
#ifndef __EMSCRIPTEN__
        const desktop::PhaseTimer phase(timing?&timing->logic:nullptr,renderer?&renderer->present_ns:nullptr);
#endif
        if(runtime&&runtime->app.session.netplay.Configured()&&!runtime->app.session.netplay.ReadOnly()&&
           runtime->app.session.netplay.Mode()==Netplay::AdonisMode::Rollback&&!runtime->pump_network(true))result=2;
    }
#endif
    const bool limit60=th08_limit_presentation_to_60()!=0;
    const double period=ThpracUi::simulation_interval(*runtime);
    bool custom_speed=std::abs(period-1./60.)>1e-12;
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    if(runtime->app.session.netplay.Configured())custom_speed=false;
#endif
    if(period!=practice_period){practice_period=practice_cadence.period=period;reset_cadence();display_cadence.reset();presentation_gate.reset();}
    const bool ready=interpolation_ready()&&!limit60&&!custom_speed,fast=touhou::sdl::PresentationCadence::fast_sample(delta);if(ready)display_cadence.advance(delta);else display_cadence.reset();
    const unsigned practice_ticks=custom_speed?practice_cadence.advance(delta):0;
    const bool tick_due=custom_speed?practice_ticks!=0:cadence.advance(delta)!=0;
    const bool high=display_cadence.high_refresh&&interpolation_ready()&&!custom_speed;bool presented=false;
    bool due=tick_due;unsigned completed=0;bool completed_after_correction=false;
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    // Observer Seek/Live batching belongs to StagePlayback. Buffered observer
    // input never enables the player's network catch-up clock.
    const bool catchup=runtime&&runtime->app.session.netplay.Configured()&&
        !runtime->app.session.netplay.ReadOnly()&&!runtime->app.session.netplay.Retired();
    constexpr double interval=touhou::sdl::FrameCadence::interval;
#if defined(EAGLER_WEB_ROOM_HUD) || defined(TH08_NATIVE_ROOM)
    std::optional<eagler::overlay::MatchStats> stats;
    if(catchup&&runtime->app.in_game()&&runtime->network_driver()){
        const auto& setup=runtime->app.session.netplay.Setup();
        stats=eagler::overlay::MatchStats{runtime->network_driver()->TakeRollbackDepth(),setup.prediction_limit,setup.input_delay,{}};
    }
    eagler::overlay::SetRoomMatchStats(stats);
#endif
    const double network_scale=catchup&&runtime->network_driver()?runtime->network_driver()->Network().IntervalScale():1.;
    const bool live_rollback=catchup&&!runtime->app.session.netplay.ReadOnly()&&
        runtime->app.session.netplay.Mode()==Netplay::AdonisMode::Rollback;
    unsigned network_ticks=0;bool pending_forward=false;
    if(catchup){
        const auto& net=runtime->app.session.netplay;
        if(!network_identity_valid||network_session!=net.Config().sessionId||network_generation!=net.Generation()){
            network_schedule.reset();presentation_gate.reset();network_identity_valid=true;
#ifdef TH_MULTIPLAYER_FIXTURES
            multiplayer::motion_probe::Reset();multiplayer::motion_probe::BeginDisplay();
#endif
            network_session=net.Config().sessionId;network_generation=net.Generation();
        }
        // A blocked rollback tick is already due. Retry it without consuming
        // phase advice or accumulating the wall time spent waiting for input.
        const auto paced_delta=!network_schedule.retry_pending()&&network_schedule.debt_seconds()+1.e-9<interval&&runtime->network_driver()?
            runtime->network_driver()->PacedElapsedSeconds(delta):delta;
        // Integrate only new time at the current speed. Re-scaling existing
        // fractional progress would move interpolation backwards on braking.
        network_ticks=network_schedule.advance(paced_delta/network_scale,live_rollback);
        due=network_ticks!=0;
    }else {network_schedule.reset();network_identity_valid=false;}
    // MIDI service follows wall cadence, never the number of catch-up ticks.
    if(tick_due)elapsed+=interval;
#endif
    while(due&&!result){
#if defined(TH_PRESENTATION_AUDIT)
        const double update_started=monotonic_ms();
#endif
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
        if(catchup&&!Netplay::FrameBudget::CanStartTick(completed,u64(std::max(0.,monotonic_ms()-frame_begin)*1000000.)))break;
        // Recheck the host between logical ticks, including its test input
        // producer. Physical input still belongs to poll/CaptureLocal once.
        if(completed&&!th08_frame_ready())break;
        const auto corrections_before=runtime&&runtime->network_driver()?runtime->network_driver()->Corrections():0;
        {
#ifndef __EMSCRIPTEN__
            const desktop::PhaseTimer phase(timing?&timing->logic:nullptr,renderer?&renderer->present_ns:nullptr);
#endif
            result=tick();
        }
#if defined(TH_PRESENTATION_AUDIT)
        audit_phase(0,update_started);
#endif
        const bool advanced=runtime&&runtime->logical_frame_advanced();
        if(runtime&&runtime->network_driver()&&
           (runtime->app.session.netplay.Correcting()||runtime->network_driver()->Corrections()!=corrections_before)){
            presentation_gate.reset();completed_after_correction=false;
        }
#else
        elapsed+=touhou::sdl::FrameCadence::interval;
        {
#ifndef __EMSCRIPTEN__
            const desktop::PhaseTimer phase(timing?&timing->logic:nullptr,renderer?&renderer->present_ns:nullptr);
#endif
            result=tick();
        }
#if defined(TH_PRESENTATION_AUDIT)
        audit_phase(0,update_started);
#endif
#endif
        if(!result&&runtime
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
           &&advanced
#endif
        ){
            // Preserve TH08's authoritative update+draw tick exactly. At high
            // presentation rates every fixed-tick draw is semantic but hidden;
            // the visible frame below is a second, side-effect-free presentation
            // pass. Live MP catches up authoritative update+draw pairs, then
            // presents once. Ordinary and Replay retain original cadence.
            const bool hidden=high||(custom_speed&&completed+1<practice_ticks)
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
                ||catchup
#endif
                ;if(hidden)sdl_defer(1);
            const bool lightweight=(high||custom_speed)&&hidden&&runtime&&!runtime->visual_capture_pending()
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
                // Exact-input play has no texture history to retain. Reuse
                // the ordinary hidden semantic pass, then draw the display
                // sample once below. Prediction keeps its existing full pass.
                &&(!catchup||runtime->app.session.netplay.Mode()==Netplay::AdonisMode::Delay)
#ifdef TH_MULTIPLAYER_FIXTURES
                &&!fixture_full_hidden_draw
#endif
#endif
                ;
            if(lightweight){runtime->suppress_visual_draw(true);runtime->app.renderer.visual_geometry_suppressed=true;}
#if defined(TH_PRESENTATION_AUDIT)
            const double semantic_started=monotonic_ms();
#endif
            {
#ifndef __EMSCRIPTEN__
                const desktop::PhaseTimer phase(timing?&timing->draw:nullptr,renderer?&renderer->present_ns:nullptr);
#endif
                if(!runtime->app.draw(1.0f,false,false))result=(runtime->status(2)||runtime->status(4))?2:1;
                else if(runtime->status(2)||runtime->status(4))result=2;
            }
#if defined(TH_PRESENTATION_AUDIT)
            audit_phase(1,semantic_started);
#endif
            if(lightweight){runtime->app.renderer.visual_geometry_suppressed=false;runtime->suppress_visual_draw(false);}
            if(hidden)sdl_defer(0);else presented=true;
            if(!result){
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
                {
#ifndef __EMSCRIPTEN__
                    const desktop::PhaseTimer phase(timing?&timing->logic:nullptr,renderer?&renderer->present_ns:nullptr);
#endif
                    if(!runtime->finish_network_frame())result=2;
                }
#endif
                ++frames;
                ++completed;
                completed_after_correction=true;
#ifndef TH_ENABLE_MULTIPLAYER_GAMEPLAY
#if defined(TH_PRESENTATION_AUDIT)
                const double audio_started=monotonic_ms();
#endif
                {
#ifndef __EMSCRIPTEN__
                    const desktop::PhaseTimer phase(timing?&timing->audio:nullptr,renderer?&renderer->present_ns:nullptr);
#endif
                    if(!runtime->audio_tick(u32(elapsed*1000)))result=2;
                }
#if defined(TH_PRESENTATION_AUDIT)
                audit_phase(3,audio_started);
#endif
#endif
            }
        }
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
        if(catchup){
            if(!advanced){
                const bool cpu_yield=runtime&&runtime->network_driver()&&runtime->network_driver()->CallbackYielded();
                if(live_rollback){
                    if(cpu_yield)network_schedule.recovering();
                    else network_schedule.blocked(true);
                    pending_forward=true;
                }
                break;
            }
            network_schedule.complete();
            due=completed<network_ticks;
        }else
#endif
        due=custom_speed&&completed<practice_ticks;
    }
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    // Ordinary forward catch-up retains bounded CPU debt. During correction,
    // one already-due forward tick waits for recovery, just as in TH09. Adding
    // wall-time credit while replaying would cause a fresh prediction burst.
    // Every authoritative tick and retained physical capture remains in order.
    if(catchup&&!pending_forward&&completed<network_ticks)
        network_schedule.defer(network_ticks-completed);
    // The display Pump may have deferred a normal input tail in expectation
    // of capture. No callback (including no-tick and failed callbacks) carries
    // that obligation across an event-loop turn.
    {
#ifndef __EMSCRIPTEN__
        const desktop::PhaseTimer phase(timing?&timing->logic:nullptr,renderer?&renderer->present_ns:nullptr);
#endif
        if(runtime&&!runtime->flush_network_inputs())result=2;
    }
    // Real-time sequencing is independent of admission and correction count.
    // The confirmed command outbox still owns which track/notes are started.
    if(tick_due&&!result){
#ifndef __EMSCRIPTEN__
        const desktop::PhaseTimer phase(timing?&timing->audio:nullptr,renderer?&renderer->present_ns:nullptr);
#endif
        if(!service_frame_audio())result=2;
    }
    const bool correction_pending=runtime&&runtime->app.session.netplay.Correcting();
    bool committed_endpoint=false;
    if(correction_pending)presentation_gate.reset();
    if(catchup&&!result&&!correction_pending){
        // Keep the 8 ms history/new-tick budget, but allow a completed frame
        // a short final presentation pass before falling back to its endpoint.
        // Using the work budget here also snapped the interpolation phase to
        // one, then held that endpoint through subsequent no-tick callbacks.
        // This is a Draw start threshold, not a hard callback duration limit.
        constexpr double presentation_start_budget_ms=10.;
        const bool budget_spent=live_rollback&&monotonic_ms()-frame_begin>=
            presentation_start_budget_ms;
        // Rollback forward ticks already produced complete pixels. When the
        // callback budget is spent, submit that image instead of drawing the
        // same world again. Pure delay's lightweight hidden Draw is excluded.
        if(completed_after_correction&&(!high||budget_spent)){
            presented=sdl_commit()!=0;committed_endpoint=presented;
        }else if((!high||budget_spent)&&runtime&&runtime->network_driver()&&
                 runtime->network_driver()->CorrectedPresentationPending()){
            // Recovery also ends in a full semantic Draw (or a full boundary
            // redraw). A partial correction never reaches this branch.
#ifndef __EMSCRIPTEN__
            const desktop::PhaseTimer phase(timing?&timing->draw:nullptr,renderer?&renderer->present_ns:nullptr);
#endif
            if(!runtime->network_driver()->PresentCorrection())result=2;
            else presented=committed_endpoint=true;
        }
    }
    if(committed_endpoint){
        // This endpoint has actually reached the display. Do not interpolate
        // backwards into the same prev/current pair on the next no-tick rAF.
        // Only a later complete forward tick may prime a new pair.
        presentation_gate.reset();completed_after_correction=false;
    }
#endif
    const bool interpolate=presentation_gate.advance(high,completed_after_correction);
    float presentation_alpha=1.0f;
    if(!result&&runtime&&high
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
       &&!correction_pending&&!committed_endpoint
#endif
    ){
        const bool frozen=runtime->app.in_game()&&(runtime->app.game.paused||runtime->app.game.retrying||runtime->app.game.menus.context.pause_state||runtime->app.game.menus.context.show_retry);
#if defined(TH_PRESENTATION_AUDIT)
        const double presentation_started=monotonic_ms();
#endif
        presentation_alpha=interpolate?eagler::presentation::ExtrapolationWeight(cadence.interpolation_alpha()):1.0f;
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
        if(catchup&&interpolate)presentation_alpha=eagler::presentation::ExtrapolationWeight(network_schedule.presentation_alpha());
#endif
        {
#ifndef __EMSCRIPTEN__
            const desktop::PhaseTimer phase(timing?&timing->draw:nullptr,renderer?&renderer->present_ns:nullptr);
#endif
            presented=runtime->app.draw(presentation_alpha,interpolate,true,!frozen);
        }
#if defined(TH_PRESENTATION_AUDIT)
        audit_phase(2,presentation_started);
#endif
    }
    if(presented&&runtime)runtime->app.statistics.presentation_frame();
#ifdef TH_MULTIPLAYER_FIXTURES
    fixture_cadence[0]=runtime&&runtime->network_driver()?runtime->network_driver()->Network().IntervalScale():1.;
    fixture_cadence[1]=runtime?runtime->app.session.netplay.MissingRemoteInputs():0;
    fixture_cadence[2]=network_schedule.retry_pending();fixture_cadence[3]=network_schedule.debt_seconds();
    fixture_cadence[4]=completed;fixture_cadence[5]=high;fixture_cadence[6]=interpolate;fixture_cadence[7]=presentation_alpha;
#endif
#if defined(TH_PRESENTATION_AUDIT)
    if(runtime){auto& sample=audit_timing[audit_timing_next];sample={};sample.timestamp_ms=now;sample.delta_ms=float(delta*1000.);sample.alpha=presentation_alpha;
        sample.flags=u32(ready)|(u32(fast)<<1)|(u32(high)<<2)|(u32(tick_due)<<3)|(u32(interpolate)<<4)|(u32(presented)<<5);
        if(runtime->app.in_game()){sample.simulation_frame=u32(runtime->app.game.control.state.frames);SceneCamera previous,current;bool rebased=false;if(runtime->app.game.background_script.audit_cameras(previous,current,rebased)){sample.flags|=1u<<6;if(rebased)sample.flags|=1u<<7;camera_values(sample.camera,previous);camera_values(sample.camera+13,current);}}
        audit_timing_next=(audit_timing_next+1)%audit_timing_capacity;audit_timing_count=std::min(audit_timing_count+1,audit_timing_capacity);
    }
#endif
    {
#ifndef __EMSCRIPTEN__
        const desktop::PhaseTimer phase(timing?&timing->audio:nullptr,renderer?&renderer->present_ns:nullptr);
#endif
        sdl_audio_pump();
    }
    th08_frame_finished(result,monotonic_ms()-frame_begin);return running;
}
}
u32 sdl_game_time(){return u32(elapsed*1000);}
#ifndef __EMSCRIPTEN__
namespace desktop {
namespace {TickTiming tick_timing;}
TickTiming last_tick_timing(){return tick_timing;}
}
#endif
extern "C" {
#ifdef __EMSCRIPTEN__
#define EX(name) EAGLER_WASM_EXPORT(name)
#else
#define EX(name)
#endif
void sdl_keys_clear();
#ifdef TH_MULTIPLAYER_FIXTURES
EX("mp_fixture_full_hidden_draw") void mp_fixture_full_hidden_draw(u32 enabled){fixture_full_hidden_draw=enabled!=0;}
EX("mp_fixture_motion_sample") const double* mp_fixture_motion_sample(){return multiplayer::motion_probe::Data();}
EX("mp_fixture_cadence_sample") const double* mp_fixture_cadence_sample(){return fixture_cadence;}
EX("mp_fixture_pacing") const double* mp_fixture_pacing(){
    static double out[3]{};out[0]=1;out[1]=0;out[2]=network_schedule.debt_seconds();
    if(runtime&&runtime->network_driver()){
        const auto& network=runtime->network_driver()->Network();
        out[0]=network.IntervalScale();out[1]=network.Channel().FrameLead();
    }
    return out;
}
#endif
EX("sdl_game_open") BrowserRuntime* sdl_game_open(u32 milliseconds){if(runtime)return nullptr;sdl_keys_clear();prepared=frames=warm_mask=0;elapsed=double(milliseconds)/1000.;reset_cadence();display_cadence.reset();presentation_gate.reset();last=-1;touch.begin_session();
#if defined(TH_PRESENTATION_AUDIT)
    audit_timing_next=audit_timing_count=0;std::fill(std::begin(audit_phase_profile),std::end(audit_phase_profile),0.0);
#endif
    runtime=std::make_unique<BrowserRuntime>();if(!sdl_attach(runtime.get())||!sdl_load_assets(*runtime)){runtime.reset();sdl_detach();return nullptr;}
    SDL_InitSubSystem(SDL_INIT_GAMEPAD);for(auto& k:keyboard_map)k.native=SDL_GetScancodeFromName(k.sdl);int count=0;auto* ids=SDL_GetGamepads(&count);if(count)gamepad=SDL_OpenGamepad(ids[0]);SDL_free(ids);return runtime.get();}
EX("sdl_prepare_total") u32 sdl_prepare_total(){return runtime?runtime->resources().size()+runtime->native_font_steps()+warmCount:0;}
EX("sdl_prepare_loading") bool sdl_prepare_loading(){return runtime&&runtime->prepare_loading();}
EX("sdl_draw_loading") bool sdl_draw_loading(u32 advance){return runtime&&runtime->draw_loading(advance!=0);}
EX("sdl_prepare_next") i32 sdl_prepare_next(){if(!runtime)return -1;if(prepared>=sdl_prepare_total())return 0;const auto assets=runtime->resources().size();
    bool ok=true;const auto fonts=runtime->native_font_steps();
    if(prepared<assets)ok=sdl_prepare_asset(*runtime,prepared);
    else if(prepared<assets+fonts)ok=runtime->native_font_step(prepared-assets);
    else {const auto& bytes=runtime->file(warmAnimations[prepared-assets-fonts]);
        // Optional bounded cache: exhaustion must never prevent launching.
        if(!bytes.empty()&&runtime->app.library.preload(bytes.data(),bytes.size()))warm_mask|=1u<<(prepared-assets-fonts);}
    ++prepared;return ok?i32(prepared):-1;}
EX("sdl_warm_assets") u32 sdl_warm_assets(){return warm_mask;}
#ifdef EAGLER_NATIVE_TOUCH
void set_touch_volume(int music,int effects,bool committed){
    if(runtime)desktop::apply_volume(*runtime,music,effects,committed);
}
#endif
EX("sdl_game_initialize") bool sdl_game_initialize(){if(!runtime||prepared!=sdl_prepare_total()||!runtime->initialize()||!ThpracUi::initialize())return false;sdl_validate_capture();return true;}
EX("sdl_room_preview") bool sdl_room_preview(){
    if(!runtime||runtime->app.session.multiplayer_session.configured||runtime->app.in_game())return false;
    runtime->room_preview=true;return true;
}
EX("sdl_room_preview_ready") bool sdl_room_preview_ready(){
    return runtime&&runtime->room_preview&&runtime->app.title.ready_for_session();
}
EX("sdl_room_return") bool sdl_room_return(){
    if(!runtime)return false;sdl_keys_clear();runtime->return_to_room();return true;
}
EX("sdl_loop_start") void sdl_loop_start(){if(running||!runtime)return;running=true;last=-1;reset_cadence();display_cadence.reset();presentation_gate.reset();++loop_epoch;
#ifdef __EMSCRIPTEN__
    emscripten_request_animation_frame_loop(frame,reinterpret_cast<void*>(uintptr_t(loop_epoch)));
#endif
}
#ifndef __EMSCRIPTEN__
bool sdl_desktop_frame(bool profile){
    auto* renderer=profile?touhou::sdl::current():nullptr;
    const desktop::PresentationMeasurement measurement(desktop::tick_timing,
        renderer?&renderer->measure_present:nullptr,renderer?&renderer->present_ns:nullptr);
    const auto presents=renderer?renderer->stats.presentations:0;
    const auto ticks=frames;
    const bool active=frame(monotonic_ms(),reinterpret_cast<void*>(uintptr_t(loop_epoch)),
        profile?&desktop::tick_timing:nullptr,renderer);
    desktop::tick_timing.submitted=ticks!=frames||(renderer&&presents!=renderer->stats.presentations);
    return active;
}
#endif
EX("sdl_loop_stop") void sdl_loop_stop(){running=false;++loop_epoch;sdl_audio_pause(true);}
EX("sdl_loop_pause") void sdl_loop_pause(u32 pause){suspended=pause!=0;last=-1;reset_cadence();display_cadence.reset();presentation_gate.reset();sdl_audio_pause(suspended);}
EX("sdl_loop_time") double sdl_loop_time(){return elapsed;}
#if defined(TH_PRESENTATION_AUDIT)
// Diagnostic freeze is NOT the in-game pause. It retains the last endpoint pair
// and never polls input, advances clocks, executes ANM/ECL, or pumps audio.
EX("audit_draw") i32 audit_draw(float alpha,u32 world){
    if(running||!runtime||!std::isfinite(alpha)||alpha<0||alpha>2)return -1;
    if(runtime->app.title.modal())return -2; // No Draw occurs: do not reuse stale captures.
    return runtime->app.draw(alpha,true,true,world!=0)?0:1;
}
EX("audit_gate") u32 audit_gate(){return interpolation_ready()?1:0;}
EX("audit_world_frozen") u32 audit_world_frozen(){return runtime&&runtime->app.in_game()&&(runtime->app.game.paused||runtime->app.game.retrying||runtime->app.game.menus.context.pause_state||runtime->app.game.menus.context.show_retry);}
EX("audit_scene") const i32* audit_scene(){
    static i32 out[16]{};std::fill(out,out+16,0);if(!runtime)return out;const auto& a=runtime->app;const auto& g=a.game;
    out[0]=a.supervisor.state.active;out[1]=g.globals.stage;out[2]=g.globals.difficulty;out[3]=g.globals.shot;
    out[4]=g.playback.stream.frame;out[5]=g.enemies.state.frames;out[6]=g.control.state.frames;
    out[7]=g.globals.spell_flags;out[8]=g.globals.spell_number;out[9]=g.globals.current_spell;
    out[10]=a.session.numbers.score;out[11]=g.control.state.load_state;out[12]=g.globals.game_flags;
    out[13]=g.paused;out[14]=g.retrying;out[15]=g.globals.stage_completion;return out;
}
EX("audit_spell_name") const char* audit_spell_name(){return runtime?runtime->app.game.globals.spell_name:"";}
EX("audit_effect_sample") const float* audit_effect_sample(uintptr_t object){return runtime?runtime->app.game.effect_system.audit_presentation_sample(object):nullptr;}
EX("audit_ascii_sample") const float* audit_ascii_sample(uintptr_t object){return runtime?runtime->app.ascii.audit_presentation_sample(object):nullptr;}
EX("audit_player_bomb_sample") const float* audit_player_bomb_sample(uintptr_t object,u32 part){return runtime?runtime->app.game.player.audit_bomb_presentation(object,part):nullptr;}
EX("audit_enemy_sample") const float* audit_enemy_sample(uintptr_t object,u32 part){return runtime?runtime->app.game.enemies.audit_presentation_sample(object,part):nullptr;}
EX("audit_calculation_epoch") u32 audit_calculation_epoch(){return u32(th08::presentation::calculation_epoch);}
EX("audit_timing_records") const AuditTimingSample* audit_timing_records(){return audit_timing;}
EX("audit_timing_capacity") u32 audit_timing_capacity_value(){return audit_timing_capacity;}
EX("audit_timing_count") u32 audit_timing_count_value(){return audit_timing_count;}
EX("audit_timing_next") u32 audit_timing_next_value(){return audit_timing_next;}
EX("audit_timing_stride") u32 audit_timing_stride(){return sizeof(AuditTimingSample);}
EX("audit_phase_profile") const double* audit_phase_profile_value(){return audit_phase_profile;}
// Selected authoritative-state fingerprints, independent of render captures.
// They deliberately omit renderer caches/pointers/padding and wall-clock data.
// This is a named evidence set, not a claim to serialize the entire game.
EX("audit_state") const u32* audit_state(){
    static u32 out[9];std::fill(out,out+9,2166136261u);if(!runtime)return out;auto& a=runtime->app;auto& g=a.game;
    const auto add=[](u32& h,const auto& value){const auto* p=reinterpret_cast<const u8*>(&value);for(size_t i=0;i<sizeof(value);++i){h^=p[i];h*=16777619u;}};
    const auto vm=[&](u32& h,const AnmVm& v){add(h,v.pos);add(h,v.pos2);add(h,v.scale);add(h,v.rotation);add(h,v.color1.d3dColor);add(h,v.color2.d3dColor);add(h,v.uvScrollPos);add(h,v.scriptIndex);add(h,v.activeSpriteIndex);add(h,v.currentTimeInScript.current);};
    add(out[0],a.session.random.seed);add(out[0],a.session.random.calls);add(out[0],a.session.numbers);
    add(out[1],g.player_state.motion.movement.position);add(out[1],g.player_state.life.state);add(out[1],g.player_state.input.buttons);
    for(const auto& b:g.projectile_pool.bullets){add(out[2],b.state);if(b.state){add(out[2],b.position);add(out[2],b.angle);add(out[2],b.active_time.current);}}
    for(const auto& l:g.projectile_pool.lasers){add(out[3],l.in_use);if(l.in_use){add(out[3],l.position);add(out[3],l.angle);add(out[3],l.start_offset);add(out[3],l.end_offset);add(out[3],l.timer.current);}}
    for(const auto* first:g.enemies.state.layers){u32 n=0;for(auto* e=first;e&&++n<=480;e=e->next_in_layer){add(out[4],e->resolved_position);add(out[4],e->direction);add(out[4],e->lifetime.current);add(out[4],e->main_context.subroutine);}}
    for(const auto& e:g.effect_pool.objects){add(out[5],e.active);if(e.active){add(out[5],e.position);add(out[5],e.center);add(out[5],e.radius);add(out[5],e.angle);add(out[5],e.age.current);}}
    for(i32 i=0;i<a.title.menus.state.vmCount;++i)vm(out[6],a.title.menus.state.vms[i]);
    add(out[7],a.supervisor.state.active);add(out[7],a.supervisor.state.target);add(out[7],g.control.state.frames);add(out[7],g.globals.game_flags);add(out[7],g.globals.stage);
    add(out[8],g.background.camera.position);add(out[8],g.background.camera.target_offset);add(out[8],g.background.camera.eye_offset);
    return out;
}
#endif
EX("sdl_loop_tick") i32 sdl_loop_tick(BrowserRuntime* r,double seconds,u32 profile){
    if(running||r!=runtime.get())return -1;
#ifndef __EMSCRIPTEN__
    auto* renderer=profile?touhou::sdl::current():nullptr;
    const desktop::PresentationMeasurement measurement(desktop::tick_timing,
        renderer?&renderer->measure_present:nullptr,renderer?&renderer->present_ns:nullptr);
#else
    (void)profile;
#endif
    elapsed+=seconds;int result;
    {
#ifndef __EMSCRIPTEN__
        const desktop::PhaseTimer phase(profile?&desktop::tick_timing.logic:nullptr,renderer?&renderer->present_ns:nullptr);
#endif
        result=tick();
    }
    if(result||!runtime)return result;
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    if(!runtime->logical_frame_advanced()){
#ifndef __EMSCRIPTEN__
        const desktop::PhaseTimer phase(profile?&desktop::tick_timing.audio:nullptr,renderer?&renderer->present_ns:nullptr);
#endif
        return service_frame_audio()?0:2;
    }
#endif
    {
#ifndef __EMSCRIPTEN__
        const desktop::PhaseTimer phase(profile?&desktop::tick_timing.draw:nullptr,renderer?&renderer->present_ns:nullptr);
#endif
        if(!runtime->app.draw(1.0f,false,false))return (runtime->status(2)||runtime->status(4))?2:1;
        if(runtime->status(2)||runtime->status(4))return 2;
    }
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    {
#ifndef __EMSCRIPTEN__
        const desktop::PhaseTimer phase(profile?&desktop::tick_timing.logic:nullptr,renderer?&renderer->present_ns:nullptr);
#endif
        if(!runtime->finish_network_frame())return 2;
    }
#endif
    ++frames;
    {
#ifndef __EMSCRIPTEN__
        const desktop::PhaseTimer phase(profile?&desktop::tick_timing.audio:nullptr,renderer?&renderer->present_ns:nullptr);
#endif
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
        return service_frame_audio()?0:2;
#else
        return runtime->audio_tick(u32(elapsed*1000))?0:2;
#endif
    }
}
#ifdef TH_MULTIPLAYER_FIXTURES
EX("mp_fixture_audio_service_calls") u32 mp_fixture_audio_service_calls(){return audio_service_calls;}
#endif
EX("sdl_game_close") void sdl_game_close(){sdl_loop_stop();sdl_keys_clear();touch.reset();
#ifdef EAGLER_NATIVE_TOUCH
    eagler::touch::Shutdown();
#endif
    ThpracUi::shutdown();runtime.reset();if(gamepad)SDL_CloseGamepad(gamepad);gamepad=nullptr;sdl_audio_shutdown();sdl_fonts_shutdown();sdl_detach();}
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
EX("multiplayer_replay_reopen") BrowserRuntime* multiplayer_replay_reopen(u32 milliseconds){
    if(!runtime||!runtime->ReplayViewer())return nullptr;
    sdl_loop_stop();sdl_keys_clear();touch.reset();ThpracUi::shutdown();runtime.reset();
    sdl_audio_shutdown();sdl_fonts_shutdown();
    prepared=frames=warm_mask=0;elapsed=double(milliseconds)/1000.;
    cadence.reset();display_cadence.reset();presentation_gate.reset();last=-1;touch.begin_session();
    for(auto& key:keyboard_map)key.hosted=false;
    runtime=std::make_unique<BrowserRuntime>();
    if(!sdl_rebind(runtime.get())||!sdl_load_assets(*runtime)){runtime.reset();return nullptr;}
    return runtime.get();
}
#endif
EX("sdl_key") void sdl_key(const char* code,u32 down){for(auto& key:keyboard_map)if(!std::strcmp(key.code,code)){key.hosted=down!=0;break;}}
EX("sdl_keys_clear") void sdl_keys_clear(){th08_reset_browser_keyboard();SDL_ResetKeyboard();for(auto& key:keyboard_map)key.hosted=false;if(runtime){std::memset(runtime->keyboard_state(),0,256);runtime->app.session.practice.input.reset();}cancel_touch();touch.reset();}
EX("sdl_touch") void sdl_touch(u32 type,i32 id,float x,float y){
#ifdef EAGLER_WEB_ROOM_HUD
    if(eagler::overlay::HandleBrowserRoomTouch(type,id,x,y))return;
#endif
    pointer(type,id,x,y);
}
EX("sdl_touch_cancel") void sdl_touch_cancel(){
#ifdef EAGLER_WEB_ROOM_HUD
    eagler::overlay::CancelBrowserRoomTouch();
#endif
    cancel_touch();
}
EX("sdl_thprac_mouse") void sdl_thprac_mouse(u32 type,float x,float y){ThpracUi::mouse(type,x,y);}
EX("sdl_touch_options") void sdl_touch_options(u32 on,u32 free,float speed){touch.enabled=on;touch.unlimited=free;touch.sensitivity=std::clamp(speed,1.f,3.f);if(!on)sdl_touch_cancel();}
EX("sdl_touch_gestures") void sdl_touch_gestures(u32 two,u32 taps){touch.two_finger=two;touch.double_tap=taps;}
EX("sdl_touch_mode") void sdl_touch_mode(u32 mode){if(touch.set_mode(static_cast<int>(mode))&&runtime)runtime->motion.target(0,0,0);}
EX("sdl_touch_controls") void sdl_touch_controls(u32 fire,u32 focus,u32 bomb,u32 escape,float x,float y){touch.controls(fire,focus,bomb,escape,x,y);}
EX("sdl_touch_display") void sdl_touch_display(u32 hitbox){if(runtime)runtime->app.game.always_hitbox=hitbox!=0;}
EX("sdl_game_status") const i32* sdl_game_status(){static i32 out[10]{};if(runtime){out[0]=runtime->status(0);out[1]=runtime->status(3);out[2]=runtime->status(2)||runtime->status(4);out[3]=number(runtime->app.session.numbers.lives).truncate_int();out[4]=runtime->app.session.numbers.power;out[5]=touch.current_context();out[6]=touch.active();out[7]=touch.fire;out[8]=touch.focus;out[9]=frames;}return out;}
}
}
#endif

#ifdef __EMSCRIPTEN__
#include "LocalReplay.inc"
#endif
