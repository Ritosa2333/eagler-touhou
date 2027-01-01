#include <eagler/presentation/FrameDeadline.hpp>
#include <eagler/presentation/Extrapolation.hpp>
#include <eagler/input/BrowserGamepad.hpp>
#ifdef __EMSCRIPTEN__
#include <eagler/input/BrowserKeyTaps.hpp>
#include <eagler/input/BrowserFocus.hpp>
#endif
#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/input/LauncherGamepad.hpp>
#include <eagler/input/SdlWindowInput.hpp>
#include <eagler/input/SdlScancode.hpp>
#include "ApplicationState.hpp"
#include "../game/HitboxDisplay.hpp"
#include "ThpracUi.hpp"
#include <eagler/thprac/PracticePointer.hpp>
#include "../game/GameKeyboard.hpp"
#include "../game/BombReisen.hpp"
#include "../../../portable/sdl/FrameCadence.hpp"
#include "../../../portable/sdl/PresentationCadence.hpp"
#include "../../../portable/input/TouchController.hpp"
#include <SDL3/SDL.h>
#ifdef EAGLER_NATIVE_TOUCH
#include <eagler/input/NativeTouch.hpp>
#include <eagler/thprac/PracticeMobilePanels.hpp>
#endif
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#include <emscripten/html5.h>
#else
#include "../../../desktop/Host.hpp"
#define EMSCRIPTEN_KEEPALIVE
#endif
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <ctime>
#ifdef __EMSCRIPTEN__
EM_JS(void, th15_browser_frame, (int ok,double milliseconds,unsigned ticks,int presented), { Module["onGameFrame"]?.(ok,milliseconds,ticks,presented); });
// A new mapping can arrive without a key event. Retire the old holds and
// taps before reading keyboard_map, even when the game has no practice UI.
EM_JS(int, th15_browser_keyboard_owned, (), {
 globalThis.__eaglerKeyboardInputBridge?.active?.();
 return typeof Module.resetBrowserKeyboard === "function";
});
EM_JS(void, th15_browser_keyboard_reset, (), { Module.resetBrowserKeyboard?.(); });
#else
void th15_browser_frame(int,double,unsigned,int) {}
bool th15_host_has_focus() { return eagler::input::GameWindowHasFocus(); }
bool th15_browser_keyboard_owned() { return false; }
void th15_browser_keyboard_reset(bool focus_loss){
 eagler::input::Keyboard().Clear();
 if(focus_loss)eagler::input::ResetGameKeyboardOnFocusLoss();
 else eagler::input::ResetGameKeyboard();
}
#endif
namespace th15::sdl {
namespace {
std::unique_ptr<ApplicationState> app;
#ifdef __EMSCRIPTEN__
eagler::input::BrowserKeyTaps battle_taps;
#endif
std::string last_error;
struct Key {const char* code;const char* sdl;u32 scan,vk;bool hosted=false;SDL_Scancode native=SDL_SCANCODE_UNKNOWN;};
#include "../../../portable/input/KeyboardMap.inc"
touhou::input::TouchController gestures;
eagler::thprac::PracticePointer practice_pointers;
touhou::sdl::FrameCadence cadence;
touhou::sdl::PresentationCadence presentation;bool limit_presentation_60=false;
GameInput controls;
SDL_Joystick* controller=nullptr;
bool loading_held=false,loading_preserve_keyboard=false;
bool running=false,suspended=false,lost_focus=false,music_enabled=true;u32 render_scale=1;
u32 loop_epoch=0;
double previous_frame=-1,window_start=0;
u32 window_ticks=0;
float measured_fps=60;
// Presentation counts committed browser frames, independently of simulation
// ticks and replay acceleration. Keep recorded FPS on its existing clock.
double presentation_start=-1;u32 presentation_frames=0;float presentation_fps=60;
FrameCallback fps_drawing;
void reset_presentation_clock(){presentation_start=-1;presentation_frames=0;presentation_fps=60;}
void count_presentation(bool presented,double now){
 if(presentation_start<0)presentation_start=now;
 if(presented)++presentation_frames;
 const double elapsed=now-presentation_start;
 if(elapsed>=1000){presentation_fps=float(presentation_frames*1000./elapsed);presentation_start=now;presentation_frames=0;}
}
i32 draw_frame_rate(void*){
 if(!app||app->title||app->ending||!app->run)return 1;
 // Original 4336e0 / 40c800: draw priority 72, small ASCII font, no shadow.
 HudTextStyle style;style.font=1;style.color=presentation_fps<30?0xff5050ff:presentation_fps<40?0xffa0a0ff:0xffffffff;
 char text[32];std::snprintf(text,sizeof text,"%2.1ffps",double(presentation_fps)+.05);
 return app->captions.enqueue({{588,470,0},style,text})?1:5;
}
void add_controller(SDL_JoystickID id){if(!eagler::input::ClaimGamepad(id)&&!controller)controller=SDL_OpenJoystick(id);}
#ifdef EAGLER_NATIVE_TOUCH
bool android_back=false;
#endif
// Stage loads retain physical holds and their edge history.
void clear_inputs(bool preserve_keyboard=false,bool focus_loss=false){
#ifdef __EMSCRIPTEN__
 battle_taps.Clear();
#endif
#ifdef EAGLER_NATIVE_TOUCH
 android_back=false;
#endif
 practice_pointers.reset();gestures.reset();
 if(!preserve_keyboard){
#ifdef __EMSCRIPTEN__
  th15_browser_keyboard_reset();
#else
  th15_browser_keyboard_reset(focus_loss);
#endif
  ThpracUi::reset_input();
  for(auto& key:keyboard_map)key.hosted=false;
  controls={};
 }else ThpracUi::cancel_pointer();
#ifdef __EMSCRIPTEN__
 EM_ASM({if(Module.eaglerControls)Module.eaglerControls.thpracKeyboardBits=0;});
 SDL_ResetKeyboard();
#endif
 if(app){
  if(!preserve_keyboard)app->practice.input.reset();
  app->keyboard_state={};app->touch={};
  if(app->scene())app->scene()->battle.player->motion.touch={};
 }
}
void initialize_controller(){
 if(controller){SDL_CloseJoystick(controller);controller=nullptr;}
 eagler::input::CloseGamepads();
#ifndef __EMSCRIPTEN__
 SDL_InitSubSystem(eagler::input::Gamepads().Enabled()?SDL_INIT_GAMEPAD:SDL_INIT_JOYSTICK);
#else
 SDL_InitSubSystem(SDL_INIT_JOYSTICK);
#endif
 int count=0;auto* ids=SDL_GetJoysticks(&count);
 for(int i=0;i<count;i++)add_controller(ids[i]);
 SDL_free(ids);
}
touhou::input::TouchState touch_state(){
 touhou::input::TouchState value;if(!app||!app->scene()||!app->session)return value;
 if(app->pause&&app->pause->state.screen!=th15::PauseScreen::Inactive)return value;
 if(app->progress.replay){value.context=3;return value;}
 auto& stage=*app->scene();
 auto& player=*stage.battle.player;auto& motion=player.motion;
 value.context=stage.messages.active()?2:1;value.instance=app->progress.stage;value.ready=player.life.state==1&&!(app->progress.scene_flags&(4|0x70|0x4000|0x10000));
 value.x=motion.position.x;value.y=motion.position.y;value.fast=float(motion.normal_speed)/128;value.slow=float(motion.focus_speed)/128;
 value.min_x=-184;value.max_x=184;value.min_y=32;value.max_y=432;return value;
}
#ifdef __EMSCRIPTEN__
bool battle_keyboard_active(){
 if(!running||suspended||loading_held||!app||app->pending_load||app->exiting||
    app->title||app->ending||!app->session||ThpracUi::captures_game_input())return false;
 // The deathbomb window still accepts input even when movement is disabled.
 if(app->progress.replay||(app->pause&&app->pause->state.screen!=PauseScreen::Inactive))return false;
 const auto* driver=app->session->driver();
 auto* stage=app->scene();
 return driver&&driver->input_active()&&stage&&!stage->messages.active()&&
        !(app->progress.scene_flags&(4|0x70|0x4000|0x10000));
}
#endif
u32 sample_controller(u32& buttons){
 buttons=0;if(!controller)return 0;
 for(int i=0;i<std::min(32,SDL_GetNumJoystickButtons(controller));i++)if(SDL_GetJoystickButton(controller,i))buttons|=1u<<i;
 u32 keys=0;constexpr u32 actions[]={1,2,8,0x100};for(u32 i=0;i<4;i++){const i32 binding=app->controller.values[i];if(binding>=0&&(buttons&(1u<<(u32(binding)&31))))keys|=actions[i];}
 const float x=SDL_GetNumJoystickAxes(controller)>0?float(SDL_GetJoystickAxis(controller,0))/32768:0,y=SDL_GetNumJoystickAxes(controller)>1?float(SDL_GetJoystickAxis(controller,1))/32768:0;
 if(x<-.5f)keys|=0x40;if(x>.5f)keys|=0x80;if(y<-.5f)keys|=0x10;if(y>.5f)keys|=0x20;
 const auto hat=SDL_GetNumJoystickHats(controller)>0?SDL_GetJoystickHat(controller,0):0;
 if(hat&SDL_HAT_UP)keys|=0x10;if(hat&SDL_HAT_DOWN)keys|=0x20;if(hat&SDL_HAT_LEFT)keys|=0x40;if(hat&SDL_HAT_RIGHT)keys|=0x80;
#ifndef __EMSCRIPTEN__
 if(!eagler::input::JoystickAllowed(controller,keys||buttons)){buttons=0;return 0;}
#endif
 return keys;
}
#ifdef EAGLER_NATIVE_TOUCH
void native_controls(){
 if(eagler::touch::SetGameState(app->progress.replay,app->practice.enabled,app->practice.menu)){
  gestures.reset();practice_pointers.reset();ThpracUi::cancel_pointer();
 }
 eagler::thprac::mobile::update(eagler::touch::PracticePanelsEnabled(),eagler::touch::PracticePanelsVisible());
 const auto native=eagler::touch::Sample();
 if(gestures.mode!=native.mode){gestures.reset();gestures.mode=native.mode;}
 gestures.enabled=native.enabled;gestures.unlimited=native.mode==1;
 gestures.sensitivity=native.sensitivity;gestures.two_finger=native.twoFinger;gestures.double_tap=native.doubleTap;
 gestures.controls(native.fire,native.focus,native.bomb,native.escape,native.joystickX,native.joystickY);
}
void native_pointer(int type,int id,float x,float y){
 native_controls();th15_touch(unsigned(type),id,x,y);
}
#endif
void poll_events(){
 SDL_Event event;while(SDL_PollEvent(&event)){
#ifndef __EMSCRIPTEN__
  if(!eagler::input::IsGameWindowEvent(event)||desktop::event(event))continue;
  eagler::input::Keyboard().Handle(event);
  eagler::input::Gamepads().Handle(event);
#endif
#ifdef EAGLER_NATIVE_TOUCH
  if(event.type==SDL_EVENT_WINDOW_FOCUS_LOST)eagler::touch::Cancel();
  if(event.type==SDL_EVENT_FINGER_CANCELED){
   if(const int id=eagler::touch::CancelFinger(event.tfinger))th15_touch(3,id,0,0);
   continue;
  }
  if(eagler::touch::ProcessEvent(event,native_pointer,th15_touch_cancel))continue;
  if(event.type==SDL_EVENT_WINDOW_PIXEL_SIZE_CHANGED){
   eagler::touch::Cancel();clear_inputs(true);continue;
  }
  if(event.type==SDL_EVENT_KEY_DOWN&&event.key.key==SDLK_AC_BACK&&!event.key.repeat){android_back=true;continue;}
#endif
  ThpracUi::process_event(event,float(render_scale));
  if(event.type==SDL_EVENT_WINDOW_FOCUS_LOST){
#ifdef __EMSCRIPTEN__
   lost_focus=eagler::input::HandleBrowserFocusLoss([]{clear_inputs();});
#else
   clear_inputs(false,true);lost_focus=!th15_host_has_focus();
#endif
  }
  else if(event.type==SDL_EVENT_JOYSTICK_ADDED)add_controller(event.jdevice.which);
  else if(event.type==SDL_EVENT_JOYSTICK_REMOVED&&controller&&SDL_GetJoystickID(controller)==event.jdevice.which){SDL_CloseJoystick(controller);controller=nullptr;int count=0;auto* ids=SDL_GetJoysticks(&count);for(int i=0;i<count;i++)add_controller(ids[i]);SDL_free(ids);}
 }
}
bool sample_and_tick(){
#ifdef __EMSCRIPTEN__
 if(!battle_keyboard_active())battle_taps.Clear();
#endif
 if(!app)return false;
#ifdef EAGLER_NATIVE_TOUCH
 native_controls();
#endif
 poll_events();
 if(suspended)return true;
 bool keys[256]{};const auto* physical=eagler::input::GameplayKeys(th15_browser_keyboard_owned());
 for(const auto& key:keyboard_map)if(key.hosted||(physical&&key.native!=SDL_SCANCODE_UNKNOWN&&physical[key.native])){if(key.vk<256)keys[key.vk]=true;if(key.vk>=160&&key.vk<=165)keys[16+(key.vk-160)/2]=true;if(key.scan==28||key.scan==156)keys[13]=true;if(key.scan==14)keys[8]=true;if(key.scan==15)keys[9]=true;}
 const int mappedPad=eagler::input::GameplayPad(eagler::input::BrowserGamepadState());eagler::input::ApplyGamepadVirtualKeys(keys,mappedPad);
#ifdef EAGLER_NATIVE_TOUCH
 native_controls();keys[27]|=android_back;android_back=false;
 keys[27]|=eagler::touch::KeyDown(27);
 keys['R']|=eagler::touch::KeyDown('R');
#endif
 app->keyboard_state.format=2;for(u32 i=0;i<256;i++)app->keyboard_state.keys[i]=keys[i]?128:0;
 const auto sample=gestures.sample(touch_state(),SDL_GetTicks(),keys[16],keys[37]||keys[38]||keys[39]||keys[40]);
 for(u32 i=0;i<256;i++)keys[i]=keys[i]||sample.keys[i];app->touch={sample.motion,sample.x,sample.y};
 ThpracUi::update_input(*app,keys);
 u32 buttons=0;u32 held=keyboard_keys(keys)|(mappedPad<0?sample_controller(buttons):0);
#ifdef __EMSCRIPTEN__
 if(battle_keyboard_active()&&!(held&0x100))held|=battle_taps.Pending(emscripten_get_now());
 battle_taps.Clear();
#endif
 if(app->practice.enabled){
  // Map unified browser/touch/controller actions into the native keyboard
  // filter before calculating pressed/repeated edges. GUI sees raw inputs.
  u8 state[256]{};for(u32 i=0;i<256;i++)state[i]=keys[i]?128:0;
  constexpr std::pair<u32,u32> actions[]{{1,90},{2,88},{8,160},{0x100,27},{0x10000,81},{0x200000,82},{0x100000,68}};
  for(auto [mask,key]:actions)if(held&mask)state[key]=128;
  if(keys[16])state[160]=state[161]=128;
  app->practice.input.apply(state);
  held&=~(1u|2u|8u|0xa00u|0x100u|0x200000u);
  for(auto [mask,key]:actions)if(state[key])held|=mask;
  if(state[161])held|=8;if(state[67])held|=0xa00;if(state[17])held|=0x200;
 }
 controls.update(held);app->controller_buttons=buttons;
 app->numbered_chapter=0;for(u32 i=1;i<=9;i++)if(keys[48+i]){app->numbered_chapter=i;break;}
 const bool focus=lost_focus;lost_focus=false;
 const bool capture=ThpracUi::captures_game_input()
#ifdef EAGLER_NATIVE_TOUCH
  ||eagler::touch::CapturesInput()
#endif
  ;
 const bool ok=app->step(capture?0:controls.held,capture?0:controls.pressed,capture?0:controls.repeated,measured_fps,focus);
 if(ok)ThpracUi::render(*app);
 const double now=double(SDL_GetTicksNS())/1e9;if(!window_start)window_start=now;
 if(ok){window_ticks++;const double duration=now-window_start;if(duration>=1){measured_fps=float(window_ticks/duration);window_ticks=0;window_start=now;}}
 return ok;
}
}
}
extern "C" {
EMSCRIPTEN_KEEPALIVE int th15_draw_startup(unsigned frames){using namespace th15::sdl;return app&&!running&&app->render_loading(true,frames);}
EMSCRIPTEN_KEEPALIVE int th15_prepare_loading(){using namespace th15::sdl;if(running)return 0;ThpracUi::shutdown();if(app)app->scheduler.remove(fps_drawing);app=std::make_unique<ApplicationState>();app->graphics.render_scale=render_scale;app->audio_device.music_enabled=music_enabled;return app->prepare_loading();}
EMSCRIPTEN_KEEPALIVE int th15_initialize(){using namespace th15::sdl;if(running)return 1;clear_inputs();if(controller){SDL_CloseJoystick(controller);controller=nullptr;}if(!app||!app->platform_prepared||app->initialized){if(app)app->scheduler.remove(fps_drawing);app=std::make_unique<ApplicationState>();app->graphics.render_scale=render_scale;app->audio_device.music_enabled=music_enabled;}if(!app->initialize(true)){last_error=app->failure;app.reset();return 0;}fps_drawing.owner=nullptr;fps_drawing.enabled=true;fps_drawing.run=draw_frame_rate;if(app->scheduler.add(fps_drawing,th15::FramePass::Draw,72)<0){app->fail("Frame-rate draw callback registration failed");return 0;}reset_presentation_clock();for(auto& key:keyboard_map)key.native=eagler::input::SdlScancodeFromName(key.sdl);initialize_controller();window_start=0;window_ticks=0;measured_fps=60;return 1;}
EMSCRIPTEN_KEEPALIVE void th15_limit_presentation(unsigned enabled){using namespace th15::sdl;if(limit_presentation_60==(enabled!=0))return;limit_presentation_60=enabled!=0;presentation.reset();if(app){app->graphics.presentation.enabled=!limit_presentation_60;app->graphics.presentation.reset();}}
EMSCRIPTEN_KEEPALIVE void th15_render_scale(unsigned scale){if(!th15::sdl::running)th15::sdl::render_scale=scale>=2?2:1;}
EMSCRIPTEN_KEEPALIVE const char* th15_error(){using namespace th15::sdl;return app?app->failure.c_str():last_error.c_str();}
EMSCRIPTEN_KEEPALIVE unsigned th15_phase(){using namespace th15::sdl;return !app?4:app->exiting?4:app->title?0:app->ending?3:app->pause&&app->pause->state.screen!=th15::PauseScreen::Inactive?2:1;}
EMSCRIPTEN_KEEPALIVE unsigned th15_frame(){using namespace th15::sdl;return app?app->frames:0;}
EMSCRIPTEN_KEEPALIVE int th15_save_scores(){using namespace th15::sdl;return !app||app->save_settings();}
EMSCRIPTEN_KEEPALIVE int th15_save_replay(unsigned slot,const char* name){using namespace th15::sdl;if(!app||!name||std::strlen(name)>8||slot>=99)return 0;std::array<char,9> text{};std::memcpy(text.data(),name,std::strlen(name));return app->prepare_live_replay(false)&&app->save_slot(slot,text);}
EMSCRIPTEN_KEEPALIVE int th15_validate_file(unsigned kind,const unsigned char* data,unsigned size){if(kind==0){th15::ScoreFile file;return file.open(data,size);}if(kind==1){th15::Replay file;return file.open(data,size);}if(kind==2){th15::GameConfig file;return file.open(data,size);}if(kind==3){th15::CheckpointFile file;return file.open(data,size);}return 0;}
#ifdef __EMSCRIPTEN__
EMSCRIPTEN_KEEPALIVE void th15_browser_key(unsigned scan,unsigned down,unsigned synthetic){
 using namespace th15::sdl;
 // Only directions, Shift, Z and X can produce a deferred battle action.
 battle_taps.Set(keyboard_map,scan,down!=0,!synthetic&&battle_keyboard_active(),emscripten_get_now(),th15::keyboard_keys,0xfbu);
}
// Keep the two-argument ABI used by standalone pages and existing hosts.
EMSCRIPTEN_KEEPALIVE void th15_key(unsigned scan,unsigned down){th15_browser_key(scan,down,0);}
EMSCRIPTEN_KEEPALIVE void th15_clear_key_taps(){th15::sdl::battle_taps.Clear();}
#else
EMSCRIPTEN_KEEPALIVE void th15_key(unsigned scan,unsigned down){for(auto& key:th15::sdl::keyboard_map)if(key.scan==scan)key.hosted=down!=0;}
#endif
EMSCRIPTEN_KEEPALIVE void th15_keys_clear(){th15::sdl::clear_inputs();}
EMSCRIPTEN_KEEPALIVE void th15_music_enabled(unsigned enabled){using namespace th15::sdl;music_enabled=enabled!=0;if(app){app->audio_device.music_enabled=music_enabled;app->audio_device.refresh_volume();}}
#ifdef EAGLER_NATIVE_TOUCH
void th15_set_native_volume(int music,int effects,bool committed){
 using namespace th15::sdl;
 if(!app)return;
 if(committed){
  app->volumes.music_volume=music;
  app->volumes.sound_volume=effects;
 }
 app->audio_device.set_volumes(music,effects);
}
#endif
EMSCRIPTEN_KEEPALIVE const unsigned* th15_audio_statistics(){using namespace th15::sdl;return app?app->audio_device.statistics():nullptr;}
EMSCRIPTEN_KEEPALIVE void th15_audio_close(){using namespace th15::sdl;if(app)app->audio_device.close();}
EMSCRIPTEN_KEEPALIVE void th15_loop_stop(){using namespace th15::sdl;running=false;++loop_epoch;previous_frame=-1;cadence.reset();presentation.reset();if(app)app->graphics.presentation.reset();clear_inputs();window_start=0;window_ticks=0;reset_presentation_clock();if(app)app->audio_device.suspend(true);}
EMSCRIPTEN_KEEPALIVE void th15_loop_pause(unsigned enabled){using namespace th15::sdl;suspended=enabled!=0;previous_frame=-1;cadence.reset();presentation.reset();if(app)app->graphics.presentation.reset();clear_inputs();window_start=0;window_ticks=0;reset_presentation_clock();if(app)app->audio_device.suspend(suspended);}
EMSCRIPTEN_KEEPALIVE void th15_loop_start(){
 using namespace th15::sdl;if(running||!app||!app->initialized)return;
 // The shared shell already rendered its two-second startup animation while
 // initialization ran. Do not add another native loading hold after it.
 if(app->loading_frames>=120){app->loading_startup=false;app->loading_debt=0;}
 if(!ThpracUi::initialize(*app)){app->fail("THPrac shared font unavailable: /unifont.otf");th15_browser_frame(0,0,0,0);return;}app->graphics.release_startup_branding();running=true;suspended=false;loading_held=loading_preserve_keyboard=false;previous_frame=-1;cadence.reset();presentation.reset();if(app)app->graphics.presentation.reset();clear_inputs();window_start=0;window_ticks=0;reset_presentation_clock();app->audio_device.suspend(false);
 #ifdef __EMSCRIPTEN__
 emscripten_request_animation_frame_loop([](double time,void* epoch)->EM_BOOL{
  if(!running||uintptr_t(epoch)!=loop_epoch)return EM_FALSE;
  const double begin=emscripten_get_now();
  const double delta=eagler::presentation::SampleDisplayElapsed(time,previous_frame)/1000.;
  if(suspended){cadence.reset();presentation.reset();app->graphics.presentation.reset();return EM_TRUE;}
  // Startup retains native 180 loading frames; subsequent loads wait for
  // resource completion. Neither path accumulates gameplay simulation debt.
  if(app->loading_waiting()){
   if(!loading_held){loading_preserve_keyboard=app->pending_load==2;clear_inputs(loading_preserve_keyboard);}loading_held=true;cadence.reset();presentation.reset();app->graphics.presentation.reset();
   if(!(app->loading_startup?app->advance_loading(delta):app->complete_loading())){running=false;th15_browser_frame(0,emscripten_get_now()-begin,0,0);return EM_FALSE;}
   app->audio_device.pump();return EM_TRUE;
  }
  if(loading_held){loading_held=false;clear_inputs(loading_preserve_keyboard);loading_preserve_keyboard=false;cadence.reset();window_start=0;window_ticks=0;measured_fps=60;reset_presentation_clock();return EM_TRUE;}
  bool fast=false,slow=false,debug=false;for(const auto& key:keyboard_map)if(key.hosted){fast|=key.vk==17||key.vk==162||key.vk==163;slow|=key.vk==16||key.vk==160||key.vk==161;debug|=key.vk==32;}
  const double period=app->practice.enabled?app->practice.speed.interval(app->practice.replay,fast,slow,debug):1./60.;if(period!=cadence.period){cadence.period=period;cadence.reset();app->graphics.presentation.reset();}
  const bool interpolate=std::abs(period-1./60.)<1e-12;
  if(!limit_presentation_60&&interpolate)presentation.advance(delta);else presentation.reset();app->graphics.presentation.enabled=presentation.high_refresh&&!limit_presentation_60&&interpolate;
  // Refill before simulation/drawing can consume a slow frame's budget.
  app->audio_device.pump();
  const auto ticks=cadence.advance(delta);bool ok=true;app->graphics.backend.defer=true;
  unsigned completed=0;
  for(unsigned i=0;i<ticks&&ok;i++){ok=sample_and_tick();++completed;if(app->exiting||app->pending_load)break;
   // Only a custom practice speed can have more work after this tick.
   if(i+1<ticks&&emscripten_get_now()-begin>=1000./60.){cadence.debt=std::min(.1,cadence.debt+(ticks-i-1)*cadence.period);break;}
  }
  if(ok&&presentation.high_refresh&&!limit_presentation_60&&interpolate&&!app->pending_load&&!app->exiting){const bool frozen=app->pause&&app->pause->state.screen!=th15::PauseScreen::Inactive;const float alpha=eagler::presentation::ExtrapolationWeight(cadence.interpolation_alpha());if(app->graphics.presentation.present(app->graphics.backend,alpha,frozen))ThpracUi::render(*app);}
  const bool presented=app->graphics.backend.commit();app->graphics.backend.defer=false;app->audio_device.pump();
  count_presentation(ok&&presented,time);
  if(completed||presented)th15_browser_frame(ok?1:0,emscripten_get_now()-begin,completed,presented);if(!ok)running=false;return running?EM_TRUE:EM_FALSE;
 },reinterpret_cast<void*>(uintptr_t(++loop_epoch)));
 #endif
}
EMSCRIPTEN_KEEPALIVE void th15_touch(unsigned type,int id,float x,float y){
 using namespace th15::sdl;
 if(type==3){
  if(practice_pointers.route(1,id,false))ThpracUi::cancel_pointer();
  practice_pointers.cancel(id);gestures.cancel_pointer(id);return;
 }
 if(type>2||!std::isfinite(x)||!std::isfinite(y))return;
 const float px=x*640,py=y*480;using Route=eagler::thprac::PracticePointer::TouchRoute;
 if(type==0&&practice_pointers.route(1,id,false))ThpracUi::cancel_pointer();
 const auto decision=practice_pointers.route_touch(type,id,type==0&&ThpracUi::captures_pointer(px,py),type==0&&ThpracUi::passive_pointer(px,py),px,py);
 if(decision.route==Route::Pending)return;
 if(decision.route==Route::Tap){ThpracUi::mouse(1,decision.x,decision.y);ThpracUi::mouse(2,px,py);return;}
 if(decision.route==Route::Ui){ThpracUi::mouse(type==0?1:type==2?2:0,px,py);return;}
 const bool flip=app&&app->practice.enabled&&app->practice.flip_screen_y;const auto state=touch_state();const auto now=SDL_GetTicks();
 if(decision.route==Route::BeginGame)gestures.pointer(0,id,decision.x/640,flip?1-decision.y/480:decision.y/480,now,state,false);
 gestures.pointer(type,id,x,flip?1-y:y,now,state,false);
}
EMSCRIPTEN_KEEPALIVE void th15_thprac_mouse(int type,float x,float y){th15::sdl::ThpracUi::mouse(type,x,y);}
EMSCRIPTEN_KEEPALIVE void th15_always_hitbox(unsigned on){th15::presentation::always_hitbox=on!=0;}
EMSCRIPTEN_KEEPALIVE void th15_touch_cancel(){using namespace th15::sdl;practice_pointers.reset();gestures.reset();ThpracUi::cancel_pointer();if(app){app->touch={};if(app->scene())app->scene()->battle.player->motion.touch={};}}
EMSCRIPTEN_KEEPALIVE void th15_touch_options(unsigned enabled,unsigned mode,float sensitivity,unsigned two_finger,unsigned double_tap){using namespace th15::sdl;gestures.enabled=enabled!=0;gestures.mode=mode<=3?int(mode):0;gestures.unlimited=mode==1;gestures.sensitivity=std::isfinite(sensitivity)?std::clamp(sensitivity,.25f,4.f):1;gestures.two_finger=two_finger!=0;gestures.double_tap=double_tap!=0;gestures.cancel();}
EMSCRIPTEN_KEEPALIVE void th15_touch_controls(unsigned enabled,unsigned fire,unsigned focus,unsigned bomb,unsigned escape){using namespace th15::sdl;gestures.enabled=enabled!=0;gestures.controls(fire!=0,focus!=0,bomb,escape,0,0);}
EMSCRIPTEN_KEEPALIVE void th15_touch_stick(float x,float y){using namespace th15::sdl;gestures.stick_x=std::isfinite(x)?std::clamp(x/32767.f,-1.f,1.f):0;gestures.stick_y=std::isfinite(y)?std::clamp(y/32767.f,-1.f,1.f):0;}
}

