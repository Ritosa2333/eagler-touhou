// Shared SDL3 application lifecycle. Platform code supplies files and inputs;
// Game owns menus, stages, playback and rendering on desktop and Web alike.
#include "Game.hpp"
#include "DesktopReplay.hpp"
#include "FrameClock.hpp"
#include "RuntimeOptions.hpp"
#include <SDL3/SDL.h>
#include <eagler/presentation/SdlWindowSwap.hpp>
#ifndef __EMSCRIPTEN__
#include <eagler/input/BrowserGamepad.hpp>
#include <eagler/input/LauncherGamepad.hpp>
#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/input/SdlWindowInput.hpp>
#ifdef SDL_PLATFORM_LINUX
#include <eagler/presentation/SdlFullscreen.hpp>
#endif
#ifndef TH12_MULTIPLAYER
#include <eagler/presentation/LauncherPresentation.hpp>
#endif
#include <eagler/presentation/SdlPresentationPacer.hpp>
#include <optional>
#include <eagler/presentation/SdlSwapInterval.hpp>
#endif
#include <array>
#include <cstdio>
#include <string_view>
#include <cmath>
#include <cstdint>
#include <memory>
#include <vector>
#ifdef EAGLER_NATIVE_TOUCH
#ifdef __ANDROID__
#include "TouchHost.hpp"
#include <eagler/presentation/AndroidDisplayTiming.hpp>
#endif
#include <eagler/input/NativeTouch.hpp>
#include <eagler/audio/LauncherVolume.hpp>
#include <eagler/input/TouchController.hpp>
#include <atomic>
#endif
#ifdef TH12_MULTIPLAYER
#include "multiplayer/Session.hpp"
#endif
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif

