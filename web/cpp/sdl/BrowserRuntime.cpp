#include <eagler/input/BrowserGamepad.hpp>
#include <eagler/input/LauncherGamepad.hpp>
#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/input/SdlWindowInput.hpp>
#include "ApplicationState.hpp"
#include "ThpracUi.hpp"
#include <eagler/thprac/PracticePointer.hpp>
#include "../game/GameKeyboard.hpp"
#include "../../../portable/sdl/FrameCadence.hpp"
#include "../../../portable/input/TouchController.hpp"
#include <SDL3/SDL.h>
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#include <emscripten/html5.h>
#else
#define EMSCRIPTEN_KEEPALIVE
#include "../../../desktop/Host.hpp"
#endif
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <ctime>
#include <optional>
#ifdef __EMSCRIPTEN__
EM_JS(void, th17_browser_frame, (int ok,double milliseconds,unsigned ticks,int presented), { Module["onGameFrame"]?.(ok,milliseconds,ticks,presented); });
EM_JS(void, th17_browser_frame_begin, (), { Module["onGameFrameStart"]?.(); });
EM_JS(int, th17_host_has_focus, (), {
 try { return parent.document.hasFocus() && !parent.document.hidden ? 1 : 0; }
 catch (_) { return document.hasFocus() && !document.hidden ? 1 : 0; }
});
EM_JS(int, th17_browser_keyboard_owned, (), { return typeof Module.resetBrowserKeyboard === "function"; });
EM_JS(void, th17_browser_keyboard_reset, (), { Module.resetBrowserKeyboard?.(); });
#else
static bool th17_host_has_focus(){return SDL_GetKeyboardFocus()!=nullptr;}
static bool th17_browser_keyboard_owned(){return false;}
static void th17_browser_keyboard_reset(){}
#endif
namespace th17::sdl {
namespace {
double runtime_milliseconds(){
#ifdef __EMSCRIPTEN__
 return emscripten_get_now();
#else
 return double(SDL_GetTicksNS())/1e6;
#endif
}
std::unique_ptr<ApplicationState> app;
std::string last_error;
struct Key {const char* code;const char* sdl;u32 scan,vk;bool hosted=false;SDL_Scancode native=SDL_SCANCODE_UNKNOWN;};
#include "../../../portable/input/KeyboardMap.inc"
touhou::input::TouchController gestures;
eagler::thprac::PracticePointer practice_pointers;
std::optional<int> imgui_touch;
bool practice_fast=false,practice_slow=false,practice_debug=false;
double previous_period=1./60.;
// Submit the nearest 60 Hz tick, retaining signed phase error. A fixed 1 ms
// epsilon still dropped one in six presentations when RAF phase jitter crossed
// that threshold. Half a tick covers both sides of the nearest-tick boundary
// without accumulating extra simulation time or counting empty callbacks.
touhou::sdl::FrameCadence cadence{touhou::sdl::FrameCadence::interval/2.};
GameInput controls;
SDL_Joystick* controller=nullptr;
bool running=false,suspended=false,lost_focus=false,music_enabled=true;u32 render_scale=2;
u32 loop_epoch=0;
double previous_frame=-1,window_start=0;
u32 window_ticks=0;
float measured_fps=60;
// Presentation counts committed browser frames, independently of simulation
// ticks and replay acceleration. Keep recorded FPS on its existing clock.
double presentation_start=-1;u32 presentation_frames=0;float presentation_fps=60;
void reset_presentation_clock(){presentation_start=-1;presentation_frames=0;presentation_fps=60;}
void add_controller(SDL_JoystickID id){if(!eagler::input::ClaimGamepad(id)&&!controller)controller=SDL_OpenJoystick(id);}
#ifdef EAGLER_NATIVE_TOUCH
bool android_back=false;
void native_controls(){
 if(eagler::touch::SetGameState(app->progress.practice_record,false,false))th17_touch_cancel();
 if(eagler::touch::SyncControls(gestures)&&app->scene())app->scene()->battle.player->motion.touch={};
}
void native_pointer(int type,int id,float x,float y){
 native_controls();
 th17_touch(unsigned(type),id,x,y);
}
#endif
void clear_inputs(){
#ifndef __EMSCRIPTEN__
 eagler::input::Keyboard().Clear();
#endif
#ifdef EAGLER_NATIVE_TOUCH
 android_back=false;
 eagler::touch::Cancel();
#endif
 th17_browser_keyboard_reset();for(auto& key:keyboard_map)key.hosted=false;SDL_ResetKeyboard();gestures.reset();practice_pointers.reset();imgui_touch.reset();ThpracUi::reset_input();practice_fast=practice_slow=practice_debug=false;controls={};if(app){app->keyboard_state={};app->touch={};if(app->scene())app->scene()->battle.player->motion.touch={};}
}
bool queue_replay(std::shared_ptr<Replay> replay,int stage){
 if(stage==0){
  for(int i=1;i<=7;++i)if(replay->stage(i)){stage=i;break;}
 }
 ReplayStageState entry;
 if(!replay->initial_state(stage,entry))return false;
 app->selected_replay=std::move(replay);
 auto& p=app->progress;
 p.stage=p.initial_stage=stage;
 p.character=entry.run.character;
 p.animal=entry.run.animal;
 p.difficulty=entry.run.difficulty;
 p.spell_id=entry.run.spell_id;
 p.scoring.mode_flags=app->selected_replay->mode_flags()&2?0x20u:app->selected_replay->practice()?0x10u:0;
 p.demo_slot=-1;
 app->flow.pending=AppScene::ReplayStart;
 return true;
}
void initialize_controller(){
 if(controller){SDL_CloseJoystick(controller);controller=nullptr;}
 eagler::input::CloseGamepads();
#ifndef __EMSCRIPTEN__
 SDL_InitSubSystem(eagler::input::Gamepads().Enabled()?SDL_INIT_GAMEPAD:SDL_INIT_JOYSTICK);
#else
 SDL_InitSubSystem(SDL_INIT_JOYSTICK);
#endif
 int count=0;auto* ids=SDL_GetJoysticks(&count);for(int i=0;i<count;i++)add_controller(ids[i]);SDL_free(ids);
}
touhou::input::TouchState touch_state(){
 touhou::input::TouchState value;
 if(app&&app->title)value.instance=1+int(app->title->state.screen)*256+app->title->state.substate;
 if(!app||!app->scene()||!app->run_input)return value;
 if(app->pause&&app->pause->state.screen!=PauseScreen::Inactive)return value;
 if(app->progress.practice_record){value.context=3;return value;}
 auto& stage=*app->scene();
 u32 seat=0;
 auto& player=stage.battle.pilot(seat);auto& motion=player.motion;
 value.context=stage.battle.dialogue_present()?2:1;
 value.instance=app->progress.stage;value.ready=player.life.state==1&&!(app->progress.scene_flags&(4|0x70|0x4000|0x10000));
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
bool sample_and_tick(bool replay_measurement=false){
 if(!app)return false;
#ifdef EAGLER_NATIVE_TOUCH
 native_controls();
#endif
 SDL_Event event;while(SDL_PollEvent(&event)){
#ifndef __EMSCRIPTEN__
  if(!eagler::input::IsGameWindowEvent(event)||desktop::event(event))continue;
  eagler::input::Keyboard().Handle(event);
  eagler::input::Gamepads().Handle(event);
#endif
#ifdef EAGLER_NATIVE_TOUCH
  if(eagler::touch::ProcessEvent(event,native_pointer))continue;
  if(event.type==SDL_EVENT_FINGER_CANCELED||event.type==SDL_EVENT_WINDOW_PIXEL_SIZE_CHANGED){
   eagler::touch::Cancel();th17_touch_cancel();continue;
  }
  if(event.type==SDL_EVENT_KEY_DOWN&&event.key.key==SDLK_AC_BACK&&!event.key.repeat){android_back=true;continue;}
#endif
  ThpracUi::process_event(event,float(render_scale));
  if(event.type==SDL_EVENT_WINDOW_FOCUS_LOST){clear_inputs();lost_focus=!th17_host_has_focus();}
  else if(event.type==SDL_EVENT_JOYSTICK_ADDED)add_controller(event.jdevice.which);
  else if(event.type==SDL_EVENT_JOYSTICK_REMOVED&&controller&&SDL_GetJoystickID(controller)==event.jdevice.which){SDL_CloseJoystick(controller);controller=nullptr;int count=0;auto* ids=SDL_GetJoysticks(&count);for(int i=0;i<count;i++)add_controller(ids[i]);SDL_free(ids);}
 }
 if(replay_measurement){
  lost_focus=false;
  return app->step(0,0,0,60,false);
 }
 bool keys[256]{};const auto* physical=eagler::input::GameplayKeys(th17_browser_keyboard_owned());
 for(const auto& key:keyboard_map)if(key.hosted||(physical&&key.native!=SDL_SCANCODE_UNKNOWN&&physical[key.native])){if(key.vk<256)keys[key.vk]=true;if(key.vk>=160&&key.vk<=165)keys[16+(key.vk-160)/2]=true;if(key.scan==28||key.scan==156)keys[13]=true;}
 const int mappedPad=eagler::input::GameplayPad(eagler::input::BrowserGamepadState());eagler::input::ApplyGamepadVirtualKeys(keys,mappedPad);
#ifdef EAGLER_NATIVE_TOUCH
 native_controls();
 keys[27]|=android_back;android_back=false;
 for(int key=1;key<256;++key)keys[key]|=eagler::touch::KeyDown(key);
#endif
 app->keyboard_state.format=2;for(u32 i=0;i<256;i++)app->keyboard_state.keys[i]=keys[i]?128:0;
 const auto sample=gestures.sample(touch_state(),SDL_GetTicks(),keys[16],keys[37]||keys[38]||keys[39]||keys[40]);
 for(u32 i=0;i<256;i++)keys[i]=keys[i]||sample.keys[i];app->touch={sample.motion,sample.x,sample.y};
 u32 buttons=0;
 const u32 controller_keys=mappedPad<0?sample_controller(buttons):0;
 ThpracUi::update_input(*app,keys);
 practice_fast=keys[85];practice_slow=keys[16];practice_debug=keys[32];
 u32 held=keyboard_keys(keys)|controller_keys;
 if(app->can_use_practice_tools()){
  std::array<u8,256> virtual_keys{};
  for(u32 i=0;i<256;++i)virtual_keys[i]=keys[i]?0x80:0;
  if(held&1)virtual_keys[90]=0x80;
  if(held&2)virtual_keys[88]=0x80;
  if(held&8)virtual_keys[160]=0x80;
  app->practice.input.apply(virtual_keys.data());
  virtual_keys[16]=virtual_keys[160]|virtual_keys[161];
  for(u32 i=0;i<256;++i)keys[i]=(virtual_keys[i]&0x80)!=0;
  held=keyboard_keys(keys)|(controller_keys&~0xbu);
 }
 if(ThpracUi::captures_game_input(*app)){held=buttons=0;app->touch={};}
#ifdef EAGLER_NATIVE_TOUCH
 if(eagler::touch::CapturesInput()){held=buttons=0;app->keyboard_state={};app->touch={};}
#endif
 controls.update(held);app->controller_buttons=buttons;
 const bool focus=lost_focus;lost_focus=false;
 const bool ok=app->step(controls.held,controls.pressed,controls.repeated,measured_fps,focus);
 const double now=double(SDL_GetTicksNS())/1e9;if(!window_start)window_start=now;
 if(ok){window_ticks++;const double duration=now-window_start;if(duration>=1){measured_fps=float(window_ticks/duration);window_ticks=0;window_start=now;}}
 return ok;
}
}
}
extern "C" {
EMSCRIPTEN_KEEPALIVE int th17_initialize(){using namespace th17::sdl;if(running)return 1;clear_inputs();if(controller){SDL_CloseJoystick(controller);controller=nullptr;}ThpracUi::shutdown();app.reset();app=std::make_unique<ApplicationState>();app->graphics.render_scale=render_scale;app->audio_device.music_enabled=music_enabled;if(!app->initialize(true)||!ThpracUi::initialize(*app)){last_error=app->failure;app.reset();return 0;}reset_presentation_clock();for(auto& key:keyboard_map)key.native=SDL_GetScancodeFromName(key.sdl);initialize_controller();window_start=0;window_ticks=0;measured_fps=60;return 1;}
EMSCRIPTEN_KEEPALIVE void th17_always_hitbox(unsigned enabled){th17::presentation::always_hitbox=enabled!=0;}
EMSCRIPTEN_KEEPALIVE void th17_render_scale(unsigned scale){if(!th17::sdl::running)th17::sdl::render_scale=scale>=2?2:1;}
EMSCRIPTEN_KEEPALIVE const char* th17_error(){using namespace th17::sdl;return app?app->failure.c_str():last_error.c_str();}
EMSCRIPTEN_KEEPALIVE unsigned th17_phase(){
 using namespace th17::sdl;
 return !app?4:app->exiting?4:app->title?0:app->ending?3:app->pause&&app->pause->state.screen!=th17::PauseScreen::Inactive?2:1;
}
EMSCRIPTEN_KEEPALIVE unsigned th17_frame(){using namespace th17::sdl;return app?app->frames:0;}
EMSCRIPTEN_KEEPALIVE int th17_save_scores(){using namespace th17::sdl;return !app||app->save_settings();}
EMSCRIPTEN_KEEPALIVE int th17_save_replay(unsigned slot,const char* name){using namespace th17::sdl;if(!app||!name||std::strlen(name)>8||slot>=25)return 0;std::array<char,9> text{};std::memcpy(text.data(),name,std::strlen(name));return app->prepare_live_replay(false)&&app->save_slot(slot,text);}
EMSCRIPTEN_KEEPALIVE int th17_validate_file(unsigned kind,const unsigned char* data,unsigned size){if(kind==0){th17::ScoreFile file;return file.open(data,size);}if(kind==1){th17::Replay file;return file.open(data,size);}if(kind==2){th17::GameConfig file;return file.open(data,size);}return 0;}
EMSCRIPTEN_KEEPALIVE void th17_key(unsigned scan,unsigned down){for(auto& key:th17::sdl::keyboard_map)if(key.scan==scan)key.hosted=down!=0;}
EMSCRIPTEN_KEEPALIVE void th17_keys_clear(){th17::sdl::clear_inputs();}
EMSCRIPTEN_KEEPALIVE void th17_music_enabled(unsigned enabled){using namespace th17::sdl;music_enabled=enabled!=0;if(app){app->audio_device.music_enabled=music_enabled;app->audio_device.refresh_volume();}}
#ifdef EAGLER_NATIVE_TOUCH
void th17_set_native_volume(int music,int effects,bool committed){
 using namespace th17::sdl;
 if(!app)return;
 if(committed){app->volumes.music_volume=music;app->volumes.sound_volume=effects;}
 app->audio_device.set_volumes(music,effects);
}
#endif
EMSCRIPTEN_KEEPALIVE const unsigned* th17_audio_statistics(){using namespace th17::sdl;return app?app->audio_device.statistics():nullptr;}
EMSCRIPTEN_KEEPALIVE void th17_audio_close(){using namespace th17::sdl;if(app)app->audio_device.close();}
EMSCRIPTEN_KEEPALIVE void th17_loop_stop(){using namespace th17::sdl;running=false;++loop_epoch;previous_frame=-1;cadence.reset();clear_inputs();window_start=0;window_ticks=0;reset_presentation_clock();if(app)app->audio_device.suspend(true);}
EMSCRIPTEN_KEEPALIVE void th17_loop_pause(unsigned enabled){using namespace th17::sdl;suspended=enabled!=0;previous_frame=-1;cadence.reset();clear_inputs();window_start=0;window_ticks=0;reset_presentation_clock();if(app){app->performance.rebase(double(SDL_GetTicksNS())/1e9);app->audio_device.suspend(suspended);}}
EMSCRIPTEN_KEEPALIVE void th17_loop_start(){
 using namespace th17::sdl;if(running||!app||!app->initialized)return;running=true;suspended=false;previous_frame=-1;cadence.reset();clear_inputs();window_start=0;window_ticks=0;reset_presentation_clock();app->audio_device.suspend(false);
#ifdef __EMSCRIPTEN__
 emscripten_request_animation_frame_loop([](double time,void* epoch)->EM_BOOL{
  if(!running||uintptr_t(epoch)!=loop_epoch)return EM_FALSE;const double begin=runtime_milliseconds(),delta=previous_frame<0?0:(time-previous_frame)/1000.;previous_frame=time;
  if(suspended){cadence.reset();return EM_TRUE;}if(presentation_start<0)presentation_start=time;const double period=app->practice.enabled&&app->scene()?app->practice.speed.interval(app->progress.practice_record,practice_fast,practice_slow,practice_debug):touhou::sdl::FrameCadence::interval;
  if(period!=previous_period){cadence.reset();previous_period=period;}
  if(app->display)app->display->presentation_fps=presentation_fps;
  const auto ticks=cadence.advance(delta,period);bool ok=true;app->graphics.backend.defer=true;
  bool work=ticks!=0;
  if(work)th17_browser_frame_begin();unsigned completed=0;double predicted_tick=0;
  // RAF's timestamp and emscripten_get_now share the performance clock. Work
  // already done before this callback has consumed part of this refresh.
  const double deadline=begin+std::max(0.,1000./60.-std::max(0.,begin-time));
  for(unsigned i=0;i<ticks&&ok;i++){
   const double tick_begin=runtime_milliseconds();
   ok=sample_and_tick();
   ++completed;
   const double tick_end=runtime_milliseconds();predicted_tick=std::max(predicted_tick,tick_end-tick_begin);if(app->exiting)break;
   // Check whether the NEXT complete update/draw fits, rather than noticing
   // an overrun only after it happened. Keep unexecuted ticks as short debt.
   if(i+1<ticks&&tick_end+predicted_tick>=deadline){cadence.debt=std::min(.1,cadence.debt+(ticks-i-1)*period);break;}
  }
  if(ok&&completed)ok=ThpracUi::render(*app);
  const bool presented=app->graphics.backend.commit();app->graphics.backend.defer=false;app->audio_device.pump();
  if(ok&&presented)++presentation_frames;const double elapsed=time-presentation_start;if(elapsed>=1000){presentation_fps=float(presentation_frames*1000./elapsed);presentation_start=time;presentation_frames=0;}
  if(work||presented||elapsed>=1000)th17_browser_frame(ok?1:0,runtime_milliseconds()-begin,completed,presented);
  if(!ok||app->exiting)running=false;return running?EM_TRUE:EM_FALSE;
 },reinterpret_cast<void*>(uintptr_t(++loop_epoch)));
#endif
}
EMSCRIPTEN_KEEPALIVE void th17_touch(unsigned type,int id,float x,float y){
 using namespace th17::sdl;
 if(type>2||!std::isfinite(x)||!std::isfinite(y))return;
 const float px=x*640,py=y*480;
 using Route=eagler::thprac::PracticePointer::TouchRoute;
 if(type==0&&imgui_touch==id){imgui_touch.reset();ThpracUi::cancel_pointer();}
 const auto decision=practice_pointers.route_touch(type,id,type==0&&ThpracUi::captures_pointer(px,py),
     type==0&&ThpracUi::passive_pointer(px,py),px,py);
 if(decision.route==Route::Pending)return;
 if(decision.route==Route::Tap){
  if(!imgui_touch){ThpracUi::mouse(1,decision.x,decision.y);ThpracUi::mouse(2,px,py);}
  return;
 }
 if(decision.route==Route::Ui){
  if(type==0&&!imgui_touch)imgui_touch=id;
  if(imgui_touch==id){
   ThpracUi::mouse(type==0?1:type==2?2:0,px,py);
   if(type==2)imgui_touch.reset();
  }
  return;
 }
 const auto state=touch_state();const auto now=SDL_GetTicks();
 if(decision.route==Route::BeginGame)gestures.pointer(0,id,decision.x/640,decision.y/480,now,state,false);
 gestures.pointer(type,id,x,y,now,state,false);
}
EMSCRIPTEN_KEEPALIVE void th17_thprac_mouse(int type,float x,float y){th17::sdl::ThpracUi::mouse(type,x,y);}
EMSCRIPTEN_KEEPALIVE void th17_touch_cancel(){using namespace th17::sdl;practice_pointers.reset();imgui_touch.reset();gestures.reset();ThpracUi::cancel_pointer();if(app){app->touch={};if(app->scene())app->scene()->battle.player->motion.touch={};}}
EMSCRIPTEN_KEEPALIVE void th17_touch_options(unsigned enabled,unsigned mode,float sensitivity,unsigned two_finger,unsigned double_tap){using namespace th17::sdl;gestures.enabled=enabled!=0;gestures.mode=mode<=3?int(mode):0;gestures.unlimited=mode==1;gestures.sensitivity=std::isfinite(sensitivity)?std::clamp(sensitivity,.25f,4.f):1;gestures.two_finger=two_finger!=0;gestures.double_tap=double_tap!=0;gestures.cancel();}
EMSCRIPTEN_KEEPALIVE void th17_touch_controls(unsigned enabled,unsigned fire,unsigned focus,unsigned bomb,unsigned escape){using namespace th17::sdl;gestures.enabled=enabled!=0;gestures.controls(fire!=0,focus!=0,bomb,escape,0,0);}
EMSCRIPTEN_KEEPALIVE void th17_touch_stick(float x,float y){using namespace th17::sdl;gestures.stick_x=std::isfinite(x)?std::clamp(x/32767.f,-1.f,1.f):0;gestures.stick_y=std::isfinite(y)?std::clamp(y/32767.f,-1.f,1.f):0;}
EMSCRIPTEN_KEEPALIVE int th17_open_replay(const char* name,int stage){
 using namespace th17::sdl;
 std::shared_ptr<th17::Replay> replay;
 return !running&&app&&app->title&&name&&app->files.replay(name,replay)&&replay&&queue_replay(std::move(replay),stage);
}
#if TH17_DEVELOPMENT_HARNESS
// Browser regression observations; absent from release builds.
EMSCRIPTEN_KEEPALIVE const int* th17_probe_practice_state(){using namespace th17::sdl;static std::array<int,8> v{};v.fill(0);if(app)v={app->practice.enabled,app->practice.advanced,app->practice.information,app->practice.menu,int(app->keyboard_state.keys[8]),int(app->keyboard_state.keys[9]),int(app->keyboard_state.keys[123]),int(app->keyboard_state.keys[82])};return v.data();}
EMSCRIPTEN_KEEPALIVE const int* th17_probe_transition_state(){using namespace th17::sdl;static std::array<int,8> v{};v.fill(-1);if(app&&app->scene()){const auto& s=*app->scene();const auto* p=app->run->previous_scene();v={s.battle.stage,s.controller->age.current,s.background_transition_age,p?p->background_transition_age:-1,s.controller->waiting_for_stage_clear(),p?int(p->background_flags):-1,int(s.background_flags),s.battle.hud->notice_age.current};}return v.data();}
EMSCRIPTEN_KEEPALIVE int th17_probe_finish_stage(){using namespace th17::sdl;return !running&&app&&app->scene()&&app->scene()->progression->next_stage();}
// Enter the supplied replay without menu automation. All subsequent ticks use
// the production input, audio, update, draw and RAF presentation paths.

EMSCRIPTEN_KEEPALIVE const int* th17_probe_complete_world(){using namespace th17::sdl;static std::array<int,24> v{};v.fill(0);if(app&&app->scene()){auto& s=*app->scene();auto& b=s.battle;v={s.controller->counters[0],b.player->motion.position_fixed.x,b.player->motion.position_fixed.y,b.player->life.state,b.session.extra_lives,b.session.life_pieces,b.session.bombs,b.session.bomb_pieces,b.session.power,b.session.deaths,b.score.score,b.score.point_value,b.graze_total,b.enemy_world.current_chapter,int(b.enemies->count()),int(b.bullet_scene->manager.visible_count),app->environment.game_rng.seed,int(app->environment.game_rng.calls),int(app->visual.seed),int(app->visual.calls),int(s.background.drawn_instances),int(s.background.culled_instances),int(s.background.drawn_primitives),int(s.background_flags)};}return v.data();}
EMSCRIPTEN_KEEPALIVE const touhou::sdl::Statistics* th17_probe_graphics_statistics(){using namespace th17::sdl;return app?&app->graphics.backend.stats:nullptr;}
EMSCRIPTEN_KEEPALIVE int th17_probe_tick(){return !th17::sdl::running&&th17::sdl::sample_and_tick();}
// Diagnostic replay batches retain every update/draw and defer only window presentation.
EMSCRIPTEN_KEEPALIVE int th17_probe_ticks(unsigned count){using namespace th17::sdl;if(running||!app||count>120)return 0;app->graphics.backend.defer=true;bool ok=true;for(unsigned i=0;i<count&&ok;i++)ok=sample_and_tick();app->graphics.backend.commit();app->graphics.backend.defer=false;return ok;}
EMSCRIPTEN_KEEPALIVE const int* th17_probe_state(){using namespace th17::sdl;return app?app->projection():nullptr;}
EMSCRIPTEN_KEEPALIVE int th17_probe_dialogue(){return th17::sdl::touch_state().context==2;}
// On-demand development snapshot, never sampled by the production frame loop.
// Each record identifies a bank/script/layer/mode and its live instance count.
EMSCRIPTEN_KEEPALIVE const unsigned* th17_probe_animation_load(){using namespace th17::sdl;static std::vector<unsigned> result;result.assign(3,0);if(!app)return result.data();auto& registry=app->animations.registry;result[1]=registry.count();for(unsigned layer=0;layer<44;layer++)for(auto* vm:registry.layer(layer)){const unsigned bank=unsigned(app->animations.resource_id(vm->resource)),script=unsigned(vm->source_script),mode=vm->visual.draw_mode();size_t at=3;for(;at<result.size();at+=5)if(result[at]==bank&&result[at+1]==script&&result[at+2]==layer&&result[at+3]==mode)break;if(at==result.size())result.insert(result.end(),{bank,script,layer,mode,0});++result[at+4];++result[2];}result[0]=(result.size()-3)/5;return result.data();}
EMSCRIPTEN_KEEPALIVE const unsigned* th17_probe_world_state(){using namespace th17::sdl;static std::array<unsigned,16> v{};v.fill(0);if(app&&app->scene()){auto& b=app->scene()->battle;const auto& p=*b.player;v={unsigned(app->progress.stage),unsigned(app->scene()->controller->counters[0]),b.active_frame().held,th17::float_to_bits(p.motion.position.x),th17::float_to_bits(p.motion.position.y),unsigned(p.life.state),unsigned(b.score.score),unsigned(b.session.deaths),unsigned(b.session.extra_lives),unsigned(b.session.power),unsigned(b.session.bombs),app->environment.game_rng.seed,app->environment.game_rng.calls,b.enemies->count(),b.bullet_scene->manager.visible_count,app->progress.scene_flags};}return v.data();}
EMSCRIPTEN_KEEPALIVE const float* th17_probe_player_state(){using namespace th17::sdl;static std::array<float,10> value{};value.fill(0);if(app&&app->scene()){const auto& p=*app->scene()->battle.player;value={p.motion.position.x,p.motion.position.y,float(p.life.state),float(p.motion.input_frame),float(p.motion.normal_speed)/128,float(p.motion.focus_speed)/128,float(app->scene()->battle.active_frame().held),float(p.motion.touch.mode),p.motion.touch.x,p.motion.touch.y};}return value.data();}
EMSCRIPTEN_KEEPALIVE const int* th17_probe_spell_state(){using namespace th17::sdl;static std::array<int,6> value{};value.fill(0);if(app&&app->scene()){const auto& b=app->scene()->battle;const auto& c=b.spell_card->result_clock;value={int(b.spell.flags),b.spell.id,b.spell_card->active_frames,c.completed,c.encoded_time,0};}return value.data();}
EMSCRIPTEN_KEEPALIVE const int* th17_probe_hud_score(){using namespace th17::sdl;static std::array<int,6> value{};value.fill(0);if(app&&app->scene()){const auto& s=*app->scene();value={s.battle.score.score,s.battle.hud->displayed_score,s.battle.hud->score_increment,app->progress.scoring.high_score,app->progress.scoring.high_score_extra,int(app->progress.scoring.mode_flags)};}return value.data();}
EMSCRIPTEN_KEEPALIVE const int* th17_probe_pause_state(){using namespace th17::sdl;static std::array<int,7> value{};value.fill(-1);if(app&&app->pause){const auto& p=app->pause->state;value={int(p.screen),p.phase,p.menu.selected,p.menu.count,p.names.selected,p.name_length,p.age.current};}return value.data();}
#endif
}

#ifndef __EMSCRIPTEN__
namespace th17::desktop {
State state(){
    using namespace sdl;
    if(!app)return {};
    State result;
    const auto* scene=app->scene();
    result.stage=unsigned(app->progress.stage);
    result.loading=app->loading_destination!=AppScene::Uninitialized||app->loading_handle;
    result.exiting=app->exiting;
    result.completed=app->desktop_replay_finished;
    result.score=std::uint64_t(std::uint32_t(scene?scene->battle.score.score:app->selection_score.score))*10;
    if(app->selected_replay&&app->progress.practice_record&&
        (result.completed||app->selected_replay->selected_stage()==result.stage)){
        result.cursor=app->selected_replay->frame();
        if(const auto* stage=app->selected_replay->stage(result.stage))result.expected=stage->frames;
    }
    const bool paused=app->pause&&app->pause->state.screen!=PauseScreen::Inactive;
    result.active=scene&&scene->active()&&!result.loading&&!paused&&!result.completed&&
        !scene->battle.dialogue_present()&&!(app->progress.scene_flags&0x4000);
    return result;
}

bool open_replay(const char* path,unsigned stage){
    using namespace sdl;
    if(!app||!app->title||!path)return false;
    std::unique_ptr<SDL_IOStream,decltype(&SDL_CloseIO)> file(SDL_IOFromFile(path,"rb"),SDL_CloseIO);
    if(!file)return false;
    const auto size=SDL_GetIOSize(file.get());
    if(size<=0||size>64*1024*1024)return false;
    std::vector<u8> bytes(static_cast<std::size_t>(size));
    if(SDL_ReadIO(file.get(),bytes.data(),bytes.size())!=bytes.size())return false;
    auto replay=std::make_shared<Replay>();
    if(!replay->open(bytes.data(),static_cast<u32>(bytes.size())))return false;
    if(!queue_replay(std::move(replay),int(stage)))return false;
    app->desktop_replay_finished=false;
    return true;
}

bool frame(bool replay_measurement,FrameTiming* timing){
    using namespace sdl;
    if(!app)return false;
    const auto began=timing?SDL_GetTicksNS():0;
    const bool ok=sample_and_tick(replay_measurement);
    if(timing)timing->update_draw=SDL_GetTicksNS()-began;
    const auto before_present=timing?SDL_GetTicksNS():0;
    app->graphics.backend.commit();
#ifdef EAGLER_NATIVE_TOUCH
    if(!eagler::touch::Healthy())return app->fail("Touch rendering failed");
#endif
    if(timing)timing->present=SDL_GetTicksNS()-before_present;
    if(const char* error=app->graphics.backend.error();*error){
        app->failure=error;
        return false;
    }
    const auto before_audio=timing?SDL_GetTicksNS():0;
    app->audio_device.pump();
    if(timing)timing->audio=SDL_GetTicksNS()-before_audio;
    return ok;
}

bool return_to_title(){
    using namespace sdl;
    if(!app)return false;
    clear_inputs();
    app->desktop_replay_finished=false;
    if(!app->title)app->flow.pending=AppScene::Title;
    return true;
}

void shutdown(){
    using namespace sdl;
    th17_loop_stop();
    eagler::input::CloseGamepads();
    if(controller){SDL_CloseJoystick(controller);controller=nullptr;}
#ifdef EAGLER_NATIVE_TOUCH
    eagler::touch::Shutdown();
#endif
    ThpracUi::shutdown();
    app.reset();
}
}
#endif