#include "LocalReplay.inc"

#ifndef __EMSCRIPTEN__
namespace th15::desktop {
namespace {
bool interactive_frame() {
    using namespace sdl;
    const auto* keys=eagler::input::GameWindowKeyboardState();
    const double period=app->practice.enabled ? app->practice.speed.interval(app->practice.replay,
        keys && (keys[SDL_SCANCODE_LCTRL] || keys[SDL_SCANCODE_RCTRL]),
        keys && (keys[SDL_SCANCODE_LSHIFT] || keys[SDL_SCANCODE_RSHIFT]),
        keys && keys[SDL_SCANCODE_SPACE]) : 1./60.;
    // Normal play stays locked to the existing presentation pacer. Only a
    // custom thprac rate may request multiple game ticks per buffer swap.
    if (period==1./60.) {
        previous_frame=-1;
        return sample_and_tick();
    }
    const double now=SDL_GetTicksNS()/1e9;
    if (previous_frame<0 || cadence.period!=period) {
        cadence.reset();
        cadence.period=period;
        previous_frame=now-1./60.;
    }
    const auto ticks=cadence.advance(now-previous_frame);
    previous_frame=now;
    if (!ticks) poll_events();
    for (unsigned i=0;i<ticks;++i) {
        if (!sample_and_tick()) return false;
        if (app->exiting || app->pending_load || suspended) break;
        if (i+1<ticks && SDL_GetTicksNS()/1e9-now>=1./60.) {
            cadence.debt=std::min(.1,cadence.debt+(ticks-i-1)*period);
            break;
        }
    }
    return true;
}
}

bool frame(bool benchmark, FrameTiming* timing) {
    using namespace sdl;
    if (!app || app->exiting) return false;
#ifdef EAGLER_NATIVE_TOUCH
    if(suspended)return true;
    if(!eagler::touch::Healthy())return app->fail("Android touch rendering failed");
#endif
    auto& backend=app->graphics.backend;
    backend.defer=true;
    auto previous=timing?SDL_GetTicksNS():0;
    const auto measure=[&](std::uint64_t FrameTiming::*part){
        if(!timing)return;
        const auto now=SDL_GetTicksNS();
        timing->*part=now-previous;
        previous=now;
    };
    bool ok;
    if (app->loading_waiting()) {
        previous_frame=-1;
        poll_events();
        ok=app->loading_startup
            ? app->advance_loading(1./60.)
            : app->complete_loading();
    } else if (benchmark) {
        poll_events();
        ok=eagler_replay_step(0);
    } else {
        ok=interactive_frame();
    }
    measure(&FrameTiming::update_draw);
    const bool presented=backend.commit();
    measure(&FrameTiming::present);
    backend.defer=false;
    if(const char* error=backend.error();*error)return app->fail(error);
    count_presentation(ok&&presented,SDL_GetTicksNS()/1e6);
    app->audio_device.pump();
    measure(&FrameTiming::audio);
    return ok;
}

State state() {
    using namespace sdl;
    if (!app) return {};
    State result;
    const auto* scene=app->scene();
    result.stage=app->progress.stage;
    result.loading=app->loading_waiting() || app->pending_destination>=0;
    result.exiting=app->exiting;
    const bool paused=app->pause && app->pause->state.screen!=PauseScreen::Inactive;
    result.active=scene && !result.loading && !paused && !scene->messages.active() &&
        !(app->progress.scene_flags&0x4000);
    if(scene) result.score=std::uint64_t(std::uint32_t(scene->battle.score.score))*10;
    if(app->replay && app->progress.replay) {
        if(const auto* file=app->replay->replay_file()) {
            if(const auto* stage=file->stage(result.stage)) result.expected=stage->frames;
            result.cursor=file->frame();
        }
        if(const auto* playback=app->replay->replay())
            result.completed=playback->finished ||
                (paused && app->pause->state.screen==PauseScreen::Pause && app->pause->state.phase==1);
    }
    return result;
}

bool return_to_title() {
    if (!sdl::app) return false;
    sdl::clear_inputs();
    return sdl::app->save_settings() && sdl::app->begin_title(0);
}

void shutdown() {
    using namespace sdl;
    th15_loop_stop();
    eagler::input::CloseGamepads();
    if (controller) {
        SDL_CloseJoystick(controller);
        controller=nullptr;
    }
#ifdef EAGLER_NATIVE_TOUCH
#ifdef __ANDROID__
    if(app)app->graphics.backend.display_timing.SetEnabled(false);
#endif
    eagler::touch::Shutdown();
#endif
    ThpracUi::shutdown();
    if(app)app->scheduler.remove(fps_drawing);
    app.reset();
}
}
#endif