namespace th12host {
namespace {
#ifdef __EMSCRIPTEN__
constexpr int WebCanvasWidth=640,WebCanvasHeight=480;
#endif
u32 input_bit(int key){
    switch(key){case 90:return InShot;case 88:return InBomb;case 16:return InFocus;case 17:return InSkip;
    case 37:return InLeft;case 38:return InUp;case 39:return InRight;case 40:return InDown;
    case 27:return InPause;case 13:return InEnter;case 82:return InRetry;case 81:return InQuit;default:return 0;}
}
int virtual_key(SDL_Keycode key){
    if(key>=SDLK_A&&key<=SDLK_Z)return int(key-SDLK_A)+'A';
    if(key>=SDLK_0&&key<=SDLK_9)return int(key-SDLK_0)+'0';
    if(key>=SDLK_KP_1&&key<=SDLK_KP_9)return int(key-SDLK_KP_1)+97;
    if(key>=SDLK_F1&&key<=SDLK_F12)return int(key-SDLK_F1)+112;
    switch(key){case SDLK_LEFT:return 37;case SDLK_UP:return 38;case SDLK_RIGHT:return 39;case SDLK_DOWN:return 40;
    case SDLK_KP_0:return 96;case SDLK_KP_ENTER:case SDLK_RETURN:return 13;case SDLK_ESCAPE:return 27;case SDLK_TAB:return 9;case SDLK_BACKSPACE:return 8;
    case SDLK_SPACE:return 32;case SDLK_DELETE:return 46;case SDLK_INSERT:return 45;
    case SDLK_HOME:return 36;case SDLK_END:return 35;case SDLK_PAGEUP:return 33;case SDLK_PAGEDOWN:return 34;
    case SDLK_MINUS:return 189;case SDLK_PERIOD:return 190;case SDLK_KP_MINUS:return 109;case SDLK_KP_PERIOD:return 110;
    case SDLK_LALT:case SDLK_RALT:return 18;case SDLK_LSHIFT:case SDLK_RSHIFT:return 16;case SDLK_LCTRL:case SDLK_RCTRL:return 17;default:return 0;}
}
struct Application {
    SDL_Window* window=nullptr;SDL_GLContext context=nullptr;
    std::unique_ptr<Game> game;std::vector<SDL_Gamepad*> pads;FrameClock clock;
    u32 virtual_held=0,controls=0,pulses=0;int motion=0,x=0,y=0;
    bool focused=true,stop=false;
#if defined(SDL_PLATFORM_LINUX) && !defined(__EMSCRIPTEN__)
    eagler::presentation::SdlFullscreen fullscreen;
#endif
#if defined(__ANDROID__) && !defined(TH12_MULTIPLAYER)
    eagler::presentation::AndroidFrameTiming timing;
    std::optional<eagler::presentation::SdlPresentationPacer> pacer;
#endif
#ifdef EAGLER_NATIVE_TOUCH
#ifdef __ANDROID__
    eagler::presentation::AndroidDisplayTiming display_timing;
#endif
    touhou::input::TouchController touch;
    std::atomic<bool> background{false},transition{false},graphics_reset{false};
    touhou::input::TouchState touch_state(){
        const auto* state=game->host_state_values();
        const std::string_view kind=reinterpret_cast<const char*>(uintptr_t(state[HostKind]));
        return {kind=="game"?1:kind=="dialogue"?2:kind=="replay"?3:0,
            int(state[HostInstance]),state[HostReady]!=0,false,
            float(state[HostX]/128),float(state[HostY]/128),float(state[HostFast]),float(state[HostSlow]),
            -184,32,184,432};
    }
    void native_controls(){
        const auto native=eagler::touch::Sample();
        touch.set_mode(native.mode);touch.enabled=native.enabled;touch.unlimited=native.mode==1;
        touch.sensitivity=native.sensitivity;touch.two_finger=native.twoFinger;touch.double_tap=native.doubleTap;
        touch.controls(native.fire,native.focus,native.bomb,native.escape,native.joystickX,native.joystickY);
    }
#endif
#if !defined(__EMSCRIPTEN__) && !defined(TH12_MULTIPLAYER)
    DesktopReplay replay;
    std::optional<eagler::presentation::LauncherPresentation> launch;
#endif
    ~Application(){
#ifdef EAGLER_NATIVE_TOUCH
#ifdef __ANDROID__
        display_timing.SetEnabled(false);
#endif
        eagler::touch::Shutdown();
#endif
#ifndef __EMSCRIPTEN__
        eagler::input::CloseGamepads();
#endif
        game.reset();for(auto* pad:pads)SDL_CloseGamepad(pad);
        if(context)SDL_GL_DestroyContext(context);if(window)SDL_DestroyWindow(window);SDL_Quit();
    }
    void add(SDL_JoystickID id){
#ifndef __EMSCRIPTEN__
        if(eagler::input::ClaimGamepad(id))return;
#endif
        for(auto* pad:pads)if(SDL_GetGamepadID(pad)==id)return;
        if(SDL_IsGamepad(id))if(auto* pad=SDL_OpenGamepad(id))pads.push_back(pad);
    }
    void remove(SDL_JoystickID id){for(auto it=pads.begin();it!=pads.end();){if(SDL_GetGamepadID(*it)==id){SDL_CloseGamepad(*it);it=pads.erase(it);}else ++it;}}
    PadSample sample([[maybe_unused]] bool advance){
        PadSample out;if(!focused)return out;
        auto& held=out.keyboard;held=virtual_held|controls;out.pressed=pulses;pulses=0;
#ifndef __EMSCRIPTEN__
        const bool* k=eagler::input::Keyboard().Sample(SDL_GetKeyboardState(nullptr),!advance);
        if(k[SDL_SCANCODE_LEFT])held|=InLeft;if(k[SDL_SCANCODE_RIGHT])held|=InRight;
        if(k[SDL_SCANCODE_UP])held|=InUp;if(k[SDL_SCANCODE_DOWN])held|=InDown;
        if(k[SDL_SCANCODE_Z])held|=InShot;if(k[SDL_SCANCODE_X])held|=InBomb;
        if(k[SDL_SCANCODE_LSHIFT]||k[SDL_SCANCODE_RSHIFT])held|=InFocus;
        if(k[SDL_SCANCODE_LCTRL]||k[SDL_SCANCODE_RCTRL])held|=InSkip;
        if(k[SDL_SCANCODE_ESCAPE])held|=InPause;if(k[SDL_SCANCODE_R])held|=InRetry;if(k[SDL_SCANCODE_Q])held|=InQuit;
        if(k[SDL_SCANCODE_RETURN]&&!k[SDL_SCANCODE_LALT]&&!k[SDL_SCANCODE_RALT])held|=InEnter;
        const int mapped=eagler::input::GameplayPad(-1);
        if(mapped>0){
            bool keys[256]{};
            eagler::input::ApplyGamepadVirtualKeys(keys,mapped);
            for(int key=0;key<256;++key)if(keys[key])held|=input_bit(key);
        }
        for(auto* pad:pads)if(SDL_GamepadConnected(pad)){
            const float px=SDL_GetGamepadAxis(pad,SDL_GAMEPAD_AXIS_LEFTX)/32768.f,py=SDL_GetGamepadAxis(pad,SDL_GAMEPAD_AXIS_LEFTY)/32768.f;
            // Original square deadzone: each axis must exceed half its range.
            if(px<-.5f||SDL_GetGamepadButton(pad,SDL_GAMEPAD_BUTTON_DPAD_LEFT))out.directions|=InLeft;
            if(px>.5f||SDL_GetGamepadButton(pad,SDL_GAMEPAD_BUTTON_DPAD_RIGHT))out.directions|=InRight;
            if(py<-.5f||SDL_GetGamepadButton(pad,SDL_GAMEPAD_BUTTON_DPAD_UP))out.directions|=InUp;
            if(py>.5f||SDL_GetGamepadButton(pad,SDL_GAMEPAD_BUTTON_DPAD_DOWN))out.directions|=InDown;
            const SDL_GamepadButton map[]{SDL_GAMEPAD_BUTTON_SOUTH,SDL_GAMEPAD_BUTTON_EAST,SDL_GAMEPAD_BUTTON_LEFT_SHOULDER,
                SDL_GAMEPAD_BUTTON_RIGHT_SHOULDER,SDL_GAMEPAD_BUTTON_START,SDL_GAMEPAD_BUTTON_WEST,SDL_GAMEPAD_BUTTON_NORTH};
            for(unsigned b=0;b<7;++b)if(SDL_GetGamepadButton(pad,map[b]))out.buttons|=1u<<b;
            if(SDL_GetGamepadAxis(pad,SDL_GAMEPAD_AXIS_LEFT_TRIGGER)>9830)out.buttons|=1u<<2;
            if(SDL_GetGamepadAxis(pad,SDL_GAMEPAD_AXIS_RIGHT_TRIGGER)>9830)out.buttons|=1u<<3;
        }
#endif
#ifdef EAGLER_NATIVE_TOUCH
        if(advance){
            native_controls();
            const auto state=touch_state();
            const auto input=touch.sample(state,SDL_GetTicks(),bool(held&InFocus),bool(held&(InLeft|InRight|InUp|InDown)));
            for(int code=0;code<256;++code)if(input.keys[code])held|=input_bit(code);
            if(eagler::touch::KeyDown('R'))held|=InRetry;
            motion=input.motion;x=int(std::lround(input.x*128));y=int(std::lround(input.y*128));
        }
        if(eagler::touch::CapturesInput()){motion=0;return {};}
#endif
        return out;
    }
    void pointer(int type,int id,float px,float py){
        int w=640,h=480;SDL_GetWindowSize(window,&w,&h);const float scale=std::min(w/640.f,h/480.f);
        if(scale>0)game->practice_pointer(type,id,(px-(w-640*scale)/2)/scale,(py-(h-480*scale)/2)/scale);
    }
};
Application* active=nullptr;
#ifdef EAGLER_NATIVE_TOUCH
void set_touch_volume(int music,int effects,bool committed){
    if(active&&active->game)active->game->set_native_volume(music,effects,committed);
}
void touch_pointer(int type,int id,float x,float y){
    auto& app=*active;app.native_controls();
    if(app.game->practice_pointer(type,id,x*640,y*480,false))return;
    app.touch.pointer(type,id,x,y,SDL_GetTicks(),app.touch_state(),false);
}
#endif
std::string failure_reason;
const char* stop_source="initialization";
SDL_AppResult failure(const std::string& why){
    failure_reason=why;stop_source="native-failure";
    host::log("%s",why.c_str());
#ifdef __EMSCRIPTEN__
    EM_ASM({Module.th12Error?.(UTF8ToString($0));},why.c_str());
#else
#if !defined(__EMSCRIPTEN__) && !defined(TH12_MULTIPLAYER)
    if(!active||!active->replay.enabled())
#endif
    SDL_ShowSimpleMessageBox(SDL_MESSAGEBOX_ERROR,"Touhou 12",why.c_str(),active?active->window:nullptr);
#endif
    return SDL_APP_FAILURE;
}
}
}
using namespace th12host;

