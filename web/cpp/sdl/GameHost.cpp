#include <eagler/compiler/Intrinsics.hpp>
#include <eagler/wasm/Export.hpp>
#include <eagler/thprac/PracticePointer.hpp>
#include <eagler/input/BrowserGamepad.hpp>
#include "../platform/Application.hpp"
#include "ThpracUi.hpp"
#include "../game/PracticeConfig.hpp"
#include <SDL3/SDL.h>
#if defined(TH_ENABLE_MULTIPLAYER_GAMEPLAY) && (defined(EAGLER_WEB_ROOM_HUD) || defined(TH_NATIVE_PLATFORM))
#include <eagler/overlay/RoomChat.hpp>
#endif
#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/input/SdlWindowInput.hpp>
#include <eagler/input/SdlScancode.hpp>
#include <eagler/input/LauncherGamepad.hpp>
#ifdef EAGLER_NATIVE_TOUCH
#include <eagler/input/NativeTouch.hpp>
#endif
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#else
#include "Host.hpp"
#define EMSCRIPTEN_KEEPALIVE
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
// New browser shells own all DOM keys; old shells keep the SDL fallback.
#ifdef __EMSCRIPTEN__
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
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    std::uint64_t touch_frontier_epoch=0;
#endif
    ~Session(){sdl_loop_stop();if(app)application_destroy(app);if(effects)effects_destroy(effects);if(audio)audio_destroy(audio);sdl_audio_shutdown();if(fonts)fonts_destroy(fonts);sdl_fonts_shutdown();if(animation)animation_engine_destroy(animation);if(device)graphics_destroy(device);if(state)game_state_destroy(state);if(input)input_destroy(input);if(files)files_destroy(files);sdl_shutdown();}
};
std::unique_ptr<Session> session;
SDL_Gamepad* controllers[2]{};
constexpr SDL_GamepadButton gamepad_slots[]={SDL_GAMEPAD_BUTTON_SOUTH,SDL_GAMEPAD_BUTTON_EAST,SDL_GAMEPAD_BUTTON_WEST,SDL_GAMEPAD_BUTTON_NORTH,SDL_GAMEPAD_BUTTON_LEFT_SHOULDER,SDL_GAMEPAD_BUTTON_RIGHT_SHOULDER,SDL_GAMEPAD_BUTTON_BACK,SDL_GAMEPAD_BUTTON_START,SDL_GAMEPAD_BUTTON_LEFT_STICK,SDL_GAMEPAD_BUTTON_RIGHT_STICK,SDL_GAMEPAD_BUTTON_GUIDE};
constexpr SDL_GamepadAxis gamepad_axes[]={SDL_GAMEPAD_AXIS_LEFTX,SDL_GAMEPAD_AXIS_LEFTY,SDL_GAMEPAD_AXIS_RIGHTX,SDL_GAMEPAD_AXIS_RIGHTY,SDL_GAMEPAD_AXIS_LEFT_TRIGGER,SDL_GAMEPAD_AXIS_RIGHT_TRIGGER};
void close_controllers(){eagler::input::CloseGamepads();for(auto*& p:controllers)if(p){SDL_CloseGamepad(p);p=nullptr;}}
void add_controller(SDL_JoystickID id){if(eagler::input::ClaimGamepad(id))return;for(const auto* p:controllers)if(p&&SDL_GetGamepadID(const_cast<SDL_Gamepad*>(p))==id)return;for(auto*& p:controllers)if(!p){p=SDL_OpenGamepad(id);break;}}
void poll_controllers(Input& source){auto& input=source.snapshot;for(u32 i=0;i<2;i++){auto* p=controllers[i];if(!p||!SDL_GamepadConnected(p))continue;input.connected[i]=1;auto& d=input.direct[i];auto& l=input.legacy[i];l.size=52;l.flags=255;
    for(int n=0;n<6;n++){const int value=SDL_GetGamepadAxis(p,gamepad_axes[n]);const double unit=value<0?value/32768.:value/32767.;d.axes[n]=i32(std::floor(unit*1000+.5));(&l.x)[n]=u32(std::floor((unit+1)*32767.5+.5));}
    for(u32 n=0;n<sizeof(gamepad_slots)/sizeof(*gamepad_slots);n++){const bool down=SDL_GetGamepadButton(p,gamepad_slots[n]);d.buttons[n]=down?128:0;if(down&&n<32)l.buttons|=1u<<n;}
    const int x=int(SDL_GetGamepadButton(p,SDL_GAMEPAD_BUTTON_DPAD_RIGHT))-int(SDL_GetGamepadButton(p,SDL_GAMEPAD_BUTTON_DPAD_LEFT)),y=int(SDL_GetGamepadButton(p,SDL_GAMEPAD_BUTTON_DPAD_DOWN))-int(SDL_GetGamepadButton(p,SDL_GAMEPAD_BUTTON_DPAD_UP));
    if(x){d.axes[0]=x*1000;l.x=x>0?65535:0;}if(y){d.axes[1]=y*1000;l.y=y>0?65535:0;}
    l.pov=(x||y)?u32((int(std::round(std::atan2(double(x),double(-y))*180/3.141592653589793))+360)%360)*100:~0u;d.pov[0]=l.pov;for(int n=1;n<4;n++)d.pov[n]=~0u;if(l.buttons)l.button_number=eagler::compiler::TrailingZeros32(l.buttons)+1;
#ifndef __EMSCRIPTEN__
    // Use the game's configured axis thresholds. The button setup menu also
    // reads unbound buttons, so it must wait for those to be released.
    const bool active=l.buttons||InputDevices{source}.mix_controller(0,0,i);
    if(!eagler::input::JoystickAllowed(SDL_GetGamepadJoystick(p),active,i))input.connected[i]=0;
#endif
}}
struct Key {
    const char* code;const char* sdl;u32 scan,vk;bool hosted=false;SDL_Scancode native=SDL_SCANCODE_UNKNOWN;
};
#include "../../../portable/input/KeyboardMap.inc"
touhou::input::TouchController gestures;
#ifdef TH_ENABLE_THPRAC
eagler::thprac::PracticePointer practice_pointers;
#endif
touhou::input::TouchState touch_state(){touhou::input::TouchState s;if(!session||!session->app)return s;u32 raw[8];application_touch_state(session->app,raw);float values[5];std::memcpy(values,raw+3,20);
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    const auto epoch=session->app->touch_input_frontier.Epoch();
    if(session->touch_frontier_epoch!=epoch){
        // A same-address Restart/seat change still retires the old anchor.
        // Preserve launcher action serials; only sdl_game_open begins them.
        gestures.cancel_transient();session->touch_frontier_epoch=epoch;
    }
#endif
    s.context=raw[0];s.instance=raw[1];s.ready=raw[2];s.x=values[0];s.y=values[1];s.fast=values[2];s.slow=values[3];s.min_x=-184;s.max_x=184;s.min_y=32;s.max_y=432;return s;}
