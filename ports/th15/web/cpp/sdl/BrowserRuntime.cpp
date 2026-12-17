#include <eagler/presentation/Extrapolation.hpp>
#include <eagler/input/BrowserGamepad.hpp>
#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/input/LauncherGamepad.hpp>
#include <eagler/input/SdlWindowInput.hpp>
#include "ApplicationState.hpp"
#include "../game/HitboxDisplay.hpp"
#include "../game/GameKeyboard.hpp"
#include "../game/BombReisen.hpp"
#include "../../../portable/sdl/FrameCadence.hpp"
#include "../../../portable/sdl/PresentationCadence.hpp"
#include "../../../portable/input/TouchController.hpp"
#include <SDL3/SDL.h>
#ifdef EAGLER_NATIVE_TOUCH
#include <eagler/input/NativeTouch.hpp>
#endif
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#include <emscripten/html5.h>
#else
#define EMSCRIPTEN_KEEPALIVE
#endif
#include "../../../desktop/Host.hpp"
#ifdef THPRAC_PORTABLE
#include "portable/sdl.hpp"
namespace THPrac::TH15 { bool practice_open(); }
#endif
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <ctime>
#ifdef __EMSCRIPTEN__
EM_JS(void, th15_browser_frame, (int ok,double milliseconds,unsigned ticks), { Module["onGameFrame"]?.(ok,milliseconds,ticks); });
EM_JS(int, th15_host_has_focus, (), {
 try { return parent.document.hasFocus() && !parent.document.hidden ? 1 : 0; }
 catch (_) { return document.hasFocus() && !document.hidden ? 1 : 0; }
});
EM_JS(int, th15_browser_keyboard_owned, (), { return typeof Module.resetBrowserKeyboard === "function"; });
EM_JS(void, th15_browser_keyboard_reset, (), { Module.resetBrowserKeyboard?.(); });
#else
void th15_browser_frame(int,double,unsigned) {}
bool th15_host_has_focus() { return SDL_GetKeyboardFocus()!=nullptr; }
bool th15_browser_keyboard_owned() { return false; }
void th15_browser_keyboard_reset(){eagler::input::Keyboard().Clear();}
#endif
namespace th15::sdl {
#ifdef __EMSCRIPTEN__
void configure_launch(){
 desktop::practice_enabled=EM_ASM_INT({return Module.eaglerOptions?.thpracEnabled ? 1 : 0;});
 desktop::practice_locale=EM_ASM_INT({
  switch(Module.eaglerOptions?.thpracLocale){
   case "zh-CN":case "chs":return 0;
   case "en-US":case "en":return 1;
   case "ja-JP":case "ja":return 2;
   default:return -1;
  }
 });
}
#endif
namespace {
#ifdef __EMSCRIPTEN__
double update_period(){
 // Bind the period as a double value, independent of the constexpr field's cv-qualification.
 return static_cast<double>(touhou::sdl::FrameCadence::interval);
}
#endif
std::unique_ptr<ApplicationState> app;
std::string last_error;
struct Key {const char* code;const char* sdl;u32 scan,vk;bool hosted=false;SDL_Scancode native=SDL_SCANCODE_UNKNOWN;};
#include "../../../portable/input/KeyboardMap.inc"
touhou::input::TouchController gestures;
touhou::sdl::FrameCadence cadence;
void reset_gestures(){
#ifdef THPRAC_PORTABLE
 if(THPrac::Sdl::enabled){
  THPrac::Sdl::touches.reset();
  THPrac::Sdl::cancel_pointer();
 }
#endif
 gestures.reset();
}
touhou::sdl::PresentationCadence presentation;bool limit_presentation_60=false;
GameInput controls;
SDL_Joystick* controller=nullptr;
bool loading_held=false,loading_preserve_keyboard=false;
bool running=false,suspended=false,lost_focus=false,music_enabled=true;u32 render_scale=1;
u32 loop_epoch=0;
#if TH15_PRESENTATION_LAB
bool lab_frozen=false;
std::array<unsigned,5> lab_reference_clock{}; // previous/current tick and original Draw serial, session
#endif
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
void clear_inputs(bool preserve_keyboard=false){
#ifdef EAGLER_NATIVE_TOUCH
 android_back=false;
#endif
 reset_gestures();
 if(!preserve_keyboard){
  th15_browser_keyboard_reset();
  for(auto& key:keyboard_map)key.hosted=false;
  controls={};
 }
#ifdef __EMSCRIPTEN__
 if(!preserve_keyboard)EM_ASM({if(Module.eaglerControls)Module.eaglerControls.thpracKeyboardBits=0;});
#endif
 SDL_ResetKeyboard();
 if(app){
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
u32 sample_controller(u32& buttons){
 buttons=0;if(!controller)return 0;
 for(int i=0;i<std::min(32,SDL_GetNumJoystickButtons(controller));i++)if(SDL_GetJoystickButton(controller,i))buttons|=1u<<i;
 u32 keys=0;constexpr u32 actions[]={1,2,8,0x100};for(u32 i=0;i<4;i++){const i32 binding=app->controller.values[i];if(binding>=0&&(buttons&(1u<<(u32(binding)&31))))keys|=actions[i];}
 const float x=SDL_GetNumJoystickAxes(controller)>0?float(SDL_GetJoystickAxis(controller,0))/32768:0,y=SDL_GetNumJoystickAxes(controller)>1?float(SDL_GetJoystickAxis(controller,1))/32768:0;
 if(x<-.5f)keys|=0x40;if(x>.5f)keys|=0x80;if(y<-.5f)keys|=0x10;if(y>.5f)keys|=0x20;
 const auto hat=SDL_GetNumJoystickHats(controller)>0?SDL_GetJoystickHat(controller,0):0;
 if(hat&SDL_HAT_UP)keys|=0x10;if(hat&SDL_HAT_DOWN)keys|=0x20;if(hat&SDL_HAT_LEFT)keys|=0x40;if(hat&SDL_HAT_RIGHT)keys|=0x80;return keys;
}
#ifdef EAGLER_NATIVE_TOUCH
void native_controls(){
 if(eagler::touch::SetGameState(app->progress.replay,false,false))reset_gestures();
 const auto native=eagler::touch::Sample();
 if(gestures.mode!=native.mode){reset_gestures();gestures.mode=native.mode;}
 gestures.enabled=native.enabled;gestures.unlimited=native.mode==1;
 gestures.sensitivity=native.sensitivity;gestures.two_finger=native.twoFinger;gestures.double_tap=native.doubleTap;
 gestures.controls(native.fire,native.focus,native.bomb,native.escape,native.joystickX,native.joystickY);
}
void native_pointer(int type,int id,float x,float y){
 native_controls();th15_touch(unsigned(type),id,x,y);
}
#endif
void process_event(const SDL_Event& event){
#ifndef __EMSCRIPTEN__
  eagler::input::Keyboard().Handle(event);
  eagler::input::Gamepads().Handle(event);
#endif
#ifdef EAGLER_NATIVE_TOUCH
  if(event.type==SDL_EVENT_WINDOW_FOCUS_LOST)eagler::touch::Cancel();
  if(eagler::touch::ProcessEvent(event,native_pointer))return;
  if(event.type==SDL_EVENT_FINGER_CANCELED||event.type==SDL_EVENT_WINDOW_PIXEL_SIZE_CHANGED){
   eagler::touch::Cancel();clear_inputs(true);return;
  }
  if(event.type==SDL_EVENT_KEY_DOWN&&event.key.key==SDLK_AC_BACK&&!event.key.repeat){android_back=true;return;}
#endif
  if(event.type==SDL_EVENT_WINDOW_FOCUS_LOST){clear_inputs();lost_focus=!th15_host_has_focus();}
  else if(event.type==SDL_EVENT_JOYSTICK_ADDED)add_controller(event.jdevice.which);
  else if(event.type==SDL_EVENT_JOYSTICK_REMOVED&&controller&&SDL_GetJoystickID(controller)==event.jdevice.which){SDL_CloseJoystick(controller);controller=nullptr;int count=0;auto* ids=SDL_GetJoysticks(&count);for(int i=0;i<count;i++)add_controller(ids[i]);SDL_free(ids);}
}
void poll_events(){
 SDL_Event event;while(SDL_PollEvent(&event)){
#ifndef __EMSCRIPTEN__
  if(!eagler::input::IsGameWindowEvent(event)||desktop::event(event))continue;
#endif
  process_event(event);
 }
}
bool sample_and_tick(){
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
 for(int key=1;key<256;++key)keys[key]|=eagler::touch::KeyDown(key);
#endif
 app->keyboard_state.format=2;for(u32 i=0;i<256;i++)app->keyboard_state.keys[i]=keys[i]?128:0;
 const auto sample=gestures.sample(touch_state(),SDL_GetTicks(),keys[16],keys[37]||keys[38]||keys[39]||keys[40]);
 for(u32 i=0;i<256;i++)keys[i]=keys[i]||sample.keys[i];app->touch={sample.motion,sample.x,sample.y};
 u32 buttons=0;u32 held=keyboard_keys(keys)|(mappedPad<0?sample_controller(buttons):0);
 controls.update(held);app->controller_buttons=buttons;
 app->numbered_chapter=0;for(u32 i=1;i<=9;i++)if(keys[48+i]){app->numbered_chapter=i;break;}
 const bool focus=lost_focus;lost_focus=false;
 const bool capture=
#ifdef EAGLER_NATIVE_TOUCH
  eagler::touch::CapturesInput();
#else
  false;
#endif
 const bool ok=app->step(capture?0:controls.held,capture?0:controls.pressed,capture?0:controls.repeated,measured_fps,focus);
#if TH15_PRESENTATION_LAB
 if(ok&&app->graphics.presentation.ready){lab_reference_clock[0]=lab_reference_clock[1];lab_reference_clock[2]=lab_reference_clock[3];lab_reference_clock[1]=app->frames;++lab_reference_clock[3];}
#endif
 const double now=double(SDL_GetTicksNS())/1e9;if(!window_start)window_start=now;
 if(ok){window_ticks++;const double duration=now-window_start;if(duration>=1){measured_fps=float(window_ticks/duration);window_ticks=0;window_start=now;}}
 return ok;
}
}
}
extern "C" {
EMSCRIPTEN_KEEPALIVE int th15_draw_startup(unsigned frames){using namespace th15::sdl;return app&&!running&&app->render_loading(true,frames);}
static void create_application(){
 using namespace th15::sdl;
 if(app)th15::desktop::shutdown();
#ifdef __EMSCRIPTEN__
 configure_launch();
#endif
 app=std::make_unique<ApplicationState>();
 app->graphics.render_scale=render_scale;
 app->audio_device.music_enabled=music_enabled;
}
EMSCRIPTEN_KEEPALIVE int th15_prepare_loading(){
 using namespace th15::sdl;
 if(running)return 0;
 create_application();
 if(app->prepare_loading())return 1;
 last_error=app->failure;
 th15::desktop::shutdown();
 return 0;
}
EMSCRIPTEN_KEEPALIVE int th15_initialize(){
 using namespace th15::sdl;
 if(running)return 1;
 clear_inputs();
 if(controller){SDL_CloseJoystick(controller);controller=nullptr;}
 if(!app||!app->platform_prepared||app->initialized)create_application();
 fps_drawing.owner=nullptr;fps_drawing.enabled=true;fps_drawing.run=draw_frame_rate;
 if(!app->initialize(true)||app->scheduler.add(fps_drawing,th15::FramePass::Draw,72)<0){
  last_error=app->failure.empty()?"Frame-rate draw callback registration failed":app->failure;
  th15::desktop::shutdown();
  return 0;
 }
 reset_presentation_clock();
 for(auto& key:keyboard_map)key.native=SDL_GetScancodeFromName(key.sdl);
 initialize_controller();window_start=0;window_ticks=0;measured_fps=60;
 return 1;
}
EMSCRIPTEN_KEEPALIVE void th15_limit_presentation(unsigned enabled){using namespace th15::sdl;if(limit_presentation_60==(enabled!=0))return;limit_presentation_60=enabled!=0;presentation.reset();if(app){app->graphics.presentation.enabled=!limit_presentation_60;app->graphics.presentation.reset();}}
EMSCRIPTEN_KEEPALIVE void th15_render_scale(unsigned scale){if(!th15::sdl::running)th15::sdl::render_scale=scale>=2?2:1;}
EMSCRIPTEN_KEEPALIVE const char* th15_error(){using namespace th15::sdl;return app?app->failure.c_str():last_error.c_str();}
EMSCRIPTEN_KEEPALIVE unsigned th15_phase(){using namespace th15::sdl;return !app?4:app->exiting?4:app->title?0:app->ending?3:app->pause&&app->pause->state.screen!=th15::PauseScreen::Inactive?2:1;}
EMSCRIPTEN_KEEPALIVE unsigned th15_frame(){using namespace th15::sdl;return app?app->frames:0;}
EMSCRIPTEN_KEEPALIVE int th15_save_scores(){using namespace th15::sdl;return !app||app->save_settings();}
EMSCRIPTEN_KEEPALIVE int th15_save_replay(unsigned slot,const char* name){using namespace th15::sdl;if(!app||!name||std::strlen(name)>8||slot>=99)return 0;std::array<char,9> text{};std::memcpy(text.data(),name,std::strlen(name));return app->prepare_live_replay(false)&&app->save_slot(slot,text);}
EMSCRIPTEN_KEEPALIVE int th15_validate_file(unsigned kind,const unsigned char* data,unsigned size){if(kind==0){th15::ScoreFile file;return file.open(data,size);}if(kind==1){th15::Replay file;return file.open(data,size);}if(kind==2){th15::GameConfig file;return file.open(data,size);}if(kind==3){th15::CheckpointFile file;return file.open(data,size);}return 0;}
EMSCRIPTEN_KEEPALIVE void th15_key(unsigned scan,unsigned down){for(auto& key:th15::sdl::keyboard_map)if(key.scan==scan)key.hosted=down!=0;}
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
 app->graphics.release_startup_branding();running=true;suspended=false;loading_held=loading_preserve_keyboard=false;previous_frame=-1;cadence.reset();presentation.reset();if(app)app->graphics.presentation.reset();clear_inputs();window_start=0;window_ticks=0;reset_presentation_clock();app->audio_device.suspend(false);
 #ifdef __EMSCRIPTEN__
 emscripten_request_animation_frame_loop([](double time,void* epoch)->EM_BOOL{
  if(!running||uintptr_t(epoch)!=loop_epoch)return EM_FALSE;const double begin=emscripten_get_now(),delta=previous_frame<0?0:(time-previous_frame)/1000.;previous_frame=time;
  if(suspended){cadence.reset();presentation.reset();app->graphics.presentation.reset();return EM_TRUE;}
  // Startup retains native 180 loading frames; subsequent loads wait for
  // resource completion. Neither path accumulates gameplay simulation debt.
  if(app->loading_waiting()){
   if(!loading_held){loading_preserve_keyboard=app->pending_load==2;clear_inputs(loading_preserve_keyboard);}loading_held=true;cadence.reset();presentation.reset();app->graphics.presentation.reset();
   if(!(app->loading_startup?app->advance_loading(delta):app->complete_loading())){running=false;th15_browser_frame(0,emscripten_get_now()-begin,0);return EM_FALSE;}
   app->audio_device.pump();return EM_TRUE;
  }
  if(loading_held){loading_held=false;clear_inputs(loading_preserve_keyboard);loading_preserve_keyboard=false;cadence.reset();window_start=0;window_ticks=0;measured_fps=60;reset_presentation_clock();return EM_TRUE;}
#if TH15_PRESENTATION_LAB
  // Resource readiness uses its isolated loading clock, never game/replay ticks.
  // A freeze requested during startup must not strand the loading barrier.
  if(lab_frozen){cadence.reset();return EM_TRUE;}
#endif
  const double requested=update_period();
  if(cadence.set_period(requested)){
   presentation.reset();
   app->graphics.presentation.reset();
  }
  const bool interpolate=std::abs(cadence.period-cadence.interval)<1e-12;
  if(!limit_presentation_60&&interpolate)presentation.advance(delta);else presentation.reset();app->graphics.presentation.enabled=presentation.high_refresh&&!limit_presentation_60&&interpolate;
#if TH15_PRESENTATION_LAB
  // Keep independent original Draw endpoints even on a 60Hz display; extra
  // presentation remains governed by the real cadence and the 60Hz limiter.
  app->graphics.presentation.enabled=true;
#endif
  // Refill before simulation/drawing can consume a slow frame's budget.
  app->audio_device.pump();
  const auto ticks=cadence.advance(delta);bool ok=true;app->graphics.backend.defer=true;
  unsigned completed=0;
  for(unsigned i=0;i<ticks&&ok;i++){ok=sample_and_tick();++completed;if(app->exiting||app->pending_load)break;
   // Keep every executed update/draw, but do not turn one expensive tick into
   // four consecutive full renders. Retain the short debt for the next RAF.
   if(i+1<ticks&&emscripten_get_now()-begin>=1000./60.){cadence.debt=std::min(.1,cadence.debt+(ticks-i-1)*cadence.period);break;}
  }
  if(ok&&presentation.high_refresh&&!limit_presentation_60&&interpolate&&!app->pending_load&&!app->exiting){const bool frozen=app->pause&&app->pause->state.screen!=th15::PauseScreen::Inactive;const float alpha=eagler::presentation::ExtrapolationWeight(cadence.debt/cadence.period);app->graphics.presentation.present(app->graphics.backend,alpha,frozen);}
  const bool presented=app->graphics.backend.commit();app->graphics.backend.defer=false;app->audio_device.pump();
  count_presentation(ok&&presented,time);
  if(completed||presented)th15_browser_frame(ok?1:0,emscripten_get_now()-begin,completed);if(!ok)running=false;return running?EM_TRUE:EM_FALSE;
 },reinterpret_cast<void*>(uintptr_t(++loop_epoch)));
 #endif
}
EMSCRIPTEN_KEEPALIVE void th15_touch(unsigned type,int id,float x,float y){
 using namespace th15::sdl;if(type>2||!std::isfinite(x)||!std::isfinite(y))return;
 const auto forward=[&](unsigned event,float px,float py){
  const bool flip=app && app->graphics.backend.flip_present_y;
  gestures.pointer(event,id,px,flip?1-py:py,SDL_GetTicks(),touch_state(),false);
 };
#ifdef THPRAC_PORTABLE
 THPrac::Sdl::route_touch(type,id,x,y,THPrac::Sdl::enabled && THPrac::TH15::practice_open(),forward);
#else
 forward(type,x,y);
#endif
}
EMSCRIPTEN_KEEPALIVE void th15_always_hitbox(unsigned on){th15::presentation::always_hitbox=on!=0;}
EMSCRIPTEN_KEEPALIVE void th15_touch_cancel(){using namespace th15::sdl;reset_gestures();
 if(app){app->touch={};if(app->scene())app->scene()->battle.player->motion.touch={};}}
EMSCRIPTEN_KEEPALIVE void th15_touch_options(unsigned enabled,unsigned mode,float sensitivity,unsigned two_finger,unsigned double_tap){using namespace th15::sdl;gestures.enabled=enabled!=0;gestures.mode=mode<=3?int(mode):0;gestures.unlimited=mode==1;gestures.sensitivity=std::isfinite(sensitivity)?std::clamp(sensitivity,.25f,4.f):1;gestures.two_finger=two_finger!=0;gestures.double_tap=double_tap!=0;gestures.cancel();}
EMSCRIPTEN_KEEPALIVE void th15_touch_controls(unsigned enabled,unsigned fire,unsigned focus,unsigned bomb,unsigned escape){using namespace th15::sdl;gestures.enabled=enabled!=0;gestures.controls(fire!=0,focus!=0,bomb,escape,0,0);}
EMSCRIPTEN_KEEPALIVE void th15_touch_stick(float x,float y){using namespace th15::sdl;gestures.stick_x=std::isfinite(x)?std::clamp(x/32767.f,-1.f,1.f):0;gestures.stick_y=std::isfinite(y)?std::clamp(y/32767.f,-1.f,1.f):0;}
#if TH15_DEVELOPMENT_HARNESS
// Diagnostic ownership observations; excluded from player release builds.
EMSCRIPTEN_KEEPALIVE int th15_probe_player_hit(){using namespace th15::sdl;return app&&app->scene()&&app->scene()->battle.player->life.hit();}
EMSCRIPTEN_KEEPALIVE const int* th15_probe_shield_state(){using namespace th15::sdl;static std::array<int,10> v{};v.fill(0);if(app&&app->scene()&&app->progress.character==3){auto& b=app->scene()->battle;const auto& bomb=*static_cast<th15::BombReisen*>(b.bomb.get());v={bomb.charges,b.session.bomb_state,bomb.age.current,int(bomb.barrier),int(bomb.aura),0,0,b.session.bombs,int(th15::float_to_bits(b.player->resource.header.hitbox)),b.player->life.state};if(auto* root=app->animations.registry.find(bomb.barrier))for(auto* child:app->animations.registry.children(*root)){v[5]+=child->source_script==11;v[6]+=child->source_script==12;}}return v.data();}
EMSCRIPTEN_KEEPALIVE int th15_probe_extra_run(){using namespace th15::sdl;if(!app||running)return 0;app->selected_stage=7;app->progress.difficulty=4;app->progress.character=0;app->selection_player.mode_flags=0;return app->begin_run();}
EMSCRIPTEN_KEEPALIVE const float* th15_probe_background_diagnostics(){using namespace th15::sdl;static std::array<float,6> value{};if(app)value=app->graphics.presentation.background_diagnostics();return value.data();}
// Private renderer test: measure through the scene bridge, never a published ABI.
EMSCRIPTEN_KEEPALIVE int th15_probe_dialogue_extent(const char* text,int font){using namespace th15::sdl;return app&&app->scene()&&text?app->scene()->dialogue_host.text_extent(text,font):-1;}
EMSCRIPTEN_KEEPALIVE int th15_probe_dialogue_request(int script){using namespace th15::sdl;return app&&app->scene()&&app->scene()->messages.request(script);}
EMSCRIPTEN_KEEPALIVE int th15_probe_dialogue_advance(){using namespace th15::sdl;if(!app||!app->scene())return -1;auto& messages=app->scene()->messages;if(!messages.dialogue)return 0;messages.dialogue->state.clock.set(100000);if(messages.dialogue->state.wait.current>0)messages.dialogue->state.wait.set(1);if(!messages.update({1,0,0,0,0,app->progress.stage}))return -1;return messages.active()?1:0;}
#if TH15_PRESENTATION_LAB
EMSCRIPTEN_KEEPALIVE int th15_lab_freeze(){using namespace th15::sdl;if(!app)return 0;lab_frozen=true;cadence.reset();return 1;}
EMSCRIPTEN_KEEPALIVE int th15_lab_resume(){using namespace th15::sdl;if(!app||!lab_frozen)return 0;lab_frozen=false;previous_frame=-1;cadence.reset();window_start=0;window_ticks=0;return 1;}
// Receipts: 1 complete tick, 2 loading, 3 finished, 0 error. Never bare Calculation.
EMSCRIPTEN_KEEPALIVE int th15_lab_tick(){using namespace th15::sdl;if(!app||!lab_frozen)return 0;if(app->exiting)return 3;if(app->loading_waiting()){if(!app->loading_startup&&app->pending_load&&!app->complete_loading())return 0;return 2;}app->graphics.presentation.enabled=true;const auto before=app->frames;if(!sample_and_tick())return 0;app->audio_device.pump();return app->frames==before+1?1:0;}
EMSCRIPTEN_KEEPALIVE int th15_lab_draw(float alpha){using namespace th15::sdl;if(!app||!lab_frozen||!std::isfinite(alpha)||alpha<0||alpha>2)return 0;return app->graphics.presentation.present(app->graphics.backend,alpha,app->pause&&app->pause->state.screen!=th15::PauseScreen::Inactive);}
EMSCRIPTEN_KEEPALIVE const unsigned* th15_lab_reference_clock(){return th15::sdl::lab_reference_clock.data();}
EMSCRIPTEN_KEEPALIVE int th15_lab_world_frozen(){using namespace th15::sdl;return app&&app->pause&&app->pause->state.screen!=th15::PauseScreen::Inactive;}
#endif
EMSCRIPTEN_KEEPALIVE const touhou::sdl::Statistics* th15_probe_graphics_statistics(){using namespace th15::sdl;return app?&app->graphics.backend.stats:nullptr;}
// Read-only Replay clocks and stage lengths for common's per-tick verifier.
EMSCRIPTEN_KEEPALIVE const int* th15_probe_replay_state(){using namespace th15::sdl;static std::array<int,24> v{};v.fill(0);if(app&&app->replay){const auto* file=app->replay->replay_file();auto* playback=app->replay->replay();if(file&&playback){v[0]=1;v[1]=int(file->frame());v[2]=playback->frame_clock();v[3]=playback->fps;v[4]=playback->finished;v[5]=int(file->stage_count());v[6]=int(playback->input.held);v[7]=int(playback->input.pressed);v[8]=int(playback->input.released);v[9]=int(playback->input.repeated);for(unsigned i=1;i<8;i++)if(const auto* stage=file->stage(i))v[16+i]=int(stage->frames);}}return v.data();}
EMSCRIPTEN_KEEPALIVE int th15_probe_complete_stage(){using namespace th15::sdl;return app&&app->complete_stage();}
EMSCRIPTEN_KEEPALIVE void th15_probe_protection(unsigned frames){using namespace th15::sdl;if(app&&app->scene())app->scene()->battle.player->life.invulnerability.set(int(frames));}
EMSCRIPTEN_KEEPALIVE const unsigned* th15_probe_checkpoint_digest(){using namespace th15::sdl;static std::array<unsigned,9> values{};values.fill(0);if(app&&app->scene()){th15::CheckpointFile file;if(app->scene()->checkpoint.prepare_file(file,0,0)){for(unsigned i=0;i<9;i++){unsigned hash=2166136261u;for(auto byte:file.sections[i])hash=(hash^byte)*16777619u;values[i]=hash;}}}return values.data();}
EMSCRIPTEN_KEEPALIVE const unsigned char* th15_probe_pixels(){using namespace th15::sdl;if(!app)return nullptr;app->graphics.backend.read(GraphicsDevice::screen);return app->graphics.pixels(GraphicsDevice::screen)->pixels.data();}
EMSCRIPTEN_KEEPALIVE void th15_probe_presentation_offset(float x,float y){using namespace th15::sdl;if(app&&!running)app->views.view(th15::DrawCamera::Playfield).offset={x,y};}
EMSCRIPTEN_KEEPALIVE void th15_probe_presentation_fault(unsigned enabled){using namespace th15::sdl;if(app)app->graphics.presentation.negative_control=enabled!=0;}
EMSCRIPTEN_KEEPALIVE const float* th15_probe_presentation_reference(){using namespace th15::sdl;static std::array<float,5> value{};if(app&&app->scene())value=app->graphics.presentation.reference(uintptr_t(&app->scene()->battle.player->visuals.root));return value.data();}
EMSCRIPTEN_KEEPALIVE int th15_probe_presentation_draw(float alpha){using namespace th15::sdl;if(running||!app)return 0;return app->graphics.presentation.present(app->graphics.backend,alpha,app->pause&&app->pause->state.screen!=th15::PauseScreen::Inactive);}
EMSCRIPTEN_KEEPALIVE void th15_probe_presentation_enable(unsigned enabled){using namespace th15::sdl;if(app){app->graphics.presentation.enabled=enabled!=0;app->graphics.presentation.reset();}}
EMSCRIPTEN_KEEPALIVE const float* th15_probe_presentation_sample(){using namespace th15::sdl;static std::array<float,3> value{};if(app)value={app->graphics.presentation.last_alpha,app->graphics.presentation.last_x,float(app->graphics.presentation.sampled)};return value.data();}
EMSCRIPTEN_KEEPALIVE unsigned th15_probe_loading_remaining(){using namespace th15::sdl;return app&&app->loading_startup?unsigned((180-app->loading_frames)*1000/60):0;}
EMSCRIPTEN_KEEPALIVE unsigned th15_probe_loading_pending(){using namespace th15::sdl;return app?app->pending_load:0;}
EMSCRIPTEN_KEEPALIVE int th15_probe_tick(){return !th15::sdl::running&&th15::sdl::sample_and_tick();}
// Diagnostic replay batches retain every update/draw and defer only window presentation.
EMSCRIPTEN_KEEPALIVE int th15_probe_ticks(unsigned count){using namespace th15::sdl;if(running||!app||count>120)return 0;app->graphics.backend.defer=true;bool ok=true;for(unsigned i=0;i<count&&ok;i++)ok=sample_and_tick();app->graphics.backend.commit();app->graphics.backend.defer=false;return ok;}
EMSCRIPTEN_KEEPALIVE const int* th15_probe_state(){using namespace th15::sdl;return app?app->projection():nullptr;}
EMSCRIPTEN_KEEPALIVE const unsigned* th15_probe_world_state(){using namespace th15::sdl;static std::array<unsigned,16> v{};v.fill(0);if(app&&app->scene()){auto& b=app->scene()->battle;const auto& p=*b.player;v={unsigned(app->progress.stage),unsigned(app->progress.stage_frame),b.active_frame().held,th15::float_to_bits(p.motion.position.x),th15::float_to_bits(p.motion.position.y),unsigned(p.life.state),unsigned(b.score.score),unsigned(b.session.deaths),unsigned(b.session.extra_lives),unsigned(b.session.power),unsigned(b.session.bombs),app->environment.game_rng.seed,app->environment.game_rng.calls,b.enemies->count(),b.bullet_scene->manager.visible_count,app->progress.scene_flags};}return v.data();}
EMSCRIPTEN_KEEPALIVE const float* th15_probe_player_state(){using namespace th15::sdl;static std::array<float,10> value{};value.fill(0);if(app&&app->scene()){const auto& p=*app->scene()->battle.player;value={p.motion.position.x,p.motion.position.y,float(p.life.state),float(p.motion.input_frame),float(p.motion.normal_speed)/128,float(p.motion.focus_speed)/128,float(app->scene()->battle.active_frame().held),float(p.motion.touch.mode),p.motion.touch.x,p.motion.touch.y};}return value.data();}
EMSCRIPTEN_KEEPALIVE const int* th15_probe_spell_state(){using namespace th15::sdl;static std::array<int,6> value{};value.fill(0);if(app&&app->scene()){const auto& b=app->scene()->battle;const auto& c=b.spell_card.clock;value={int(b.spell.flags),b.spell_card.identifier,b.spell_card.active_frames,c.completed_frames,c.encoded,c.sequence};}return value.data();}
EMSCRIPTEN_KEEPALIVE const int* th15_probe_hud_score(){using namespace th15::sdl;static std::array<int,6> value{};value.fill(0);if(app&&app->scene()){const auto& s=*app->scene();value={s.battle.score.score,s.hud.displayed_score,s.hud.score_increment,app->progress.high_score,app->progress.high_score_extra,int(s.battle.session.mode_flags)};}return value.data();}
EMSCRIPTEN_KEEPALIVE const int* th15_probe_pause_state(){using namespace th15::sdl;static std::array<int,7> value{};value.fill(-1);if(app&&app->pause){const auto& p=app->pause->state;value={int(p.screen),p.phase,p.menu.cursor,p.menu.count,p.names.cursor,p.name_length,p.age.current};}return value.data();}
#endif
}

#include "LocalReplay.inc"

#ifndef __EMSCRIPTEN__
namespace th15::desktop {
namespace {
bool interactive_frame() {
    using namespace sdl;
    return sample_and_tick();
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

}
#endif
namespace th15::desktop {
void shutdown() {
    using namespace sdl;
    th15_loop_stop();
#ifndef __EMSCRIPTEN__
    eagler::input::CloseGamepads();
#endif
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
    if(app)app->scheduler.remove(fps_drawing);
    app.reset();
}
}

#ifdef __EMSCRIPTEN__
extern "C" EMSCRIPTEN_KEEPALIVE void th15_shutdown(){th15::desktop::shutdown();}

// The shell forwards events captured outside the game canvas. Use window
// coordinates so native SDL and forwarded pointers share the viewport transform.
extern "C" EMSCRIPTEN_KEEPALIVE void th15_pointer(unsigned type,float x,float y){
 auto* window=SDL_GL_GetCurrentWindow();
 if(!window||type>2||!std::isfinite(x)||!std::isfinite(y))return;
 int width=0,height=0;
 if(!SDL_GetWindowSize(window,&width,&height))return;
 SDL_Event event{};
 if(!type){
  event.type=SDL_EVENT_MOUSE_MOTION;
  event.motion.windowID=SDL_GetWindowID(window);
  event.motion.x=x*width;event.motion.y=y*height;
 }else{
  event.type=type==1?SDL_EVENT_MOUSE_BUTTON_DOWN:SDL_EVENT_MOUSE_BUTTON_UP;
  event.button.windowID=SDL_GetWindowID(window);
  event.button.button=SDL_BUTTON_LEFT;
  event.button.down=type==1;
  event.button.x=x*width;event.button.y=y*height;
 }
 SDL_PushEvent(&event);
}
#if TH15_DEVELOPMENT_HARNESS
namespace th15::sdl {
std::unique_ptr<ApplicationState>& test_application(){return app;}
GameInput& test_input(){return controls;}
}
#endif
#endif