extern "C" SDL_AppResult SDL_AppInit(void** state,int argc,char** argv){
    failure_reason.clear();stop_source="initialization";
    auto app=std::make_unique<Application>();active=app.get();*state=app.release();
#ifdef __EMSCRIPTEN__
    SDL_SetHint(SDL_HINT_EMSCRIPTEN_CANVAS_SELECTOR,"#screen");
#endif
    bool unsynchronized=false;
#ifdef EAGLER_NATIVE_TOUCH
    const char* touch_config=nullptr;
#endif
    for(int i=1;i<argc;++i){const std::string_view arg=argv[i];
        if(arg=="--help"){
            std::puts("th12 [--data-dir DIRECTORY] [--music-dir DIRECTORY] [--save-dir DIRECTORY] [--archive FILE] [--language-pack DIRECTORY] [--no-vsync] [--replay FILE [--stage N] [--uncapped] [--frame-times FILE]]"
#ifdef EAGLER_NATIVE_TOUCH
                " [--touch-config FILE]"
#endif
#ifdef TH12_NATIVE_ROOM
                " [--room FILE]"
#endif
            );return SDL_APP_SUCCESS;
        }
        if(arg=="--no-vsync"||arg=="--uncapped")unsynchronized=true;
#ifdef EAGLER_NATIVE_TOUCH
        if(arg=="--touch-config"&&i+1<argc)touch_config=argv[++i];
#endif
#if defined(__ANDROID__) && !defined(TH12_MULTIPLAYER)
        if(arg=="--adaptive-pacing")active->timing.adaptive=true;
#endif
        if(arg=="--high-refresh")runtime_options.limit_presentation=false;
        if(arg=="--render-scale"&&i+1<argc){
            const std::string_view scale=argv[++i];
            if(scale!="1"&&scale!="2")return failure("Render scale must be 1 or 2");
            runtime_options.render_scale=scale=="2"?2:1;
        }
        if(arg=="--always-hitbox")runtime_options.always_hitbox=true;
        if(arg=="--no-thprac")runtime_options.thprac=false;
        if(arg=="--no-music")runtime_options.music=false;
        if(arg=="--full-music")runtime_options.full_music=true;
        if(arg=="--thprac-locale"&&i+1<argc){
            const std::string_view locale=argv[++i];
            runtime_options.language=locale=="ja"?2:locale=="en"?1:0;
        }
    }
    if(!SDL_Init(SDL_INIT_VIDEO|SDL_INIT_EVENTS|SDL_INIT_GAMEPAD)){
        std::fprintf(stderr,"SDL_Init: %s\n",SDL_GetError());
        return SDL_APP_FAILURE;
    }
    host::locate_data(argc,argv);
    host::log("TH12 SDL3: data %s; saves %s",host::paths().data.c_str(),host::paths().save.c_str());
#if !defined(__EMSCRIPTEN__) && !defined(TH12_MULTIPLAYER)
    std::string replay_error;
    if(!active->replay.configure(argc,argv,replay_error))return failure(replay_error);
    if(!active->replay.enabled()&&!active->launch.emplace().Ok())return failure("Launcher open receipt failed");
#endif
    for(int backend=0;backend<2&&!active->context;++backend){
#ifdef __EMSCRIPTEN__
        if(backend)break;
#endif
        SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK,backend?SDL_GL_CONTEXT_PROFILE_CORE:SDL_GL_CONTEXT_PROFILE_ES);
#ifdef __APPLE__
        SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION,backend?4:3);SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION,backend?1:0);
