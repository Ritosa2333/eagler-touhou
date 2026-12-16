#ifdef THPRAC_PORTABLE
#include "portable/sdl.hpp"
namespace THPrac::TH10 {
bool practice_open();
bool section_valid(unsigned,unsigned);
bool configure(const double*, unsigned, bool);
bool practice_cheats(unsigned);
void practice_cancel();
const int* practice_status();
}
#endif
#include <eagler/compiler/Intrinsics.hpp>
#include <eagler/wasm/Export.hpp>
#include "browser-gamepad-input.hpp"
#include "../platform/Application.hpp"
#include <SDL3/SDL.h>
#ifndef __EMSCRIPTEN__
#include <eagler/presentation/SdlGameViewport.hpp>
#endif
#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/input/SdlWindowInput.hpp>
#include <eagler/input/LauncherGamepad.hpp>
#ifdef EAGLER_NATIVE_TOUCH
#include <eagler/input/NativeTouch.hpp>
#endif
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#else
#include "Host.hpp"
#endif
#include "../../../portable/input/TouchController.hpp"
#include <algorithm>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <set>
#include <cmath>
#include <vector>
using namespace th10;using namespace th10::browser;
#ifdef __EMSCRIPTEN__
// New browser shells own all DOM keys; old shells keep the SDL fallback.
EM_JS(int, th10_browser_keyboard, (), {return typeof Module['resetBrowserKeyboard']==='function';});
// Localization still uses the Japanese game resources, while the shell keeps
// the original JP/CHS user-file stores separate.
EM_JS(int, th10_save_language_chinese, (), {return Module['eaglerSaveLanguage']==='chs';});
EM_JS(void, th10_reset_browser_keyboard, (), {Module['resetBrowserKeyboard']?.();});
EM_JS(int, th10_keyboard_gamepad_dpad, (), {
    if (!navigator.getGamepads) return 0;
    let bits = 0;
    for (const pad of navigator.getGamepads()) {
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
static int th10_browser_keyboard(){return 0;}
static int th10_save_language_chinese(){return desktop::chinese_saves();}
static void th10_reset_browser_keyboard(){eagler::input::Keyboard().Clear();}
static int th10_keyboard_gamepad_dpad(){return 0;}
#endif
extern "C" {
FileSystem* files_create();void files_destroy(FileSystem*);u32 files_attach(FileSystem*,const char*);
Input* input_create();void input_destroy(Input*);GameState* game_state_create(Input*,u32);void game_state_destroy(GameState*);
GraphicsDevice* graphics_create(const GraphicsPresentation*,u32);void graphics_destroy(GraphicsDevice*);
AnimationEngine* animation_engine_create(FileSystem*,GraphicsDevice*,Rng*,Rng*,float*);void animation_engine_destroy(AnimationEngine*);
Fonts* fonts_create(GraphicsDevice*,Rng*,u32);void fonts_destroy(Fonts*);Audio* audio_create(FileSystem*);void audio_destroy(Audio*);
ScreenEffects* effects_create(AnimationEngine*,const u32*,const u32*);void effects_destroy(ScreenEffects*);
Application* application_create(FileSystem*,Input*,GameState*,AnimationEngine*,Fonts*,Audio*,ScreenEffects*);void application_destroy(Application*);
void application_touch_state(Application*,u32*);void sdl_loop_start(Application*);void sdl_loop_stop();void sdl_files_root(u32);
void sdl_audio_shutdown();void sdl_fonts_shutdown();void sdl_shutdown();
}
namespace {
struct Session {
    FileSystem* files=nullptr;Input* input=nullptr;GameState* state=nullptr;GraphicsDevice* device=nullptr;
    AnimationEngine* animation=nullptr;Fonts* fonts=nullptr;Audio* audio=nullptr;ScreenEffects* effects=nullptr;Application* app=nullptr;
    Rng random{},visual{};float rate=1;u32 quitting=0;
    ~Session(){sdl_loop_stop();if(app)application_destroy(app);if(effects)effects_destroy(effects);if(audio)audio_destroy(audio);sdl_audio_shutdown();if(fonts)fonts_destroy(fonts);sdl_fonts_shutdown();if(animation)animation_engine_destroy(animation);if(device)graphics_destroy(device);if(state)game_state_destroy(state);if(input)input_destroy(input);if(files)files_destroy(files);sdl_shutdown();}
};
std::unique_ptr<Session> session;
SDL_Gamepad* controllers[2]{};
constexpr SDL_GamepadButton gamepad_slots[]={SDL_GAMEPAD_BUTTON_SOUTH,SDL_GAMEPAD_BUTTON_EAST,SDL_GAMEPAD_BUTTON_WEST,SDL_GAMEPAD_BUTTON_NORTH,SDL_GAMEPAD_BUTTON_LEFT_SHOULDER,SDL_GAMEPAD_BUTTON_RIGHT_SHOULDER,SDL_GAMEPAD_BUTTON_BACK,SDL_GAMEPAD_BUTTON_START,SDL_GAMEPAD_BUTTON_LEFT_STICK,SDL_GAMEPAD_BUTTON_RIGHT_STICK,SDL_GAMEPAD_BUTTON_GUIDE};
constexpr SDL_GamepadAxis gamepad_axes[]={SDL_GAMEPAD_AXIS_LEFTX,SDL_GAMEPAD_AXIS_LEFTY,SDL_GAMEPAD_AXIS_RIGHTX,SDL_GAMEPAD_AXIS_RIGHTY,SDL_GAMEPAD_AXIS_LEFT_TRIGGER,SDL_GAMEPAD_AXIS_RIGHT_TRIGGER};
void close_controllers(){eagler::input::CloseGamepads();for(auto*& p:controllers)if(p){SDL_CloseGamepad(p);p=nullptr;}}
void add_controller(SDL_JoystickID id){if(eagler::input::ClaimGamepad(id))return;for(const auto* p:controllers)if(p&&SDL_GetGamepadID(const_cast<SDL_Gamepad*>(p))==id)return;for(auto*& p:controllers)if(!p){p=SDL_OpenGamepad(id);break;}}
void poll_controllers(InputSnapshot& input){for(u32 i=0;i<2;i++){auto* p=controllers[i];if(!p||!SDL_GamepadConnected(p))continue;input.connected[i]=1;auto& d=input.direct[i];auto& l=input.legacy[i];l.size=52;l.flags=255;
    for(int n=0;n<6;n++){const int value=SDL_GetGamepadAxis(p,gamepad_axes[n]);const double unit=value<0?value/32768.:value/32767.;d.axes[n]=i32(std::floor(unit*1000+.5));(&l.x)[n]=u32(std::floor((unit+1)*32767.5+.5));}
    for(u32 n=0;n<sizeof(gamepad_slots)/sizeof(*gamepad_slots);n++){const bool down=SDL_GetGamepadButton(p,gamepad_slots[n]);d.buttons[n]=down?128:0;if(down&&n<32)l.buttons|=1u<<n;}
    const int x=int(SDL_GetGamepadButton(p,SDL_GAMEPAD_BUTTON_DPAD_RIGHT))-int(SDL_GetGamepadButton(p,SDL_GAMEPAD_BUTTON_DPAD_LEFT)),y=int(SDL_GetGamepadButton(p,SDL_GAMEPAD_BUTTON_DPAD_DOWN))-int(SDL_GetGamepadButton(p,SDL_GAMEPAD_BUTTON_DPAD_UP));
    if(x){d.axes[0]=x*1000;l.x=x>0?65535:0;}if(y){d.axes[1]=y*1000;l.y=y>0?65535:0;}
    l.pov=(x||y)?u32((int(std::round(std::atan2(double(x),double(-y))*180/3.141592653589793))+360)%360)*100:~0u;d.pov[0]=l.pov;for(int n=1;n<4;n++)d.pov[n]=~0u;if(l.buttons)l.button_number=eagler::compiler::TrailingZeros32(l.buttons)+1;
}}
struct Key {
    const char* code;const char* sdl;u32 scan,vk;bool hosted=false;SDL_Scancode native=SDL_SCANCODE_UNKNOWN;
};
#include "../../../portable/input/KeyboardMap.inc"
touhou::input::TouchController gestures;

#ifdef THPRAC_PORTABLE
static int ui_contact=-1;
#endif
touhou::input::TouchState touch_state(){touhou::input::TouchState s;if(!session||!session->app)return s;u32 raw[8];application_touch_state(session->app,raw);float values[5];std::memcpy(values,raw+3,20);
    s.context=raw[0];s.instance=raw[1];s.ready=raw[2];s.x=values[0];s.y=values[1];s.fast=values[2];s.slow=values[3];s.min_x=-184;s.max_x=184;s.min_y=32;s.max_y=432;return s;}
World* touch_world(){return session&&session->app?session->app->world:nullptr;}
void cancel(bool native=true){if(auto* world=touch_world()){world->motion.touch_cancel(world->state.game.stage);world->motion.target(0,0,0);}gestures.cancel_transient();
#ifdef EAGLER_NATIVE_TOUCH
    if(native)eagler::touch::Cancel();
#endif
#ifdef THPRAC_PORTABLE
    ui_contact=-1;
    THPrac::Sdl::reset_input();
#endif
}
void key(InputSnapshot& s,u32 scan,u32 vk){s.scan_keys[scan]=128;s.virtual_keys[vk]=128;if(vk>=160&&vk<=165)s.virtual_keys[16+(vk-160)/2]=128;}
void sync_touch_context(const touhou::input::TouchState& state){const int previous=gestures.current_context();if(previous!=state.context&&(previous==1||previous==2)&&state.context!=1&&state.context!=2)if(auto* world=touch_world())world->motion.touch_cancel(world->state.game.stage);}
#ifdef EAGLER_NATIVE_TOUCH
void sync_native_touch(){
    const auto controls=eagler::touch::Sample();
    gestures.enabled=controls.enabled;gestures.set_mode(controls.mode);gestures.unlimited=controls.mode==1;
    gestures.two_finger=controls.twoFinger;gestures.double_tap=controls.doubleTap;gestures.sensitivity=controls.sensitivity;
    gestures.controls(controls.fire,controls.focus,controls.bomb,controls.escape,controls.joystickX,controls.joystickY);
}
#endif
void touch(int type,int id,float x,float y){
#ifdef EAGLER_NATIVE_TOUCH
    sync_native_touch();
#endif
#ifdef THPRAC_PORTABLE
    if(THPrac::Sdl::enabled&&(ui_contact==id||ui_contact==-1)){
        THPrac::Sdl::pointer_position(type==0?1:type==2?2:0,x*640.f,y*480.f);
        if(!type&&(THPrac::TH10::practice_open()||THPrac::Sdl::captures_pointer()))ui_contact=id;
        if(ui_contact==id){if(type==2)ui_contact=-1;return;}
    }
#endif
    const auto state=touch_state();sync_touch_context(state);const auto now=SDL_GetTicks();
    const auto forward=[&](int kind,float nx,float ny){if((state.context==1||state.context==2))if(auto* world=touch_world())world->motion.touch_event(world->state.game.stage,kind,id,nx,ny);gestures.pointer(kind,id,nx,ny,now,state,session&&session->input&&session->input->snapshot.virtual_keys[16]);};
    forward(type,x,y);
}
}
#ifdef __ANDROID__
static bool backPressed=false;
#endif
static void pump_native_events(Application* app){
#ifdef EAGLER_NATIVE_TOUCH
    const bool replay=app->state.replay&&app->state.replay->mode;
#ifdef THPRAC_PORTABLE
    if(eagler::touch::SetGameState(replay,THPrac::Sdl::enabled,THPrac::TH10::practice_open()))cancel(false);
#else
    if(eagler::touch::SetGameState(replay,false,false))cancel(false);
#endif
    sync_native_touch();
#endif
    SDL_Event event;while(SDL_PollEvent(&event)){
        if(!eagler::input::IsGameWindowEvent(event))continue;
#ifdef EAGLER_NATIVE_TOUCH
        if(eagler::touch::ProcessEvent(event,touch))continue;
        if(event.type==SDL_EVENT_WINDOW_PIXEL_SIZE_CHANGED)cancel();
        if(event.type==SDL_EVENT_FINGER_DOWN||event.type==SDL_EVENT_FINGER_MOTION||event.type==SDL_EVENT_FINGER_UP)continue;
#endif
#ifndef __EMSCRIPTEN__
        if(event.type==SDL_EVENT_QUIT||event.type==SDL_EVENT_WINDOW_CLOSE_REQUESTED)desktop::request_stop();
        if(event.type==SDL_EVENT_WINDOW_FOCUS_LOST)SDL_ResetKeyboard();
        eagler::input::Keyboard().Handle(event);
        eagler::input::Gamepads().Handle(event);
#ifdef __ANDROID__
        if(event.type==SDL_EVENT_KEY_DOWN&&event.key.key==SDLK_AC_BACK&&!event.key.repeat)
            backPressed=true;
#endif
#endif
#ifdef THPRAC_PORTABLE
        if(THPrac::Sdl::enabled)THPrac::Sdl::pointer_event(event);
#endif
        if(eagler::input::CancelsPointerInput(event)){cancel(false);continue;}
        if(event.type==SDL_EVENT_GAMEPAD_ADDED)add_controller(event.gdevice.which);
        if(event.type==SDL_EVENT_GAMEPAD_REMOVED)for(auto*& p:controllers)if(p&&SDL_GetGamepadID(p)==event.gdevice.which){SDL_CloseGamepad(p);p=nullptr;}
        if(event.type==SDL_EVENT_FINGER_DOWN||event.type==SDL_EVENT_FINGER_MOTION||event.type==SDL_EVENT_FINGER_UP)touch(event.type==SDL_EVENT_FINGER_DOWN?0:event.type==SDL_EVENT_FINGER_MOTION?1:2,int(event.tfinger.fingerID),event.tfinger.x,event.tfinger.y);
    }
}

extern "C" {
#ifdef __ANDROID__
void sdl_poll_game_events(Application* app){
    if(!session||session->app!=app||!app->world||app->world->motion.playing)return;
    pump_native_events(app);
}
#endif
EAGLER_WASM_EXPORT("sdl_native_input") void sdl_native_input(Application* app){
    if(!session||session->app!=app)return;
    pump_native_events(app);
    auto& snapshot=app->input.snapshot;std::memset(&snapshot,0,sizeof(snapshot));snapshot.focused=1;
    const bool* physical=eagler::input::GameplayKeys(th10_browser_keyboard());
    for(auto& k:keyboard_map){
        bool down=k.hosted||(physical&&k.native!=SDL_SCANCODE_UNKNOWN&&physical[k.native]);
#ifdef __ANDROID__
        down=down||(k.vk==27&&backPressed);
#endif
        if(down)key(snapshot,k.scan,k.vk);
    }
#ifdef __ANDROID__
    backPressed=false;
#endif
    const int keyboardDpad=th10_keyboard_gamepad_dpad();if(keyboardDpad&1)key(snapshot,0xc8,38);if(keyboardDpad&2)key(snapshot,0xd0,40);if(keyboardDpad&4)key(snapshot,0xcb,37);if(keyboardDpad&8)key(snapshot,0xcd,39);
    const int mappedPad=eagler::input::GameplayPad(eagler::input::BrowserGamepadState());
    if(mappedPad<0)poll_controllers(snapshot);else {
        bool mappedKeys[256]{};eagler::input::ApplyGamepadVirtualKeys(mappedKeys,mappedPad);
        for(const auto& k:keyboard_map)if(mappedKeys[k.vk])key(snapshot,k.scan,k.vk);
    }
#ifdef EAGLER_NATIVE_TOUCH
    if(eagler::touch::CapturesInput()){cancel(false);snapshot={};}
    sync_native_touch();
    for(const auto& k:keyboard_map)if(eagler::touch::KeyDown(k.vk))key(snapshot,k.scan,k.vk);
#endif
    const auto state=touch_state();sync_touch_context(state);const auto sample=gestures.sample(state,SDL_GetTicks(),snapshot.virtual_keys[16],snapshot.virtual_keys[37]||snapshot.virtual_keys[38]||snapshot.virtual_keys[39]||snapshot.virtual_keys[40]);
    for(const auto& k:keyboard_map)if(sample.keys[k.vk]||(k.vk>=160&&k.vk<=165&&sample.keys[16+(k.vk-160)/2]))key(snapshot,k.scan,k.vk);
    if(app->world)app->world->motion.target(sample.motion,sample.x,sample.y);
#ifdef THPRAC_PORTABLE
    if(THPrac::Sdl::enabled){
        bool keys[256]{};
        for(unsigned i=0;i<256;++i)keys[i]=snapshot.virtual_keys[i]&128;
#ifdef __EMSCRIPTEN__
        unsigned mask=EM_ASM_INT({return Module.eaglerControls?.thpracKeyboardBits||0;});
        constexpr int vk[]{8,112,113,114,115,116,117,118,9,123,85,119,120,121,122};
        for(unsigned i=0;i<std::size(vk);++i)keys[vk[i]]|=(mask>>i)&1;
#endif
        THPrac::Sdl::filter_keyboard(keys);
        if(THPrac::Sdl::captures_keyboard())
            for(int vk:{16,27,37,38,39,40,88,90,160,161})keys[vk]=false;
        for(unsigned i=0;i<256;++i)snapshot.virtual_keys[i]=keys[i]?128:0;
        for(const auto& k:keyboard_map)if(k.scan<256&&k.vk&&k.vk<256)snapshot.scan_keys[k.scan]=snapshot.virtual_keys[k.vk];
    }
#endif
}
#ifdef __EMSCRIPTEN__
#define EXPORT(name) EAGLER_WASM_EXPORT(name)
#define REPLAY_EXPORT(name) EMSCRIPTEN_KEEPALIVE EXPORT(name)
#else
#define EXPORT(name)
#define REPLAY_EXPORT(name)
#endif
void sdl_keys_clear();
EXPORT("sdl_game_open") Application* sdl_game_open(u32 chinese,u32 seed){
    sdl_keys_clear();
    gestures.begin_session();
#ifdef EAGLER_NATIVE_TOUCH
    eagler::touch::Cancel();
#endif
    for(auto& k:keyboard_map)k.native=SDL_GetScancodeFromName(k.sdl);
    close_controllers();SDL_InitSubSystem(SDL_INIT_GAMEPAD);int controller_count=0;auto* ids=SDL_GetGamepads(&controller_count);for(int i=0;i<controller_count;i++)add_controller(ids[i]);SDL_free(ids);
    session=std::make_unique<Session>();auto& s=*session;sdl_files_root(chinese||th10_save_language_chinese());u32 rng[]{seed,0};std::memcpy(&s.random,rng,8);std::memcpy(&s.visual,rng,8);
    s.files=files_create();if(!s.files||!files_attach(s.files,chinese?"th10c.dat":"th10.dat"))return nullptr;
    const u32 parameters[]{640,480,22,1,0,0,1,0,1,1,80,0,0,0};s.input=input_create();s.state=game_state_create(s.input,chinese);s.device=graphics_create(reinterpret_cast<const GraphicsPresentation*>(parameters),0x40);if(!s.device)return nullptr;
    s.animation=animation_engine_create(s.files,s.device,&s.random,&s.visual,&s.rate);s.fonts=fonts_create(s.device,&s.random,chinese);s.audio=audio_create(s.files);s.effects=effects_create(s.animation,&s.quitting,nullptr);
    s.app=application_create(s.files,s.input,s.state,s.animation,s.fonts,s.audio,s.effects);
#ifdef THPRAC_PORTABLE
    if(!s.app)return nullptr;
#ifdef __EMSCRIPTEN__
    THPrac::Sdl::enabled=EM_ASM_INT({return Module.eaglerOptions?.thpracEnabled?1:0;})!=0;
    THPrac::Sdl::locale=EM_ASM_INT({
        const lang=Module.eaglerOptions?.thpracLocale || "ja";
        return lang.startsWith("zh")?0:lang.startsWith("en")?1:2;
    });
#else
    THPrac::Sdl::enabled=th10::desktop::practice_enabled();
    THPrac::Sdl::locale=th10::desktop::practice_locale();
#endif
#endif
    return s.app;
}
#ifdef EAGLER_NATIVE_TOUCH
void set_touch_volume(int music,int effects,bool committed){
    if(!session||!session->app)return;
    auto& app=*session->app;
    if(committed){
        auto& config=app.state.configuration;
        if(config.music_volume==music&&config.effects_volume==effects)return;
        config.music_volume=static_cast<std::int8_t>(music);
        config.effects_volume=static_cast<std::int8_t>(effects);
        if(app.title&&app.title->value&&app.title->value->screen==4&&app.title->value->phase==2){
            TitleOptions{*app.title->value,app.title->options}.apply_volume();
            return;
        }
    }
    auto& manager=session->audio->manager;
    manager.effects_volume=effects;
    if(manager.music_volume!=music){
        manager.music_volume=music;
        manager.queue_music(8,0,"SetVol");
    }
}
#endif
EXPORT("sdl_game_close") void sdl_game_close(){sdl_keys_clear();
#ifdef THPRAC_PORTABLE
    THPrac::Sdl::close_overlay();
#endif
    close_controllers();session.reset();}
EXPORT("sdl_key") void sdl_key(const char* code,u32 down){for(auto& k:keyboard_map)if(!std::strcmp(code,k.code)){k.hosted=down!=0;return;}}
EXPORT("sdl_keys_clear") void sdl_keys_clear(){th10_reset_browser_keyboard();SDL_ResetKeyboard();for(auto& k:keyboard_map)k.hosted=false;if(session&&session->app){std::memset(&session->app->input.snapshot,0,sizeof(session->app->input.snapshot));}cancel();gestures.reset();}
EXPORT("sdl_touch") void sdl_touch(u32 type,i32 id,float x,float y){
    touch(type,id,x,y);
}
EXPORT("sdl_touch_cancel") void sdl_touch_cancel(){cancel();
#ifdef THPRAC_PORTABLE
    THPrac::Sdl::reset_input();
#endif
}
#ifdef THPRAC_PORTABLE
EXPORT("sdl_thprac_mouse") void sdl_thprac_mouse(u32 type,float x,float y){if(THPrac::Sdl::enabled)THPrac::Sdl::pointer_position(int(type),x,y);}
EXPORT("practice_enable") void practice_enable(Application* app,bool enabled){
    if(!app||(app->world&&app->world->actors.session))return;
    if(!enabled)THPrac::Sdl::reset_input();
    THPrac::Sdl::enabled=enabled;
}
EXPORT("practice_status") const i32* practice_status(Application* app){
    static const i32 disabled[7]{};
    return app&&THPrac::Sdl::enabled?THPrac::TH10::practice_status():disabled;
}
EXPORT("practice_section_valid") bool practice_section_valid(u32 stage,u32 id){return THPrac::TH10::section_valid(stage,id);}
EXPORT("practice_configure") bool practice_configure(Application* app,const double* words,u32 count,bool accept){
    return app&&THPrac::Sdl::enabled&&!(app->world&&app->world->actors.session)&&THPrac::TH10::configure(words,count,accept);
}
EXPORT("practice_cancel") void practice_cancel(Application* app){
    if(app&&THPrac::Sdl::enabled)THPrac::TH10::practice_cancel();
}
EXPORT("practice_cheats") bool practice_cheats(Application* app,u32 mask){
    return app&&THPrac::Sdl::enabled&&THPrac::TH10::practice_cheats(mask);
}
#endif
EXPORT("sdl_touch_options") void sdl_touch_options(u32 on,u32 free,float speed){gestures.enabled=on;gestures.unlimited=free;gestures.sensitivity=std::clamp(speed,1.f,3.f);if(!on)cancel();}
EXPORT("sdl_touch_gestures") void sdl_touch_gestures(u32 two,u32 taps){gestures.two_finger=two;gestures.double_tap=taps;}
EXPORT("sdl_touch_mode") void sdl_touch_mode(u32 mode){if(gestures.set_mode(static_cast<int>(mode))&&session&&session->app&&session->app->world)session->app->world->motion.target(0,0,0);}
EXPORT("sdl_touch_controls") void sdl_touch_controls(u32 shoot,u32 slow,u32 bomb,u32 escape,float x,float y){gestures.controls(shoot,slow,bomb,escape,x,y);}
EXPORT("sdl_resource_stats") const u32* sdl_resource_stats(){static u32 out[4]{};if(session&&session->files){auto& f=*session->files;out[0]=f.cache_bytes;out[1]=f.cache_hits;out[2]=f.cache_misses;out[3]=f.decoded.size();}return out;}
EXPORT("sdl_game_status") const i32* sdl_game_status(){static i32 result[10]{};if(session&&session->app){auto& a=*session->app;result[0]=a.value.screen;result[1]=a.state.game.stage;result[2]=a.error;result[3]=a.state.game.lives;result[4]=a.state.game.power;result[5]=gestures.current_context();result[6]=gestures.active();result[7]=gestures.fire;result[8]=gestures.focus;result[9]=a.input.player_profiles[0].input.raw;}return result;}
}

#include "LocalReplay.inc"