World* touch_world(){return session&&session->app?session->app->world:nullptr;}
void cancel(bool native=true){if(auto* world=touch_world()){world->motion.touch_cancel(world->state.game.stage);world->motion.target(0,0,0);}gestures.cancel_transient();
#ifdef EAGLER_NATIVE_TOUCH
    if(native)eagler::touch::Cancel();
#endif
#ifdef TH_ENABLE_THPRAC
    practice_pointers.reset();
    ThpracUi::cancel_pointer();
#endif
}
void key(InputSnapshot& s,u32 scan,u32 vk){s.scan_keys[scan]=128;s.virtual_keys[vk]=128;if(vk>=160&&vk<=165)s.virtual_keys[16+(vk-160)/2]=128;}
void sync_touch_context(const touhou::input::TouchState& state){const int previous=gestures.current_context();if(previous!=state.context&&(previous==1||previous==2)&&state.context!=1&&state.context!=2)if(auto* world=touch_world())world->motion.touch_cancel(world->state.game.stage);}
#ifdef EAGLER_NATIVE_TOUCH
void sync_native_touch(){
    if(eagler::touch::SyncControls(gestures)){
        if(auto* world=touch_world())world->motion.target(0,0,0);
    }
}
#endif
void touch(int type,int id,float x,float y){
#ifdef EAGLER_NATIVE_TOUCH
    sync_native_touch();
#endif
    bool begin=false;float begin_x=0,begin_y=0;
#ifdef TH_ENABLE_THPRAC
    using Route=eagler::thprac::PracticePointer::TouchRoute;
    if(type==0&&practice_pointers.route(1,id,false))ThpracUi::cancel_pointer();
    const auto decision=practice_pointers.route_touch(unsigned(type),id,type==0&&ThpracUi::captures_pointer(x*640.f,y*480.f),type==0&&ThpracUi::passive_pointer(x*640.f,y*480.f),x*640.f,y*480.f);
    if(decision.route==Route::Pending)return;
    if(decision.route==Route::Tap){ThpracUi::mouse(1,decision.x,decision.y);ThpracUi::mouse(2,x*640.f,y*480.f);return;}
    if(decision.route==Route::Ui){ThpracUi::mouse(type==0?1:type==1?0:2,x*640.f,y*480.f);return;}
    const bool flip=session&&session->state&&session->state->practice.enabled&&session->state->practice.flip_screen_y;
    begin=decision.route==Route::BeginGame;begin_x=decision.x/640.f;begin_y=flip?1-decision.y/480.f:decision.y/480.f;if(flip)y=1-y;
#endif
    const auto state=touch_state();sync_touch_context(state);const auto now=SDL_GetTicks();
    const auto forward=[&](int kind,float nx,float ny){if((state.context==1||state.context==2))if(auto* world=touch_world())world->motion.touch_event(world->state.game.stage,kind,id,nx,ny);gestures.pointer(kind,id,nx,ny,now,state,session&&session->input&&session->input->snapshot.virtual_keys[16]);};
    if(begin)forward(0,begin_x,begin_y);forward(type,x,y);
}
}
extern "C" {
EAGLER_WASM_EXPORT("sdl_native_input") void sdl_native_input(Application* app){
    if(!session||session->app!=app)return;
#if defined(EAGLER_NATIVE_TOUCH) && defined(TH_ENABLE_MULTIPLAYER_GAMEPLAY)
    const auto previous_epoch=session->touch_frontier_epoch;
#endif
    const auto state=touch_state();
#if defined(EAGLER_NATIVE_TOUCH) && defined(TH_ENABLE_MULTIPLAYER_GAMEPLAY)
    // Retire contacts before polling. A down event in this queue belongs
    // to the new seat, and a pointer callback may still own a contact.
    if(previous_epoch!=session->touch_frontier_epoch)eagler::touch::Cancel();
#endif
    SDL_Event event;while(SDL_PollEvent(&event)){
        if(!eagler::input::IsGameWindowEvent(event))continue;
#if defined(TH_ENABLE_MULTIPLAYER_GAMEPLAY) && (defined(EAGLER_WEB_ROOM_HUD) || defined(TH_NATIVE_PLATFORM))
#ifdef EAGLER_NATIVE_TOUCH
        const bool routeChat=!eagler::touch::CapturesInput()||eagler::input::CancelsPointerInput(event);
#else
        constexpr bool routeChat=true;
#endif
#ifdef TH10_NATIVE_ROOM
        // Keep the return shortcut from also confirming through a mapped F9.
        if(routeChat&&event.type==SDL_EVENT_KEY_DOWN&&!event.key.repeat&&event.key.scancode==SDL_SCANCODE_F9&&
           app->state.room_restart.managed&&!eagler::overlay::RoomChatCapturesKeyboard()&&
           eagler::overlay::RequestRoomReturnIfWaiting()){
            eagler::input::Keyboard().CaptureTextKey(event.key.scancode);
            continue;
        }
#endif
        if(routeChat&&eagler::overlay::HandleRoomChatEvent(event))continue;
#endif
#ifdef EAGLER_NATIVE_TOUCH
        if(eagler::touch::ProcessEvent(event,touch))continue;
        if(eagler::touch::Configured()&&(event.type==SDL_EVENT_FINGER_DOWN||event.type==SDL_EVENT_FINGER_MOTION||event.type==SDL_EVENT_FINGER_UP))continue;
#endif
#ifndef __EMSCRIPTEN__
        if(desktop::handle_event(event))continue;
        if(event.type==SDL_EVENT_WINDOW_FOCUS_LOST)eagler::input::ResetGameKeyboardOnFocusLoss();
        eagler::input::Keyboard().Handle(event);
        eagler::input::Gamepads().Handle(event);
#endif
#ifdef TH_ENABLE_THPRAC
        ThpracUi::process_event(event);
#endif
        if(eagler::input::CancelsPointerInput(event)){cancel(false);continue;}
        if(event.type==SDL_EVENT_GAMEPAD_ADDED)add_controller(event.gdevice.which);
        if(event.type==SDL_EVENT_GAMEPAD_REMOVED)for(auto*& p:controllers)if(p&&SDL_GetGamepadID(p)==event.gdevice.which){SDL_CloseGamepad(p);p=nullptr;}
        if(event.type==SDL_EVENT_FINGER_DOWN||event.type==SDL_EVENT_FINGER_MOTION||event.type==SDL_EVENT_FINGER_UP)touch(event.type==SDL_EVENT_FINGER_DOWN?0:event.type==SDL_EVENT_FINGER_MOTION?1:2,int(event.tfinger.fingerID),event.tfinger.x,event.tfinger.y);
    }
    auto& snapshot=app->input.snapshot;std::memset(&snapshot,0,sizeof(snapshot));snapshot.focused=1;
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    if(app->room_preview)app->state.inactive_frames=0;
    if(app->title)app->title->room_preview=app->room_preview;
#endif
    bool chatTyping = false;
#if defined(TH_ENABLE_MULTIPLAYER_GAMEPLAY) && (defined(EAGLER_WEB_ROOM_HUD) || defined(TH_NATIVE_PLATFORM))
    chatTyping = eagler::overlay::RoomChatCapturesKeyboard();
#endif
    const bool* physical=eagler::input::GameplayKeys(chatTyping || th10_browser_keyboard());
    for(const auto& k:keyboard_map){
        const bool down=!chatTyping && (k.hosted||(physical&&k.native!=SDL_SCANCODE_UNKNOWN&&physical[k.native]));
        if(down)key(snapshot,k.scan,k.vk);
    }
    const int keyboardDpad=th10_keyboard_gamepad_dpad();if(keyboardDpad&1)key(snapshot,0xc8,38);if(keyboardDpad&2)key(snapshot,0xd0,40);if(keyboardDpad&4)key(snapshot,0xcb,37);if(keyboardDpad&8)key(snapshot,0xcd,39);
    const int mappedPad=eagler::input::GameplayPad(eagler::input::BrowserGamepadState());
    if(mappedPad<0)poll_controllers(app->input);else {
        bool mappedKeys[256]{};eagler::input::ApplyGamepadVirtualKeys(mappedKeys,mappedPad);
        for(const auto& k:keyboard_map)if(mappedKeys[k.vk])key(snapshot,k.scan,k.vk);
    }
#ifdef EAGLER_NATIVE_TOUCH
    if(eagler::touch::CapturesInput()){cancel(false);snapshot={};}
    sync_native_touch();
    for(const auto& keymap:keyboard_map)if(eagler::touch::KeyDown(keymap.vk))key(snapshot,keymap.scan,keymap.vk);
#endif
    sync_touch_context(state);
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    const auto& runtime=app->state.netplay_runtime;
    const bool sample_touch=!app->multiplayer_active()||runtime.Playback()||runtime.Spectator()||
        (app->state.pending_screen==app->value.screen&&runtime.CanCapture()&&
         !runtime.HasLocalCapture(runtime.NextFrame()));
    // Retrying an already-captured frame must not consume another Bomb/Esc
    // pulse or overwrite a pending physical sample during historical recovery.
    if(sample_touch){
#endif
    const auto sample=gestures.sample(state,SDL_GetTicks(),snapshot.virtual_keys[16],snapshot.virtual_keys[37]||snapshot.virtual_keys[38]||snapshot.virtual_keys[39]||snapshot.virtual_keys[40]);
    for(const auto& k:keyboard_map)if(sample.keys[k.vk]||(k.vk>=160&&k.vk<=165&&sample.keys[16+(k.vk-160)/2]))key(snapshot,k.scan,k.vk);
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    auto& analog=app->state.multiplayer_local_analog;analog={};
    const bool multiplayer_mode=app->state.multiplayer_session.configured&&app->state.netplay_runtime.Configured();
    if(multiplayer_mode){
        if(!app->state.netplay_runtime.Playback()&&!app->state.netplay_runtime.Spectator()){
            analog.touchBomb=sample.keys[88];
            analog.touchUsed=sample.motion!=0||sample.keys[88]||sample.keys[90]||sample.keys[16];
            if(sample.motion){
                if(gestures.mode==3){
                    analog.kind=multiplayer::InputLanes::LocalAnalogSample::Kind::Joystick;
                    analog.x=gestures.stick_x;analog.y=gestures.stick_y;
                }else{
                    analog.kind=multiplayer::InputLanes::LocalAnalogSample::Kind::DirectTarget;
                    analog.x=sample.x;analog.y=sample.y;analog.unlimited=sample.motion==2;
                }
            }
        }
    }else if(app->world)app->world->motion.target(sample.motion,sample.x,sample.y);
#else
    if(app->world)app->world->motion.target(sample.motion,sample.x,sample.y);
#endif
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    }
#endif
#ifdef TH_ENABLE_THPRAC
    ThpracUi::update_input(*app);
    if(app->state.practice.enabled&&!app->state.practice.replay&&app->world&&app->world->actors.session&&!ThpracUi::captures_game_input()){
        auto filtered=snapshot;
        app->state.practice.input.apply(filtered.virtual_keys);
        // Input filters run after physical and touch input have merged, before
        // either legacy VK or DirectInput scan-code mapping reads the snapshot.
        if(filtered.virtual_keys[160]||filtered.virtual_keys[161])filtered.virtual_keys[16]=128;
        else filtered.virtual_keys[16]=0;
        for(const int vk:{27,67,88,90,82,160,161})snapshot.virtual_keys[vk]=filtered.virtual_keys[vk];
        snapshot.virtual_keys[16]=filtered.virtual_keys[16];
        for(const auto& k:keyboard_map)if(k.vk==27||k.vk==67||k.vk==88||k.vk==90||k.vk==82||k.vk==160||k.vk==161)snapshot.scan_keys[k.scan]=filtered.virtual_keys[k.vk];
        app->state.practice.input.gui_tick();
        const auto& input=app->state.practice.input;
        if(input.disable_xkey||input.disable_zkey||input.disable_shiftkey||input.force_shiftkey||input.enable_fast_retry)app->state.practice.assisted=true;
    }
    if(ThpracUi::captures_game_input()){
        for(const int vk:{16,27,37,38,39,40,88,90,160,161})snapshot.virtual_keys[vk]=0;
        for(const auto& k:keyboard_map)if(k.vk==27||k.vk==37||k.vk==38||k.vk==39||k.vk==40||k.vk==88||k.vk==90||k.vk==160||k.vk==161)snapshot.scan_keys[k.scan]=0;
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
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
EXPORT("sdl_room_preview") u32 sdl_room_preview(Application* app){
    if(!app||app->stopped||app->world||app->state.multiplayer_session.configured)return 0;
    sdl_keys_clear();app->room_preview=true;return 1;
}
EXPORT("sdl_room_preview_ready") u32 sdl_room_preview_ready(Application* app){
    return app&&app->room_preview&&!app->stopped&&!app->error&&app->value.screen==4&&
        app->title&&!app->title->loading&&app->title->value?1:0;
}
#endif
EXPORT("sdl_game_open") Application* sdl_game_open(u32 chinese,u32 seed){
    sdl_keys_clear();
    gestures.begin_session();
    for(auto& k:keyboard_map)k.native=eagler::input::SdlScancodeFromName(k.sdl);
    close_controllers();SDL_InitSubSystem(SDL_INIT_GAMEPAD);int controller_count=0;auto* ids=SDL_GetGamepads(&controller_count);for(int i=0;i<controller_count;i++)add_controller(ids[i]);SDL_free(ids);
    session=std::make_unique<Session>();auto& s=*session;sdl_files_root(chinese||th10_save_language_chinese());u32 rng[]{seed,0};std::memcpy(&s.random,rng,8);std::memcpy(&s.visual,rng,8);
    s.files=files_create();if(!s.files||!files_attach(s.files,chinese?"th10c.dat":"th10.dat"))return nullptr;
    const u32 parameters[]{640,480,22,1,0,0,1,0,1,1,80,0,0,0};s.input=input_create();s.state=game_state_create(s.input,chinese);s.device=graphics_create(reinterpret_cast<const GraphicsPresentation*>(parameters),0x40);if(!s.device)return nullptr;
    s.animation=animation_engine_create(s.files,s.device,&s.random,&s.visual,&s.rate);s.fonts=fonts_create(s.device,&s.random,chinese);s.audio=audio_create(s.files);s.effects=effects_create(s.animation,&s.quitting,nullptr);
    s.app=application_create(s.files,s.input,s.state,s.animation,s.fonts,s.audio,s.effects);
#ifdef TH_ENABLE_THPRAC
    if(!s.app)return nullptr;
    if(!ThpracUi::initialize()){session.reset();return nullptr;}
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
#ifdef TH_ENABLE_THPRAC
    ThpracUi::shutdown();
#endif
    close_controllers();session.reset();}
EXPORT("sdl_key") void sdl_key(const char* code,u32 down){for(auto& k:keyboard_map)if(!std::strcmp(code,k.code)){k.hosted=down!=0;return;}}
EXPORT("sdl_keys_clear") void sdl_keys_clear(){th10_reset_browser_keyboard();eagler::input::ResetGameKeyboard();for(auto& k:keyboard_map)k.hosted=false;if(session&&session->app){std::memset(&session->app->input.snapshot,0,sizeof(session->app->input.snapshot));session->app->state.practice.input.reset();}cancel();gestures.reset();}
EXPORT("sdl_touch") void sdl_touch(u32 type,i32 id,float x,float y){
#ifdef EAGLER_WEB_ROOM_HUD
    if(eagler::overlay::HandleBrowserRoomTouch(type,id,x,y))return;
#endif
    touch(type,id,x,y);
}
EXPORT("sdl_touch_cancel") void sdl_touch_cancel(){cancel();
#ifdef EAGLER_WEB_ROOM_HUD
    eagler::overlay::CancelBrowserRoomTouch();
#endif
#ifdef TH_ENABLE_THPRAC
    ThpracUi::cancel_pointer();
#endif
}
#ifdef TH_ENABLE_THPRAC
EXPORT("sdl_thprac_mouse") void sdl_thprac_mouse(u32 type,float x,float y){ThpracUi::mouse(int(type),x,y);}
EXPORT("practice_enable") void practice_enable(Application* app,bool enabled){
    if(!app||(app->world&&app->world->actors.session))return;auto& p=app->state.practice;p.enabled=enabled;
    if(!enabled)p.menu=p.accepted=p.active=false;
}
EXPORT("practice_status") const i32* practice_status(Application* app){static i32 out[7]{};if(!app)return out;const auto& p=app->state.practice;
    out[0]=p.menu;out[1]=app->state.game.difficulty;out[2]=app->state.game.character;out[3]=p.active;out[4]=p.replay;out[5]=p.cheats;out[6]=p.assisted;return out;
}
EXPORT("practice_configure") bool practice_configure(Application* app,const double* words,u32 count,bool accept){
    if(!app||!app->state.practice.enabled||(app->world&&app->world->actors.session))return false;auto& p=app->state.practice;PracticeConfig config;
    if(!config.decode(words,count)||(accept&&!p.menu))return false;p.configured=config;
    if(accept){p.run=config;p.accepted=true;}return true;
}
EXPORT("practice_cancel") void practice_cancel(Application* app){if(!app||!app->state.practice.menu)return;auto& p=app->state.practice;p.menu=p.accepted=false;
    if(app->title&&app->title->value){app->title->value->menu.select(app->state.game.stage);app->title->value->set_screen(8,&app->engine.speed);}
}
EXPORT("practice_cheats") bool practice_cheats(Application* app,u32 mask){
    if(!app||!(app->world&&app->world->actors.session)||!app->state.practice.enabled||app->state.practice.replay||mask>127)return false;auto& p=app->state.practice;p.cheats=mask;if(mask)p.assisted=true;return true;
}
#endif
EXPORT("sdl_touch_options") void sdl_touch_options(u32 on,u32 free,float speed){gestures.enabled=on;gestures.unlimited=free;gestures.sensitivity=std::clamp(speed,1.f,3.f);if(!on)cancel();}
EXPORT("sdl_touch_gestures") void sdl_touch_gestures(u32 two,u32 taps){gestures.two_finger=two;gestures.double_tap=taps;}
EXPORT("sdl_touch_mode") void sdl_touch_mode(u32 mode){if(gestures.set_mode(static_cast<int>(mode))&&session&&session->app&&session->app->world)session->app->world->motion.target(0,0,0);}
EXPORT("sdl_touch_controls") void sdl_touch_controls(u32 shoot,u32 slow,u32 bomb,u32 escape,float x,float y){gestures.controls(shoot,slow,bomb,escape,x,y);}
EXPORT("sdl_resource_stats") const u32* sdl_resource_stats(){static u32 out[4]{};if(session&&session->files){auto& f=*session->files;out[0]=f.cache_bytes;out[1]=f.cache_hits;out[2]=f.cache_misses;out[3]=f.decoded.size();}return out;}
EXPORT("sdl_game_status") const i32* sdl_game_status(){
    static i32 result[14]{};std::fill(result+10,result+14,-1);
    if(session&&session->app){auto& a=*session->app;result[0]=a.value.screen;result[1]=a.state.game.stage;result[2]=a.error;result[3]=a.state.game.lives;result[4]=a.state.game.power;result[5]=gestures.current_context();result[6]=gestures.active();result[7]=gestures.fire;result[8]=gestures.focus;result[9]=a.input.player_profiles[0].input.raw;
        if(a.world&&a.world->actors.results){const auto& menu=*a.world->actors.results;result[10]=menu.state;result[11]=menu.menu.selected;result[12]=menu.keyboard.selected;result[13]=menu.name_length;}
    }return result;
}
}

#include "LocalReplay.inc"