#else
        SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION,3);SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION,backend?3:0);
#endif
        SDL_GL_SetAttribute(SDL_GL_DOUBLEBUFFER,1);
#ifdef __EMSCRIPTEN__
        // The page scales the canvas. Keep the WebGL backbuffer at the
        // game's render size instead of blitting into a larger HiDPI buffer.
        active->window=SDL_CreateWindow("Touhou 12 - Undefined Fantastic Object",WebCanvasWidth,WebCanvasHeight,SDL_WINDOW_OPENGL);
        // SDL initially adopts the canvas's CSS size. Restore the backing
        // size once, then let CSS handle iframe and browser-toolbar resizes.
        if(active->window)SDL_SetWindowSize(active->window,WebCanvasWidth,WebCanvasHeight);
#else
        active->window=SDL_CreateWindow("Touhou 12 - Undefined Fantastic Object",960,720,SDL_WINDOW_OPENGL|SDL_WINDOW_RESIZABLE|SDL_WINDOW_HIGH_PIXEL_DENSITY);
#endif
        if(active->window)active->context=SDL_GL_CreateContext(active->window);
        if(!active->context&&active->window){SDL_DestroyWindow(active->window);active->window=nullptr;}
    }
    if(!active->context)return failure(std::string("GLES 3 / desktop OpenGL: ")+SDL_GetError());
#ifndef __EMSCRIPTEN__
    if(!eagler::presentation::ConfigureSwapSynchronization(unsynchronized))return failure(SDL_GetError());
#if defined(__ANDROID__) && !defined(TH12_MULTIPLAYER)
    const bool limited=runtime_options.limit_presentation;
    if((limited && !active->replay.is_uncapped() && eagler::presentation::SwapPacesFrames(active->window)) ||
       (!limited && !active->replay.enabled())){
        active->pacer.emplace(active->window,limited);
        if(limited || active->timing.adaptive)active->pacer->UseGameTiming(active->timing);
    }
#endif
#else
    SDL_GL_SetSwapInterval(1);
#endif
    int count=0;if(auto* ids=SDL_GetGamepads(&count)){for(int i=0;i<count;++i)active->add(ids[i]);SDL_free(ids);}
#ifdef EAGLER_NATIVE_TOUCH
#ifdef __ANDROID__
    initialize_android_touch(set_touch_volume);
#endif
    if(touch_config&&!eagler::touch::Configure(touch_config))return failure("Cannot load touch configuration");
#ifndef __ANDROID__
    eagler::audio::LauncherVolume::BindTouch<set_touch_volume>();
#endif
    eagler::touch::SetReplayMode(active->replay.enabled());
#ifdef __ANDROID__
    active->display_timing.SetEnabled(!active->replay.is_uncapped(),runtime_options.limit_presentation);
#endif
#endif
    active->game=std::make_unique<Game>();if(!active->game->boot())return failure(active->game->error);
#ifdef __EMSCRIPTEN__
    EM_ASM({Module.th12Started?.();});
#endif
    stop_source="running";return SDL_APP_CONTINUE;
}
extern "C" SDL_AppResult SDL_AppIterate(void* state){
    auto& app=*static_cast<Application*>(state);if(app.stop)return SDL_APP_SUCCESS;
#ifdef EAGLER_NATIVE_TOUCH
    if(app.graphics_reset)return failure("Graphics device was reset; reopen the game");
    if(app.transition.exchange(false)){
        app.virtual_held=app.controls=app.pulses=0;app.motion=0;app.clock.reset();
#if defined(__ANDROID__) && !defined(TH12_MULTIPLAYER)
        if(app.pacer)app.pacer->Reset();
#endif
        app.touch.cancel_transient();eagler::touch::Cancel();app.game->clear_inputs(true);
        app.game->suspend_audio(app.background);
    }
    if(app.background){SDL_Delay(10);return SDL_APP_CONTINUE;}
    // Advanced captures game input too, but its touch toggle must stay accessible.
    const bool practice_open=app.game->practice_menu_open();
    if(eagler::touch::SetGameState(app.touch_state().context==3,runtime_options.thprac,practice_open))app.touch.cancel_transient();
    app.game->mobile_panels(eagler::touch::PracticePanelsEnabled(),eagler::touch::PracticePanelsVisible());
#endif
#if !defined(__EMSCRIPTEN__) && !defined(TH12_MULTIPLAYER) && !defined(__ANDROID__)
    if(!app.replay.enabled()&&!runtime_options.limit_presentation){
        static eagler::presentation::SdlPresentationPacer pacer(app.window,false);
        pacer.Wait();
    }
#endif
    const auto* keyboard=SDL_GetKeyboardState(nullptr);
    const double period=app.game->logical_interval(
        keyboard[SDL_SCANCODE_LCTRL]||keyboard[SDL_SCANCODE_RCTRL]||(app.virtual_held&InSkip),
        keyboard[SDL_SCANCODE_LSHIFT]||keyboard[SDL_SCANCODE_RSHIFT]||(app.virtual_held&InFocus),
        keyboard[SDL_SCANCODE_SPACE]);
#if defined(__ANDROID__) && !defined(TH12_MULTIPLAYER)
    if(app.pacer){
        if(period==FrameClock::interval || !runtime_options.limit_presentation)app.pacer->Wait();
        else app.pacer->Reset();
    }
    const bool swap_paced=app.timing.SingleStep() && period==FrameClock::interval;
#else
    constexpr bool swap_paced=false;
#endif
    const double now=host::seconds();
    unsigned ticks=0;
    bool draw_frame=false;
#if !defined(__EMSCRIPTEN__) && !defined(TH12_MULTIPLAYER)
    const bool benchmark=app.replay.enabled();
    if(benchmark){
        if(!app.replay.tick_due(now,swap_paced)){SDL_Delay(1);return SDL_APP_CONTINUE;}
        ticks=1;draw_frame=true;
    }else
#endif
    {
    double (*pace)(double)=nullptr;
#ifdef TH12_MULTIPLAYER
    if(th12::multiplayer::active)pace=[](double elapsed){return th12::multiplayer::session.network.PacedElapsed(elapsed*1000)/1000;};
#endif
    ticks=app.clock.advance(now,period,pace,swap_paced);
    const bool limited=runtime_options.limit_presentation;
    // At the normal 60 Hz game rate, submit on the callback that advances
    // the world. Independent deadlines can draw twice and skip a new world.
    draw_frame=limited&&!pace&&period==FrameClock::interval&&(swap_paced||app.game->draw_on_game_tick())
        ?app.clock.present_after_tick(now,ticks):app.clock.present(now,limited);
    }
    if(!ticks&&!draw_frame){
#ifndef __EMSCRIPTEN__
        SDL_Delay(1);
#endif
        return SDL_APP_CONTINUE;
    }
#ifdef __EMSCRIPTEN__
    if(ticks)EM_ASM({Module.th12BeforeFrame?.();});
#endif
#if !defined(__EMSCRIPTEN__) && !defined(TH12_MULTIPLAYER)
    const auto before=benchmark?app.game->replay_progress():ReplayProgress{};
    const u64 began=benchmark?SDL_GetTicksNS():0;
    u64 present=0;
    const auto pad=benchmark?PadSample{}:app.sample(ticks!=0);
    const double time=benchmark?app.replay.frame_time(now):now;
    const float alpha=benchmark?1:app.clock.alpha(period);
#else
    const auto pad=app.sample(ticks!=0);
    const double time=now;
    const float alpha=app.clock.alpha(period);
#endif
    app.game->set_motion(app.motion,app.x,app.y);
    if(!app.game->frame(pad,ticks,time*1000,alpha,draw_frame)){
        if(!app.game->error.empty())return failure(app.game->error);
        stop_source="menu-quit";return SDL_APP_SUCCESS;
    }
    int w=0,h=0;SDL_GetWindowSizeInPixels(app.window,&w,&h);
    if(draw_frame&&w>0&&h>0){
        const double start=host::seconds();
        app.game->present(w,h);
#ifdef EAGLER_NATIVE_TOUCH
#ifdef __ANDROID__
        app.display_timing.BeforeSwap(app.window);
#endif
        eagler::touch::Render(app.window);
        if(!eagler::touch::Healthy())return failure("Touch overlay failed");
#endif
        const bool submitted_frame=eagler::presentation::SwapSdlWindow(app.window);
#if defined(EAGLER_NATIVE_TOUCH) && defined(__ANDROID__)
        app.display_timing.AfterSwap(submitted_frame);
#endif
        if(!submitted_frame)return failure(SDL_GetError());
        const double submitted=host::seconds()-start;
        app.game->presented(submitted*1000);
#if !defined(__EMSCRIPTEN__) && !defined(TH12_MULTIPLAYER)
        if(benchmark)present=u64(submitted*1e9);
        // The first 180 startup ticks swap the loading screen while resources are prepared.
        if(app.launch&&std::string_view(app.game->phase_name())=="title"){
            app.launch->Presented();
            if(!app.launch->Ok())return failure("Launcher first frame receipt failed");
            app.launch.reset();
        }
#endif
#ifdef __EMSCRIPTEN__
        EM_ASM({Module.th12Frame?.();});
#endif
    }
#if !defined(__EMSCRIPTEN__) && !defined(TH12_MULTIPLAYER)
    if(benchmark){
        const u64 work=SDL_GetTicksNS()-began;
        std::string error;
        if(!app.replay.advance(*app.game,before,work,present,began,error))return failure(error);
        if(app.replay.finished()){
            if(!app.replay.write_times())return failure("Cannot write replay frame times");
            stop_source="replay-complete";
            return SDL_APP_SUCCESS;
        }
        return SDL_APP_CONTINUE;
    }
#endif
#ifndef __EMSCRIPTEN__
    if(!draw_frame||!eagler::presentation::SwapPacesFrames(app.window))SDL_Delay(1);
#endif
    return SDL_APP_CONTINUE;
}
extern "C" SDL_AppResult SDL_AppEvent(void* state,SDL_Event* event){
    auto& app=*static_cast<Application*>(state);
#ifndef __EMSCRIPTEN__
    if(!eagler::input::IsGameWindowEvent(*event))return SDL_APP_CONTINUE;
    // Only main Return toggles fullscreen here. Track both releases before
    // latching gameplay taps so the chord also stays out of room chat.
    auto& keyboard=eagler::input::Keyboard();
    const bool keypad=(event->type==SDL_EVENT_KEY_DOWN||event->type==SDL_EVENT_KEY_UP)&&event->key.key==SDLK_KP_ENTER;
    if(keypad||!keyboard.FullscreenShortcut(*event))keyboard.Handle(*event);
    eagler::input::Gamepads().Handle(*event);
#endif
#ifdef EAGLER_NATIVE_TOUCH
    if(event->type==SDL_EVENT_WILL_ENTER_BACKGROUND||event->type==SDL_EVENT_DID_ENTER_FOREGROUND){
        app.background=event->type==SDL_EVENT_WILL_ENTER_BACKGROUND;app.transition=true;return SDL_APP_CONTINUE;
    }
    if(event->type==SDL_EVENT_RENDER_DEVICE_RESET){app.graphics_reset=true;return SDL_APP_CONTINUE;}
    if(app.game&&eagler::touch::ProcessEvent(*event,touch_pointer))return SDL_APP_CONTINUE;
    if(event->type==SDL_EVENT_FINGER_CANCELED||event->type==SDL_EVENT_WINDOW_PIXEL_SIZE_CHANGED||
       event->type==SDL_EVENT_WINDOW_FOCUS_LOST){
        app.touch.cancel_transient();eagler::touch::Cancel();app.motion=0;
    }
    if(event->type==SDL_EVENT_KEY_DOWN&&event->key.key==SDLK_AC_BACK&&!event->key.repeat){
        app.pulses|=InPause;return SDL_APP_CONTINUE;
    }
#endif
    switch(event->type){
#if !defined(__EMSCRIPTEN__) && !defined(TH12_MULTIPLAYER)
    case SDL_EVENT_WINDOW_CLOSE_REQUESTED:
#endif
    case SDL_EVENT_QUIT:
#if !defined(__EMSCRIPTEN__) && !defined(TH12_MULTIPLAYER)
        if(app.replay.enabled()&&!app.replay.finished())return failure("Replay interrupted");
#endif
        stop_source="sdl-quit";return SDL_APP_SUCCESS;
    case SDL_EVENT_WINDOW_PIXEL_SIZE_CHANGED:
    case SDL_EVENT_WINDOW_ENTER_FULLSCREEN:
    case SDL_EVENT_WINDOW_LEAVE_FULLSCREEN:
#ifdef __EMSCRIPTEN__
        if(event->type==SDL_EVENT_WINDOW_LEAVE_FULLSCREEN)
            SDL_SetWindowSize(app.window,WebCanvasWidth,WebCanvasHeight);
#endif
        app.clock.reset();break;
    case SDL_EVENT_GAMEPAD_ADDED:app.add(event->gdevice.which);break;
    case SDL_EVENT_GAMEPAD_REMOVED:app.remove(event->gdevice.which);break;
    case SDL_EVENT_WINDOW_FOCUS_LOST:
#ifndef __EMSCRIPTEN__
#if !defined(__EMSCRIPTEN__) && !defined(TH12_MULTIPLAYER)
        if(app.replay.enabled())break;
#endif
        app.focused=false;app.virtual_held=app.controls=0;app.motion=0;app.clock.reset();app.game->focus_lost();app.game->suspend_audio(true);break;
    case SDL_EVENT_WINDOW_FOCUS_GAINED:app.focused=true;app.clock.reset();app.game->suspend_audio(false);break;
#else
        app.clock.reset();break;
    case SDL_EVENT_WINDOW_FOCUS_GAINED:app.clock.reset();break;
#endif
#ifndef __EMSCRIPTEN__
    case SDL_EVENT_KEY_DOWN:case SDL_EVENT_KEY_UP:{
        const bool down=event->type==SDL_EVENT_KEY_DOWN;const int key=virtual_key(event->key.key);
        if(key)app.game->practice_key(key,down);
        if(down&&!event->key.repeat&&event->key.key==SDLK_RETURN&&(event->key.mod&SDL_KMOD_ALT)){
#ifdef SDL_PLATFORM_LINUX
            app.fullscreen.Toggle(app.window);
#else
            SDL_SetWindowFullscreen(app.window,!(SDL_GetWindowFlags(app.window)&SDL_WINDOW_FULLSCREEN));
#endif
        }
        break;}
    case SDL_EVENT_MOUSE_MOTION:app.pointer(1,0,event->motion.x,event->motion.y);break;
    case SDL_EVENT_MOUSE_BUTTON_DOWN:case SDL_EVENT_MOUSE_BUTTON_UP:if(event->button.button==SDL_BUTTON_LEFT)app.pointer(event->type==SDL_EVENT_MOUSE_BUTTON_DOWN?0:2,0,event->button.x,event->button.y);break;
    case SDL_EVENT_MOUSE_WHEEL:app.game->practice_wheel(event->wheel.mouse_x,event->wheel.mouse_y,event->wheel.x,event->wheel.y);break;
#endif
    default:break;
    }
    return SDL_APP_CONTINUE;
}
extern "C" void SDL_AppQuit(void* state,SDL_AppResult result){
#ifdef __EMSCRIPTEN__
    const auto* app=static_cast<Application*>(state);
    const std::string final_state=app&&app->game?app->game->host_state():"{}";
#endif
    delete static_cast<Application*>(state);active=nullptr;
#ifdef __EMSCRIPTEN__
    EM_ASM({Module.th12Stopped?.($0,UTF8ToString($1),{source:UTF8ToString($2),state:JSON.parse(UTF8ToString($3))});},result==SDL_APP_SUCCESS?0:1,failure_reason.c_str(),stop_source,final_state.c_str());
#endif
}
extern "C" {
#ifdef TH12_MULTIPLAYER
int th12_host_mp_stage(int stage,int character,int shot,int difficulty,int story_character,int story_shot){return active&&active->game&&active->game->multiplayer_stage(stage,character,shot,difficulty,story_character,story_shot);}
int th12_host_mp_ready(){return active&&active->game&&active->game->multiplayer_ready();}
void th12_host_mp_start(int replay,int local,int visible){if(active){active->game->multiplayer_start(replay!=0,local,visible!=0);active->clock.reset();}}
void th12_host_mp_finish(int save){if(active)active->game->multiplayer_finish(save!=0);}
void th12_host_mp_room(){if(active)active->game->multiplayer_room();}
void th12_host_mp_sound(int id,int pan,int stop){if(active)active->game->multiplayer_sound(id,pan,stop!=0);}
#endif
void th12_host_key(int key,int down){if(!active)return;const u32 bit=input_bit(key);if(down)active->virtual_held|=bit;else active->virtual_held&=~bit;active->game->practice_key(key,down!=0);}
void th12_host_controls(unsigned held,int mode,int x,int y){if(!active)return;active->controls=held&0x2803ff;active->motion=mode>=0&&mode<=4?mode:0;active->x=x;active->y=y;}
void th12_host_pressed(unsigned pressed){if(active)active->pulses|=pressed&0x2803ff;}
int th12_host_pointer(int type,int id,float x,float y,int desktop){return active&&active->game?active->game->practice_pointer(type,id,x,y,desktop!=0):0;}
void th12_host_wheel(float x,float y,float horizontal,float vertical){if(active&&active->game)active->game->practice_wheel(x,y,horizontal,vertical);}
const char* th12_host_state(){return active&&active->game?active->game->host_state().c_str():"{\"scene\":\"closed\"}";}
const double* th12_host_state_values(){
    if(active&&active->game)return active->game->host_state_values();
    static const auto closed=[](){
        std::array<double,HostStateLength> v{};v[HostVersion]=1;v[HostLength]=HostStateLength;
        v[HostScene]=double(reinterpret_cast<uintptr_t>("closed"));
        v[HostKind]=double(reinterpret_cast<uintptr_t>("menu"));
        v[HostTrack]=double(reinterpret_cast<uintptr_t>(""));return v;
    }();
    return closed.data();
}
void th12_host_stop(){if(active){active->game->flush_profile();active->stop=true;stop_source="host-stop";}}
void th12_host_audio(int paused){if(active){if(paused)active->game->focus_lost();active->game->suspend_audio(paused!=0);active->clock.reset();}}
void th12_host_flush(){if(active)active->game->flush_profile();}
void th12_host_refresh_music(){if(active)active->game->refresh_music();}
void th12_host_clear(int pointers){if(active){if(pointers){active->controls=active->pulses=0;active->motion=0;}else active->virtual_held=0;active->game->clear_inputs(pointers!=0);}}
void th12_host_mobile(int enabled,int visible){if(active)active->game->mobile_panels(enabled!=0,visible!=0);}
void th12_host_options(int limited,int hitbox,int thprac,int language,int music){runtime_options.limit_presentation=limited!=0;runtime_options.always_hitbox=hitbox!=0;runtime_options.thprac=thprac!=0;runtime_options.language=std::clamp(language,0,2);runtime_options.music=music!=0;if(active&&active->game)active->game->refresh_music();}
void th12_host_music_mode(int full){runtime_options.full_music=full!=0;}
int th12_host_playback(int action,const char* path,int value){return active&&active->game&&active->game->playback(action,path,value);}
}
