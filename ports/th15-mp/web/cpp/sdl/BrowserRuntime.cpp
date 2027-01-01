#include <eagler/presentation/FrameDeadline.hpp>
#if defined(EAGLER_WEB_ROOM_HUD) || defined(EAGLER_NATIVE_TOUCH)
#include <eagler/overlay/RoomChat.hpp>
#endif
#include <eagler/presentation/Extrapolation.hpp>
#include "browser-gamepad-input.hpp"
#ifdef __EMSCRIPTEN__
#include <eagler/input/BrowserKeyTaps.hpp>
#include <eagler/input/BrowserFocus.hpp>
#endif
#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/input/LauncherGamepad.hpp>
#include <eagler/input/SdlWindowInput.hpp>
#include <eagler/input/SdlScancode.hpp>
#include "ApplicationState.hpp"
#if TH15_MULTIPLAYER
#include "../multiplayer/NetplayRuntime.hpp"
#include "../multiplayer/FrameFence.hpp"
#include "../multiplayer/PredictionBoundary.hpp"
#include "AppFrameState.hpp"
#include "../multiplayer/InputLanes.hpp"
#include "../multiplayer/ReplayArchive.hpp"
#include <eagler/replay/ReplaySelection.hpp>
#include "../multiplayer/SpectatorReplayStart.hpp"
#include <eagler/netplay/CooperativeMenuInput.hpp>
#include <eagler/netplay/PendingFrameSchedule.hpp>
#include <eagler/netplay/FrameBudget.hpp>
#include "../game/MultiplayerPilot.hpp"
#endif
#include "ThpracUi.hpp"
#include <eagler/thprac/PracticePointer.hpp>
#include "../game/GameKeyboard.hpp"
#include "../game/HitboxDisplay.hpp"
#include "../game/BombReisen.hpp"
#include "../../../portable/sdl/FrameCadence.hpp"
#include "../../../portable/sdl/PresentationCadence.hpp"
#include "../../../portable/sdl/VisibleFrameRate.hpp"
#include "../../../portable/input/TouchController.hpp"
#include <SDL3/SDL.h>
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#include <emscripten/html5.h>
#else
#include "../../../desktop/Host.hpp"
#include "RuntimePaths.hpp"
#include <eagler/input/NativeTouch.hpp>
#define EMSCRIPTEN_KEEPALIVE
#endif
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <ctime>
#include <optional>
#ifdef __EMSCRIPTEN__
EM_JS(void, th15_browser_frame, (int ok,double milliseconds,unsigned ticks,int presented), { Module["onGameFrame"]?.(ok,milliseconds,ticks,presented); });
// A new mapping can arrive without a key event. Retire the old holds and
// taps before reading keyboard_map, even when the game has no practice UI.
EM_JS(int, th15_browser_keyboard_owned, (), {
 globalThis.__eaglerKeyboardInputBridge?.active?.();
 return typeof Module.resetBrowserKeyboard === "function";
});
EM_JS(void, th15_browser_keyboard_reset, (), { Module.resetBrowserKeyboard?.(); });
#if TH15_MULTIPLAYER
extern "C" int th15_mp_replay_save();
EM_JS(int, th15_browser_read_only, (), {return Module.eaglerOptions?.netplaySpectator === true || Module.eaglerOptions?.replayViewer === true ? 1 : 0;});
#endif
#else
void th15_browser_frame(int,double,unsigned,int) {}
bool th15_host_has_focus(){return eagler::input::GameWindowHasFocus();}
bool th15_browser_keyboard_owned(){return false;}
void th15_browser_keyboard_reset(bool focus_loss){
 eagler::input::Keyboard().Clear();
 if(focus_loss)eagler::input::ResetGameKeyboardOnFocusLoss();
 else eagler::input::ResetGameKeyboard();
}
bool th15_browser_read_only(){return false;}
extern "C" int th15_mp_replay_save();
#endif
namespace th15::sdl {
namespace {
touhou::input::TouchController gestures;
std::unique_ptr<ApplicationState> app;
#ifdef __EMSCRIPTEN__
eagler::input::BrowserKeyTaps battle_taps;
#endif
std::string last_error;
double host_now_ms(){
#ifdef __EMSCRIPTEN__
 return emscripten_get_now();
#else
 return SDL_GetTicksNS()/1e6;
#endif
}
void reset_presentation_clock();
eagler::presentation::ExtrapolationClock extrapolation_clock;
#if TH15_MULTIPLAYER
using ReplaySelection=eagler::replay::ReplaySelection;
// "Yes" in the shared save-and-quit dialog enters phase 10. The slot
// catalog opens only after its delay; cancelling it still leaves the run.
bool pause_replay_exit(){
 return app->pause&&app->pause->state.screen==PauseScreen::Pause&&app->pause->state.phase==10;
}
void replay_notice(ReplaySelection::Notice notice,int slot){
 using Notice=ReplaySelection::Notice;
 if(notice==Notice::None)return;
#if defined(EAGLER_WEB_ROOM_HUD) || defined(EAGLER_NATIVE_TOUCH)
 if(notice==Notice::Dismiss){eagler::overlay::SetReplayOverwrite(-1);return;}
#if defined(__ANDROID__) && defined(EAGLER_NATIVE_TOUCH)
 const auto locale=eagler::touch::Locale();
#else
 constexpr int locale=-1;
#endif
 const auto font=paths::asset("unifont.otf");
 if(notice==Notice::Prompt)eagler::overlay::SetReplayOverwrite(slot,font,locale);
 else eagler::overlay::ShowReplaySaveError(slot,notice==Notice::Changed,font,locale);
#endif
}
// Both local menus keep their original row while the prompt has the input.
void filter_replay_input(ReplaySelection& selection,GameInput& input){
 int slot=-1;
 bool editing=false,visible=true;
 if(app->title&&app->title->state.screen==TitleScreen::ReplaySave){
  const auto& state=app->title->state;
  editing=state.substate==3;visible=state.age.current>=10;
  if(editing||state.substate==2)slot=state.menu.cursor;
 }else if(app->pause&&app->pause->state.screen!=PauseScreen::Inactive){
  const auto& state=app->pause->state;
  editing=state.phase==12;visible=state.age.current>=10;
  if(editing||(state.phase==11&&state.age.current>=10))slot=state.menu.cursor;
 }
 bool captured=false;
#if defined(EAGLER_WEB_ROOM_HUD) || defined(EAGLER_NATIVE_TOUCH)
 captured=eagler::overlay::RoomChatCapturesKeyboard();
#endif
#ifdef EAGLER_NATIVE_TOUCH
 captured|=eagler::touch::CapturesInput();
#endif
 const auto notice=selection.FilterWithTouch(slot,editing,input,[]{
  return eagler::replay::SdlRecording{paths::save("replay"),"th15mp_"};
 },visible,gestures,captured);
 if(notice==ReplaySelection::Notice::Prompt||notice==ReplaySelection::Notice::Changed)app->refresh_room_replays();
 replay_notice(notice,slot);
}
ReplaySelection mp_selection;
void mp_cancel_work();
multiplayer::NetplayRuntime network;multiplayer::ReplayArchive mp_replay;
GameInput mp_menu;bool mp_started=false,mp_recording=false,mp_playback=false,mp_local_results=false;
std::optional<u32> mp_exit_score;
u32 mp_score(){
 if(mp_exit_score)return *mp_exit_score;
 if(!app)return 0;
 const auto* scene=app->scene();
 if(!scene)return u32(app->selection_score.score);
 const auto& battle=scene->battle;
 const auto seat=network.Setup().local_player;
 return u32(battle.mp_enabled&&seat<battle.mp_options.seat_count?
     battle.pilots[seat]->score.score:battle.score.score);
}
Netplay::CooperativeMenuInput<u32> mp_menu_edges;
struct MpFrame {
 u32 frame=Netplay::INVALID_FRAME,stage=0,score=0;bool valid=false,captured=false,spectator=false;
 AppFrameState state;FrameEffects effects;GameInput menu;
 Netplay::CooperativeMenuInput<u32> menu_edges;
 unsigned stage_before=0,spectator_before=0;
 Netplay::SpectatorStagePublisher::Frame publication;
};
std::array<MpFrame,13> mp_frames;
u32 mp_commit_frame=0;
multiplayer::PredictionBoundary mp_boundary;
#if defined(EAGLER_WEB_ROOM_HUD) || defined(EAGLER_NATIVE_TOUCH)
u32 hud_rollback_depth=0;
#endif
u32 mp_corrections=0,mp_replayed_frames=0,mp_last_depth=0,mp_peak_depth=0;
#if TH15_PROFILE_TIMINGS
double mp_profile_capture_ms=0,mp_profile_restore_ms=0;unsigned mp_profile_captures=0;
#endif
void mp_clear_frames(){
 mp_exit_score.reset();
 mp_selection.Reset();replay_notice(ReplaySelection::Notice::Dismiss,-1);
 mp_cancel_work();extrapolation_clock.reset();reset_presentation_clock();multiplayer::FrameFence::tentative=multiplayer::FrameFence::blocked=false;for(auto& f:mp_frames){f.state.discard();f.effects.clear();f.publication={};f.valid=f.captured=false;f.frame=Netplay::INVALID_FRAME;}mp_commit_frame=0;mp_boundary.clear();}
bool mp_commit_frames(){
 const auto through=network.OutputLimit();
 while(through!=Netplay::INVALID_FRAME&&mp_commit_frame<=through){
  std::array<Netplay::FrameInput,3> actual;if(!network.ConfirmedInputs(mp_commit_frame,actual))break;
  auto& frame=mp_frames[mp_commit_frame%mp_frames.size()];if(!frame.valid||frame.frame!=mp_commit_frame){last_error="TH15 confirmed frame journal expired";return false;}
  if(!frame.effects.commit()){last_error=app->failure;return false;}
  if(mp_recording&&!mp_replay.Append(frame.frame,frame.stage,actual.data(),network.Setup().player_count,frame.score)){last_error="MP confirmed recording capacity exhausted";return false;}
  if(frame.spectator){frame.publication.inputs=actual;network.RecordSpectatorFrame(std::move(frame.publication));}
  frame.state.discard();frame.captured=frame.valid=false;++mp_commit_frame;
 }
 return true;
}
void mp_update_menu(const std::array<MultiplayerInput,3>& lanes){
 std::array<u32,3> buttons{};
 for(unsigned seat=0;seat<network.Setup().player_count;++seat)buttons[seat]=(lanes[seat].held&~0x100u)|(lanes[seat].pause?0x100u:0);
 const auto shared=mp_menu_edges.Update(buttons,network.Setup().player_count);
 mp_menu.update(shared.held);mp_menu.pressed|=shared.pressed;mp_menu.repeated|=shared.pressed;
}
eagler::replay::SdlRecording::Target mp_replay_path;std::string mp_saved_name="PLAYER";unsigned mp_stage=1;
unsigned mp_spectator_stage=0;std::string mp_spectator_error;
void clear_inputs(bool preserve_keyboard,bool focus_loss);
bool mp_write_replay(const u8* bytes,std::size_t size,int slot=-1){
 using Recording=eagler::replay::SdlRecording;
 Recording files{paths::save("replay"),"th15mp_"};
 const auto saved=slot<0?files.Save(mp_replay_path,slot,bytes,size):
                         mp_selection.Save(files,mp_replay_path,slot,bytes,size);
 if(slot>=0)gestures.cancel();
 if(slot>=0&&saved!=Recording::Result::Saved){
  replay_notice(saved==Recording::Result::Changed?ReplaySelection::Notice::Changed:ReplaySelection::Notice::Failed,slot);
  return false;
 }
#if defined(EAGLER_WEB_ROOM_HUD) || defined(EAGLER_NATIVE_TOUCH)
#if defined(__ANDROID__) && defined(EAGLER_NATIVE_TOUCH)
 const int locale=eagler::touch::Locale();
#else
 constexpr int locale=-1;
#endif
 if(saved==Recording::Result::Busy)eagler::overlay::SetRoomReplaySlotsBusy(paths::asset("unifont.otf"),mp_local_results,locale);
 else eagler::overlay::SetRoomReplaySlotsFull(saved==Recording::Result::Full,paths::asset("unifont.otf"),mp_local_results,locale);
#endif
 // A full local catalog must not end the match or prevent the peer returning.
 return saved!=Recording::Result::Failed;
}
bool mp_finish_recording(){
 if(mp_local_results)return true;
 mp_local_results=true;mp_menu={};
 if(th15_mp_replay_save())return true;
 last_error="MP final Replay save failed";return false;
}
bool mp_finish_run(){
 const bool restarting=app->exiting&&!network.ReadOnly()&&(app->pending_destination==10||app->pending_destination==11);
 if(!network.Finish(restarting,!restarting&&!network.ReadOnly())){
  if(*network.Error()){last_error=network.Error();return false;}return true;
 }
 if(!network.ReadOnly()&&pause_replay_exit()){
  // Closing the local slot menu can advance the scene past the last
  // confirmed input. Every save must describe that same recorded frame.
  mp_exit_score=mp_score();
  gestures.cancel();
 }
 if(!restarting)return network.ReadOnly()||mp_finish_recording();
 if(!th15_mp_replay_save()){last_error="MP retry Replay save failed";return false;}
 const auto seed=(network.Setup().seed+1u)&65535u;
 if(!network.BeginNextRun(seed)){last_error=network.Error();return false;}
 const auto& setup=network.Setup();
 mp_clear_frames();mp_replay.Clear();mp_replay_path.clear();mp_recording=mp_local_results=false;mp_menu={};mp_menu_edges={};
 mp_stage=setup.initial_stage();mp_spectator_stage=0;mp_spectator_error.clear();
 app->mp_options.seed=seed;app->mp_options.stage=setup.initial_stage();
 app->progress={};app->progress.character=setup.selections[0];app->progress.difficulty=setup.difficulty;
 app->selected_stage=setup.initial_stage();app->selection_player={};app->selection_player.mode_flags=0;
 app->frames=0;app->selection_score={};app->environment.game_rng={u16(seed),0,0};app->visual={u16(seed),0,0};
 app->pending_destination=-1;app->current_destination=13;app->exiting=false;
 clear_inputs(false,false);if(!app->begin_run()){last_error=app->failure;return false;}return true;
}
bool mp_apply_confirmed(const Netplay::SpectatorFramePacket& packet,bool historical){
 if(app->loading_waiting()&&!app->complete_loading()){last_error=app->failure;return false;}
 std::array<MultiplayerInput,3> lanes;
 if(!multiplayer::InputLanes::Decode(packet.inputs.data(),network.Setup().player_count,lanes)){last_error="Invalid TH15 spectator inputs";return false;}
 mp_update_menu(lanes);if(app->scene())app->scene()->battle.mp_input(lanes);
 app->audio_device.spectator_silent(historical);
 if(!app->step(mp_menu.held,mp_menu.pressed,mp_menu.repeated,60,false)){last_error=app->failure;return false;}
 return true;
}
bool mp_tick(u32 held,bool physical=true,bool forward=true){
 if(mp_local_results){
  if(!network.Pump(false)){last_error=network.Error();return false;}
  if(!network.Retired()){if(!network.Finish(false,true)&&*network.Error()){last_error=network.Error();return false;}return true;}
  if(app->exiting||!physical)return true;mp_menu.update(held);
  // The ending now belongs to this browser; fast-forward can differ per player.
  if(app->ending)app->ending->script.run.first_seen_flags=0;
  auto input=mp_menu;
  filter_replay_input(mp_selection,input);
  if(!app->step(input.held,input.pressed,input.repeated,60,false)){last_error=app->failure;return false;}return true;
 }
 if(!network.Pump(true)){last_error=network.Error();return false;}
 if(network.StagePlaybackReady()){
  const auto begin=host_now_ms();auto& playback=network.StagePlayback();
  // Reconstruction and delayed live inputs share a bounded catch-up budget.
  // Historical Play consumes one native tick per presentation.
  const bool fast_forwarding=playback.FastForwarding();
  const bool ok=playback.Step([&](const Netplay::SpectatorStageEvent& cp){
    app->audio_device.spectator_silent(true);
    mp_menu_edges={};
    return cp.schema==multiplayer::SpectatorStageState::Schema&&multiplayer::SpectatorReplayStart::Restore(*app,network.Setup(),mp_menu,cp.frame,cp.state,last_error);
   },[&](const auto& input,bool historical){return mp_apply_confirmed(input,historical||fast_forwarding);},
   [&]{return app->pending_load||host_now_ms()-begin>=4;},fast_forwarding?240:1);
  app->audio_device.spectator_silent(playback.Paused()||playback.Seeking());
  if(!ok&&last_error.empty())last_error="TH15 native spectator restoration failed";
  return ok;
 }
 // Retirement can wait for the final confirmed-input fence without an error.
 if(app->exiting||(!network.ReadOnly()&&pause_replay_exit()))return mp_finish_run();
 if(!network.CanStart())return true;
 if(forward&&network.NeedsCapture()&&!physical)return true;
 if(physical&&network.NeedsCapture()){
  Netplay::FrameInput sampled;
  if(!multiplayer::InputLanes::Capture(held,(held&0x100)!=0,app->touch.mode,app->touch.x,app->touch.y,sampled)||
     !network.Capture(network.CaptureFrame(),sampled)){last_error=network.Error();return false;}
#ifdef __EMSCRIPTEN__
  // Only commit edges on a new local sample, never on a pump or replay.
  battle_taps.Clear();
#endif
 }
 if(!network.Pump(true)||!mp_commit_frames()){if(last_error.empty())last_error=network.Error();return false;}
 if(network.HasCorrection()){
  const u32 first=network.CorrectionFrame(),end=network.NextFrame();auto& image=mp_frames[first%mp_frames.size()];
  if(!image.valid||!image.captured||image.frame!=first){last_error="TH15 native correction snapshot expired";return false;}
  app->renderer.flush();app->graphics.backend.discard();
#if TH15_PROFILE_TIMINGS
  const auto restore_begin=host_now_ms();
#endif
  if(!image.state.restore(*app)){last_error=image.state.error;return false;}
#if TH15_PROFILE_TIMINGS
  mp_profile_restore_ms+=host_now_ms()-restore_begin;
#endif
  mp_menu=image.menu;mp_menu_edges=image.menu_edges;mp_stage=image.stage_before;mp_spectator_stage=image.spectator_before;
  if(!network.Rewind(first)){last_error=network.Error();return false;}
  mp_boundary.clear();
#if defined(EAGLER_WEB_ROOM_HUD) || defined(EAGLER_NATIVE_TOUCH)
  hud_rollback_depth=std::max(hud_rollback_depth,end-first);
#endif
  ++mp_corrections;mp_last_depth=end-first;mp_peak_depth=std::max(mp_peak_depth,mp_last_depth);
  for(auto& frame:mp_frames)if(frame.frame>=first){frame.effects.clear();frame.valid=false;}
  app->graphics.presentation.reset();
 }
 // A complete 12-frame replay always has room for one fresh advance. Sampling,
 // transport and wall-clock presentation remain outside this replay loop.
 for(unsigned work=0;work<13;++work){
  const auto frame=network.NextFrame();const bool replaying=network.Correcting();
  if(!replaying&&!forward)break;
  if(mp_playback){if(frame>=mp_replay.FrameCount()){app->exiting=true;network.Finish();return true;}if(!network.FeedPlayback(frame,mp_replay.FrameAt(frame)->data(),network.Setup().player_count)){last_error=network.Error();return false;}}
  if(network.Spectator()){if(!network.Backlog())return true;if(!network.FeedSpectator(frame)){last_error=network.Error();return false;}}
  const auto decision=network.Prepare(frame);if(!decision.canAdvance)return true;
  std::array<MultiplayerInput,3> lanes;if(!multiplayer::InputLanes::Decode(decision.inputs.data(),network.Setup().player_count,lanes)){last_error="Invalid TH15 frame inputs";return false;}
  const bool tentative=network.Tentative(frame);
  if(tentative&&(mp_boundary.blocks(frame)||!AppFrameState::ready(*app)||std::any_of(lanes.begin(),lanes.end(),[](const auto& input){return input.pause;})))return true;
  auto& journal=mp_frames[frame%mp_frames.size()];
  if(journal.valid&&journal.frame!=frame){last_error="TH15 correction window exceeded retained frame journal";return false;}
  journal.frame=frame;journal.effects.clear();journal.captured=false;journal.menu=mp_menu;journal.menu_edges=mp_menu_edges;journal.stage_before=mp_stage;journal.spectator_before=mp_spectator_stage;
  if(tentative){
#if TH15_PROFILE_TIMINGS
   const auto capture_begin=host_now_ms();
#endif
   if(!journal.state.capture(*app)){last_error=journal.state.error;return false;}journal.captured=true;
#if TH15_PROFILE_TIMINGS
   mp_profile_capture_ms+=host_now_ms()-capture_begin;++mp_profile_captures;
#endif
  }
  const auto spectator_menu_before=mp_menu;mp_update_menu(lanes);
  if(!mp_recording&&!mp_playback&&!network.Spectator()){if(!mp_replay.Begin(network.Setup(),std::uint64_t(std::time(nullptr)))){last_error="MP recording initialization failed";return false;}mp_recording=true;}
  journal.publication={};journal.spectator=!network.ReadOnly()&&network.Setup().local_player==0;
  if(journal.spectator){auto& spectator=journal.publication;spectator.frame=frame;spectator.stage=mp_spectator_stage;spectator.inputs=decision.inputs;spectator.hasInputs=true;}
  const auto replay_activation=app->replay?app->replay->activation_count():0;
  if(app->scene()){mp_stage=unsigned(app->progress.stage);app->scene()->battle.mp_input(lanes);}journal.stage=mp_stage;
  bool advanced=false,blocked=false;{
   multiplayer::FrameFence::Scope fence(tentative);app->frame_effects=&journal.effects;app->resimulating=replaying;app->graphics.logical_drawing=replaying&&(forward||frame+1<network.CorrectionEnd());
   advanced=app->step(mp_menu.held,mp_menu.pressed,mp_menu.repeated,60,false);blocked=multiplayer::FrameFence::blocked;
   app->frame_effects=nullptr;app->resimulating=false;app->graphics.logical_drawing=false;
  }
  if(blocked){
   if(!journal.captured||!journal.state.restore(*app)){last_error=journal.state.error.empty()?"TH15 speculative boundary has no snapshot":journal.state.error;return false;}
   mp_menu=journal.menu;mp_menu_edges=journal.menu_edges;mp_stage=journal.stage_before;mp_spectator_stage=journal.spectator_before;journal.effects.clear();journal.valid=false;mp_boundary.defer(frame);
   if(replaying&&!network.EndCorrection(true)){last_error="TH15 blocked correction could not stop";return false;}
   return true;
  }
  if(!advanced){last_error=app->failure;return false;}
  if(journal.spectator){auto& spectator=journal.publication;
   if(app->scene()&&app->replay&&app->replay->activation_count()!=replay_activation&&unsigned(app->progress.stage)!=mp_spectator_stage){
    if(multiplayer::SpectatorReplayStart::Capture(*app,network.Setup(),spectator_menu_before,frame,spectator.initializer,mp_spectator_error)){spectator.schema=multiplayer::SpectatorStageState::Schema;spectator.stage=mp_spectator_stage=unsigned(app->progress.stage);}
   }
   journal.spectator=mp_spectator_stage!=0;
  }
  // The live battle may already be several steps beyond the last
  // recorded input. A correction replaces both that input and its score.
  if(mp_recording)journal.score=mp_score();
  journal.valid=true;
  if(!network.MarkSimulated(frame,decision)){last_error=network.Error();return false;}
  mp_boundary.completed(frame);
  if(replaying){
   ++mp_replayed_frames;
   if(network.NextFrame()==network.CorrectionEnd()&&!network.EndCorrection()){
    last_error="TH15 replay did not reach the live frame";return false;
   }
  }
  if(!mp_commit_frames())return false;
  // Test whether this was a recovery tick before advancing it. Finishing the
  // final replay must still allow the new frame that follows it.
  if(!replaying||app->exiting||app->pending_load)break;
 }

 // Rankings and stored names belong to each browser, after the common ending fence.
 if(!network.ReadOnly()&&(app->title||app->ending||app->pending_destination==15||
    (app->pause&&(app->pause->state.screen==PauseScreen::GameOver||app->pause->state.screen==PauseScreen::Results)))){
  if(!network.Finish(false,true)&&*network.Error()){last_error=network.Error();return false;}
  if(!mp_finish_recording())return false;
 }
 if(app->exiting||(!network.ReadOnly()&&pause_replay_exit()))return mp_finish_run();return true;
}
#endif
struct Key {const char* code;const char* sdl;u32 scan,vk;bool hosted=false;SDL_Scancode native=SDL_SCANCODE_UNKNOWN;};
#include "../../../portable/input/KeyboardMap.inc"
eagler::thprac::PracticePointer practice_pointers;
#if TH15_MULTIPLAYER
// Room preview runs the title locally. Once the room starts, live play,
// spectators and replay playback keep their own bounded catch-up budget.
struct LiveCadence : touhou::sdl::FrameCadence {
    unsigned advance(double seconds) noexcept {
        return mp_started ? PracticeCadence::advance(seconds) : FrameCadence::advance(seconds);
    }
};
Netplay::PendingFrameSchedule<LiveCadence> cadence;
u32 mp_work_ticket=0;bool mp_work_queued=false;unsigned mp_tasks_remaining=0;
void mp_cancel_work(){++mp_work_ticket;mp_work_queued=false;mp_tasks_remaining=0;}
#else
touhou::sdl::FrameCadence cadence;
#endif
touhou::sdl::PresentationCadence presentation;bool limit_presentation_60=false;
GameInput controls;
SDL_Joystick* controller=nullptr;
bool loading_held=false,loading_preserve_keyboard=false;
bool running=false,suspended=false,lost_focus=false,music_enabled=true,room_preview=false;u32 render_scale=1;
u32 loop_epoch=0;
double previous_frame=-1,window_start=0;
u32 window_ticks=0;
float measured_fps=60;
// Presentation counts committed browser frames, independently of simulation
// ticks and replay acceleration. Keep recorded FPS on its existing clock.
touhou::sdl::VisibleFrameRate visible_fps;float presentation_fps=0;
FrameCallback fps_drawing;
#if TH15_MULTIPLAYER
std::unique_ptr<AsciiText> live_fps_text;
int live_fps_displayed=-1;
#endif
void reset_presentation_clock(){
 visible_fps.reset();presentation_fps=0;
#if TH15_MULTIPLAYER
 live_fps_displayed=-1;
#endif
}
i32 draw_frame_rate(void*){
 if(!app||app->title||app->ending||!app->run)return 1;
#if TH15_MULTIPLAYER
 if(mp_started)return 1;
#endif
 // Original 4336e0 / 40c800: draw priority 72, small ASCII font, no shadow.
 HudTextStyle style;style.font=1;style.color=presentation_fps<30?0xff5050ff:presentation_fps<40?0xffa0a0ff:0xffffffff;
 char text[32];std::snprintf(text,sizeof text,"%2.1ffps",double(presentation_fps));
 return app->captions.enqueue({{588,470,0},style,text})?1:5;
}
#if TH15_MULTIPLAYER
bool draw_live_fps(){
 if(!mp_started||!app||!app->run||app->title||app->ending)return true;
 const auto displayed=int(std::lround(presentation_fps*10.f));
 // A network wait or an idle high-refresh callback can leave the screen
 // intact. Only copy and present it again when the FPS label changes.
 if(!app->graphics.frame_drawn&&displayed==live_fps_displayed)return true;
 const auto identity=AnmVm::presentation_counter;
 if(!live_fps_text){auto at=app->shared.find("ascii.anm");if(at==app->shared.end())return true;live_fps_text=std::make_unique<AsciiText>(app->animations,app->environment);const bool ok=live_fps_text->initialize(at->second);AnmVm::presentation_counter=identity;if(!ok){last_error=live_fps_text->error;return false;}}
 if(!app->graphics.fps_backdrop(app->graphics.frame_drawn))return true;
 live_fps_text->update();HudTextStyle style;style.font=1;style.color=presentation_fps<30?0xff5050ff:presentation_fps<40?0xffa0a0ff:0xffffffff;
 char text[32];std::snprintf(text,sizeof text,"%2.1ffps",double(presentation_fps));
 app->renderer.flush();app->graphics.select_target(nullptr,0);app->views.camera(DrawCamera::Fullscreen,false);app->renderer.invalidate();
 const bool ok=live_fps_text->enqueue({{588,470,0},style,text})&&live_fps_text->draw(0,app->renderer);
 if(ok){live_fps_displayed=displayed;app->graphics.present();}
 return ok;
}
#endif
void add_controller(SDL_JoystickID id){if(!eagler::input::ClaimGamepad(id)&&!controller)controller=SDL_OpenJoystick(id);}
// Stage loads retain physical holds and their edge history.
#ifdef EAGLER_NATIVE_TOUCH
bool android_back=false;
#endif
void clear_inputs(bool preserve_keyboard=false,bool focus_loss=false){
#ifdef __EMSCRIPTEN__
 battle_taps.Clear();
#endif
#ifdef EAGLER_NATIVE_TOUCH
 android_back=false;
 eagler::touch::Cancel();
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
#if TH15_MULTIPLAYER
  if(!mp_started)
#endif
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
 touhou::input::TouchState value;if(app&&app->ending){
#if TH15_MULTIPLAYER
  if(network.ReadOnly()){value.context=3;return value;}
#endif
  value.context=2;return value;
 }
 if(!app||!app->scene()||!app->session)return value;
 if(app->pause&&app->pause->state.screen!=th15::PauseScreen::Inactive)return value;
 if(app->progress.replay
#if TH15_MULTIPLAYER
 ||mp_playback||network.Spectator()
#endif
 ){value.context=3;return value;}
 auto& stage=*app->scene();
 auto* pilot=stage.battle.player.get();
#if TH15_MULTIPLAYER
 if(stage.battle.mp_enabled){
  const auto& local=*stage.battle.pilots[network.Setup().local_player];
  pilot=local.player;
 }
#endif
 auto& player=*pilot;auto& motion=player.motion;
 value.context=stage.messages.active()?2:1;value.instance=app->progress.stage;value.ready=player.life.state==1&&!(app->progress.scene_flags&(4|0x70|0x4000|0x10000));
 value.x=motion.position.x;value.y=motion.position.y;value.fast=float(motion.normal_speed)/128;value.slow=float(motion.focus_speed)/128;
 value.min_x=-184;value.max_x=184;value.min_y=32;value.max_y=432;return value;
}
#ifdef __EMSCRIPTEN__
bool battle_keyboard_active(){
 if(!running||suspended||loading_held||!app||app->pending_load||app->exiting||
    app->title||app->ending||!app->session||ThpracUi::captures_game_input())return false;
 // The deathbomb window still accepts input even when movement is disabled.
 if(!mp_started||mp_local_results||mp_playback||network.ReadOnly())return false;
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
#ifndef __ANDROID__
 if(eagler::touch::SetGameState(app->progress.replay||network.ReadOnly(),false,false))th15_touch_cancel();
#endif
 if(eagler::touch::SyncControls(gestures)&&!mp_started&&app->scene())app->scene()->battle.player->motion.touch={};
}
void native_pointer(int type,int id,float x,float y){
 native_controls();
 th15_touch(unsigned(type),id,x,y);
}
#endif
void poll_events(){
#if defined(__ANDROID__) && defined(EAGLER_NATIVE_TOUCH)
 // Keep battle controls hidden through the exit fade. Endings still use fast-forward.
 const bool results=mp_local_results&&!app->ending;
 if(eagler::touch::SetGameState(app->progress.replay||network.ReadOnly(),false,false,results))th15_touch_cancel();
#endif
#if defined(EAGLER_NATIVE_TOUCH) && !defined(__EMSCRIPTEN__)
 if(eagler::overlay::RoomChatCapturesKeyboard())
  eagler::input::Keyboard().CaptureTextInput(eagler::input::GameWindowKeyboardState());
#endif
 SDL_Event event;while(SDL_PollEvent(&event)){
#ifndef __EMSCRIPTEN__
  if(!eagler::input::IsGameWindowEvent(event))continue;
#ifdef EAGLER_NATIVE_TOUCH
  if(event.type==SDL_EVENT_KEY_DOWN&&eagler::overlay::RoomChatCapturesKeyboard())
   eagler::input::Keyboard().CaptureTextKey(event.key.scancode);
  // Resolve room commands before the prompt interprets a remapped key.
  if(event.type==SDL_EVENT_KEY_DOWN&&event.key.scancode>=SDL_SCANCODE_F7&&
     event.key.scancode<=SDL_SCANCODE_F12&&eagler::overlay::RoomAbandonPromptOpen()){
   if(!desktop::event(event))eagler::overlay::HandleRoomChatEvent(event);
   continue;
  }
#endif
#endif
#if defined(EAGLER_WEB_ROOM_HUD) || defined(EAGLER_NATIVE_TOUCH)
  if(eagler::overlay::HandleRoomChatEvent(event))continue;
#endif
#ifndef __EMSCRIPTEN__
  if(desktop::event(event))continue;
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
#if TH15_MULTIPLAYER
 // Every confirmed-only phase needs a bounded physical-input pipeline. Stage
 // handoffs are not snapshot-ready either: without this, each transition tick
 // waits for the preceding tick's remote input before sending the next sample.
 // Snapshot-ready combat drains the queued tail before sampling fresh inputs.
 network.SetCapturePhase(app&&mp_started&&!mp_local_results&&!app->exiting&&
   (mp_boundary.waiting()||!AppFrameState::ready(*app)),SDL_GetTicksNS()/1000);
 // Touch pulses and held/pressed edges are sampled exactly once per frame.
 // While a captured frame waits, only pump the confirmed-input runtime.
 if(mp_started&&!mp_local_results&&!network.NeedsCapture())return mp_tick(0,false);
 if(app){auto* scene=app->scene();app->graphics.presentation.immediate_owner=mp_started&&network.RollbackEnabled()&&!network.ReadOnly()&&scene&&scene->battle.mp_enabled?
    uintptr_t(&scene->battle.pilots[network.Setup().local_player]->player->visuals.root):0;}
#endif
 if(!app)return false;
#ifdef __EMSCRIPTEN__
 poll_events();
#endif
 if(room_preview){
  if(!app->title||app->run)return false;
  app->title->state.room_preview=true;
  app->title->frame.demo_idle=0;
 }
 bool keys[256]{};const auto* physical=eagler::input::GameplayKeys(th15_browser_keyboard_owned());
 for(const auto& key:keyboard_map)if(key.hosted||(physical&&key.native!=SDL_SCANCODE_UNKNOWN&&physical[key.native])){if(key.vk<256)keys[key.vk]=true;if(key.vk>=160&&key.vk<=165)keys[16+(key.vk-160)/2]=true;if(key.scan==28||key.scan==156)keys[13]=true;if(key.scan==14)keys[8]=true;if(key.scan==15)keys[9]=true;}
 const int mappedPad=eagler::input::GameplayPad(eagler::input::BrowserGamepadState());eagler::input::ApplyGamepadVirtualKeys(keys,mappedPad);
#ifdef EAGLER_NATIVE_TOUCH
 native_controls();
 keys[27]|=android_back;android_back=false;
 for(int key=1;key<256;++key)keys[key]|=eagler::touch::KeyDown(key);
#endif
 app->keyboard_state.format=2;for(u32 i=0;i<256;i++)app->keyboard_state.keys[i]=keys[i]?128:0;
 const auto sample=gestures.sample(touch_state(),SDL_GetTicks(),keys[16],keys[37]||keys[38]||keys[39]||keys[40]);
 for(u32 i=0;i<256;i++)keys[i]=keys[i]||sample.keys[i];app->touch={sample.motion,sample.x,sample.y};
 ThpracUi::update_input(*app,keys);
 u32 buttons=0;u32 held=keyboard_keys(keys)|(mappedPad<0?sample_controller(buttons):0);
#ifdef __EMSCRIPTEN__
 if(battle_keyboard_active()&&!(held&0x100))held|=battle_taps.Pending(emscripten_get_now());
 else battle_taps.Clear();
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
#ifdef EAGLER_NATIVE_TOUCH
 if(eagler::touch::CapturesInput()||eagler::overlay::RoomChatCapturesKeyboard()){
  held=buttons=0;app->keyboard_state={};app->touch={};
 }
#endif
 controls.update(held);app->controller_buttons=buttons;
 app->numbered_chapter=0;for(u32 i=1;i<=9;i++)if(keys[48+i]){app->numbered_chapter=i;break;}
 const bool focus=lost_focus;lost_focus=false;
 const bool capture=ThpracUi::captures_game_input();
#if TH15_MULTIPLAYER
 if(mp_started)return mp_tick(capture?0:held);
#endif
 const bool ok=app->step(capture?0:controls.held,capture?0:controls.pressed,capture?0:controls.repeated,measured_fps,focus);
 if(ok)ThpracUi::render(*app);
 const double now=double(SDL_GetTicksNS())/1e9;if(!window_start)window_start=now;
 if(ok){window_ticks++;const double duration=now-window_start;if(duration>=1){measured_fps=float(window_ticks/duration);window_ticks=0;window_start=now;}}
 return ok;
}
#if defined(EAGLER_WEB_ROOM_HUD) || defined(EAGLER_NATIVE_TOUCH)
void update_room_stats(){
 std::optional<eagler::overlay::MatchStats> stats;
 if(mp_started&&!mp_local_results&&!network.ReadOnly()&&app->scene())
  stats=eagler::overlay::MatchStats{hud_rollback_depth,network.RollbackEnabled()?network.MaxRollbackFrames:0,network.Setup().input_delay,{}};
 eagler::overlay::SetRoomMatchStats(stats);
 const bool waiting=mp_started&&!mp_local_results&&network.WaitingForPeer();
 eagler::overlay::SetWaitingForPeer(waiting);
 // The HUD draws on swap. Keep it interactive without advancing the world
 // when neither the game nor the FPS counter requested a new picture.
 if(waiting&&!app->graphics.backend.presentation_pending())app->graphics.present();
 hud_rollback_depth=0;
}
#endif
#ifdef __EMSCRIPTEN__
void commit_browser_frame(double begin,double time,unsigned completed,bool ok,bool interpolate){
#if TH15_MULTIPLAYER
#ifdef EAGLER_WEB_ROOM_HUD
 update_room_stats();
#endif
 if(ok)ok=draw_live_fps();
#endif
 const bool presented=app->graphics.backend.commit();app->graphics.backend.defer=false;app->audio_device.pump();
 visible_fps.sample(time,loop_epoch,app->frames,float(std::clamp(cadence.debt/cadence.period,0.,1.)),ok&&presented,interpolate);presentation_fps=visible_fps.value();
 if(completed||presented||app->exiting||!ok)th15_browser_frame(ok?1:0,emscripten_get_now()-begin,completed,presented);
 if(!ok)running=false;
}
#endif
#if TH15_MULTIPLAYER
bool mp_live(){return mp_started&&!mp_local_results&&!network.ReadOnly();}
bool mp_pause_active(){return app->pause&&app->pause->state.screen!=PauseScreen::Inactive;}
unsigned mp_run_due(double elapsed,double begin,bool& ok){
 // A paused menu still advances on confirmed input. Keep at most one extra
 // tick of elapsed time when a packet wait overlaps a display callback.
 const bool paused=mp_pause_active();
 if(paused&&cadence.retry_pending())cadence.debt=std::min(cadence.period,cadence.debt+elapsed);
 const auto ticks=cadence.advance(elapsed,true);unsigned completed=0;
 const auto corrections=mp_corrections;
 if(!ticks&&(network.HasCorrection()||network.Correcting()))ok=mp_tick(0,false,false);
 for(unsigned i=0;i<ticks&&ok;++i){
  // Publish a predicted endpoint before adding more speculative history. A
  // second already-confirmed frame may share this callback's final Draw.
  const auto confirmed=network.Confirmed();
  const bool exact=confirmed!=Netplay::INVALID_FRAME&&confirmed>=network.NextFrame();
  if(completed&&(completed>=2||!exact||mp_corrections!=corrections||
     !Netplay::FrameBudget::CanStartTick(completed,std::uint64_t(std::max(0.,host_now_ms()-begin)*1'000'000))))break;
  const auto before=network.PredictionFrontier(),generation=network.Generation();
  ok=sample_and_tick();
  const bool advanced=generation==network.Generation()&&network.NextFrame()>before;
  if(advanced){cadence.complete();++completed;}
  if(generation!=network.Generation()||!mp_live()||app->exiting||app->pending_load){cadence.reset();return completed;}
  if(!advanced){
   // A completed history tail may still owe its first fresh input. Return
   // that credit for a continuation instead of counting replay as forward.
   if(network.NextFrame()>=before&&network.NeedsCapture()){cadence.complete();break;}
   const auto debt=cadence.debt+(ticks-i-1)*cadence.period;
   cadence.blocked(true);
   if(paused)cadence.debt=std::min(cadence.period,debt);
   return completed;
  }
 }
 cadence.debt=std::min(.1,cadence.debt+(ticks-completed)*cadence.period);
 return completed;
}
bool mp_has_work(){return cadence.retry_pending()||cadence.debt+1e-9>=cadence.period||network.HasCorrection()||network.Correcting();}
#ifdef __EMSCRIPTEN__
void mp_queue_work(bool received=false){
 if(!running||!app||!mp_live()||app->exiting||app->pending_load||app->loading_waiting()||
    mp_work_queued||!mp_has_work()||(!received&&!mp_tasks_remaining))return;
 mp_work_queued=true;const auto ticket=++mp_work_ticket;
 emscripten_async_call([](void* token){
  if(u32(uintptr_t(token))!=mp_work_ticket)return;
  mp_work_queued=false;
  if(!running||!app||!mp_live()||app->exiting||app->pending_load||app->loading_waiting()||!mp_has_work())return;
  if(mp_tasks_remaining)--mp_tasks_remaining;
  const double begin=emscripten_get_now();app->audio_device.pump();
  app->graphics.frame_drawn=false;app->graphics.backend.defer=true;
  bool ok=true;const auto completed=mp_run_due(0,begin,ok);
  commit_browser_frame(begin,emscripten_get_now(),completed,ok,false);
  // Only RAF adds time. Continue CPU debt after yielding the submitted image;
  // a network wait is retried by a packet or the next display callback.
  if(!cadence.retry_pending())mp_queue_work();
 },reinterpret_cast<void*>(uintptr_t(ticket)),0);
}
#endif
#endif
}
}
extern "C" {
#if TH15_MULTIPLAYER
EMSCRIPTEN_KEEPALIVE int th15_mp_configure(const unsigned* words,unsigned count){using namespace th15::sdl;th15::multiplayer::SessionSetup setup;if(running||!app||!th15::multiplayer::DecodeSessionSetup(setup,words,count)||!network.Reset(setup))return 0;live_fps_text.reset();mp_clear_frames();mp_corrections=mp_replayed_frames=mp_last_depth=mp_peak_depth=0;room_preview=false;mp_started=mp_recording=mp_playback=mp_local_results=false;mp_menu={};mp_replay.Clear();mp_replay_path.clear();last_error.clear();return 1;}
EMSCRIPTEN_KEEPALIVE int th15_mp_connect(const char* url){using namespace th15::sdl;return network.Connect(url);}
EMSCRIPTEN_KEEPALIVE int th15_mp_spectator_connect(const char* url,const char* id){using namespace th15::sdl;return network.ConnectSpectator(url,id);}
EMSCRIPTEN_KEEPALIVE int th15_mp_pump(){using namespace th15::sdl;return network.Pump(app&&app->scene());}
 #ifdef __EMSCRIPTEN__
EMSCRIPTEN_KEEPALIVE void th15_mp_wake(){
 using namespace th15::sdl;if(!running||!app||!mp_live())return;
 const double begin=emscripten_get_now();
 if(!network.Pump(app->scene()!=nullptr)){last_error=network.Error();running=false;th15_browser_frame(0,emscripten_get_now()-begin,0,0);return;}
 mp_queue_work(true);
}
#endif
EMSCRIPTEN_KEEPALIVE const unsigned* th15_mp_status(){return th15::sdl::network.Status();}
EMSCRIPTEN_KEEPALIVE const int* th15_mp_result_status(){
 using namespace th15::sdl;static std::array<int,7> value{};value.fill(-1);
 if(app&&app->pause){const auto& p=app->pause->state;value={int(p.screen),p.phase,p.menu.cursor,p.menu.count,p.names.cursor,p.name_length,p.age.current};}
 return value.data();
}
EMSCRIPTEN_KEEPALIVE const unsigned* th15_mp_rollback_status(){using namespace th15::sdl;static std::array<unsigned,9> out{};out={1,network.RollbackEnabled()?1u:0u,mp_corrections,mp_replayed_frames,mp_last_depth,mp_peak_depth,network.PredictionFrontier()-network.NextFrame(),mp_boundary.frame(),unsigned(std::lround(presentation_fps*100.f))};return out.data();}
EMSCRIPTEN_KEEPALIVE const unsigned* th15_mp_calibration_status(){return th15::sdl::network.CalibrationStatus();}
EMSCRIPTEN_KEEPALIVE const char* th15_mp_error(){using namespace th15::sdl;return last_error.empty()?network.Error():last_error.c_str();}
EMSCRIPTEN_KEEPALIVE const char* th15_mp_spectator_state(){return th15::sdl::network.SpectatorState();}
EMSCRIPTEN_KEEPALIVE int th15_mp_spectator_result(const unsigned char* bytes,unsigned size){
 using namespace th15::sdl;th15::multiplayer::ReplayArchive candidate;
 if(!app||mp_local_results||!candidate.Load(bytes,size)||!candidate.CompatibleBuild(network.Setup().build)||!network.EnterSpectatorResults())return 0;
 // A spectator has consumed the shared exit, not the players' private
 // slot dialogs. Do not adopt a writable recording on this path.
 if(pause_replay_exit()){mp_local_results=true;app->exiting=true;return 1;}
 const bool completed=candidate.Completed();mp_replay=std::move(candidate);mp_recording=mp_local_results=true;mp_playback=false;mp_menu={};mp_replay_path.clear();clear_inputs(false);
 app->mp_options.spectator=false;app->completed_recording=completed;
 if(app->pending_destination==15){app->pending_destination=16;app->pending_load=1;}
 // The recorded return can close the room before the viewer can save manually.
 if(app->exiting&&!mp_write_replay(bytes,size)){last_error="MP spectator Replay save failed";return 0;}
 return 1;
}
EMSCRIPTEN_KEEPALIVE int th15_mp_spectator_control(const char* run,const char* action,unsigned frame){return th15::sdl::network.SpectatorControl(run,action,frame);}
EMSCRIPTEN_KEEPALIVE int th15_mp_start(){using namespace th15::sdl;if(running||!app||!network.Configured())return 0;const auto& s=network.Setup();app->practice.enabled=false;app->multiplayer=true;app->mp_options={s.player_count,s.local_player,s.initial_stage(),s.seed,int(s.difficulty),s.challenge,{int(s.selections[0]),int(s.selections[1]),int(s.selections[2])},int(s.chapter_threshold)};
 app->mp_options.keep_bullets_on_miss=s.keep_bullets_on_miss;
 app->mp_options.replay_legacy_stage_flow=network.Playback()&&mp_replay.LegacyStageFlow();
 app->mp_options.spectator=network.Spectator();mp_clear_frames();mp_menu_edges={};
#if defined(EAGLER_WEB_ROOM_HUD) || defined(EAGLER_NATIVE_TOUCH)
 if(!network.ReadOnly()&&eagler::replay::SdlRecording{paths::save("replay"),"th15mp_"}.Full())
#if defined(__ANDROID__) && defined(EAGLER_NATIVE_TOUCH)
  eagler::overlay::PreviewFullReplaySlots(paths::asset("unifont.otf"),eagler::touch::Locale());
#else
  eagler::overlay::PreviewFullReplaySlots(paths::asset("unifont.otf"));
#endif
#endif
 mp_stage=s.initial_stage();mp_spectator_stage=0;mp_spectator_error.clear();mp_saved_name="PLAYER";app->progress={};app->progress.character=s.selections[0];app->progress.difficulty=s.difficulty;app->selected_stage=s.initial_stage();app->selection_player={};app->selection_player.mode_flags=0;
 // The title may have animated for different durations on each client. Neither
 // its RNG consumption nor its presentation clock may enter the match.
 app->frames=0;app->selection_score={};app->title_demo_idle=app->title_demo_index=0;
 app->environment.game_rng={th15::u16(s.seed),0,0};app->visual={th15::u16(s.seed),0,0};
 app->room_recording=&mp_replay;
 app->multiplayer_replay_save=[](th15::i32 slot,const std::array<char,9>& name){
  // Playback and spectators must navigate the same pause rows as the
  // players, even if they choose No and the battle then continues.
  if(slot<0)return mp_recording||(network.ReadOnly()&&!mp_local_results&&app->pause&&
                                app->pause->state.screen==th15::PauseScreen::Pause);
  if(slot>=25)return false;
  if(mp_playback)return true; // Older recordings can contain the entire slot editor.
  if(!mp_recording)return false;
  std::vector<th15::u8> bytes;
  if(!mp_replay.Encode(bytes,name.data(),mp_replay.Score(),app->completed_recording)||
     !mp_write_replay(bytes.data(),bytes.size(),slot))return false;
  mp_saved_name=name.data();return true;
 };if(!app->begin_run()){last_error=app->failure;return 0;}mp_started=true;return 1;}
EMSCRIPTEN_KEEPALIVE int th15_mp_replay_validate(const unsigned char* bytes,unsigned size){return th15::multiplayer::ReplayArchive::Validate(bytes,size);}
EMSCRIPTEN_KEEPALIVE int th15_mp_replay_load(const unsigned char* bytes,unsigned size,const unsigned* build){using namespace th15::sdl;th15::multiplayer::ReplayArchive parsed;if(running||!app||!build||!parsed.Load(bytes,size))return 0;
 const std::array<unsigned,4> current_build{build[0],build[1],build[2],build[3]};
 if(!parsed.CompatibleBuild(current_build)){last_error="TH15 multiplayer Replay requires its recorded Runtime build";return 0;}
 if(!network.BeginPlayback(parsed.Setup()))return 0;mp_replay=std::move(parsed);mp_playback=true;mp_recording=mp_local_results=false;mp_menu={};last_error.clear();return 1;}
EMSCRIPTEN_KEEPALIVE int th15_mp_replay_save(){using namespace th15::sdl;if(!mp_recording||!mp_replay.FrameCount())return 1;std::vector<th15::u8> bytes;
 const bool completed=app&&(app->completed_recording||app->ending||app->pending_destination==15);
 if(!mp_replay.Encode(bytes,mp_saved_name.c_str(),mp_replay.Score(),completed))return 0;
 if(!mp_write_replay(bytes.data(),bytes.size()))return 0;
 if(mp_local_results&&!network.Spectator())network.ShareSpectatorReplay(bytes.data(),bytes.size());
 return 1;}
EMSCRIPTEN_KEEPALIVE void th15_mp_close(){using namespace th15::sdl;live_fps_text.reset();mp_clear_frames();network.Clear();mp_started=mp_recording=mp_playback=mp_local_results=false;mp_menu={};}
#endif
EMSCRIPTEN_KEEPALIVE int th15_draw_startup(unsigned frames){using namespace th15::sdl;return app&&!running&&app->render_loading(true,frames);}
EMSCRIPTEN_KEEPALIVE int th15_prepare_loading(){using namespace th15::sdl;if(running)return 0;
#if TH15_MULTIPLAYER
 live_fps_text.reset();mp_clear_frames();
#endif
ThpracUi::shutdown();if(app)app->scheduler.remove(fps_drawing);app=std::make_unique<ApplicationState>();app->graphics.render_scale=render_scale;app->audio_device.music_enabled=music_enabled;return app->prepare_loading();}
EMSCRIPTEN_KEEPALIVE int th15_initialize(){using namespace th15::sdl;if(running)return 1;
#if TH15_MULTIPLAYER
 live_fps_text.reset();mp_clear_frames();
#endif
clear_inputs();if(controller){SDL_CloseJoystick(controller);controller=nullptr;}if(!app||!app->platform_prepared||app->initialized){if(app)app->scheduler.remove(fps_drawing);app=std::make_unique<ApplicationState>();app->graphics.render_scale=render_scale;app->audio_device.music_enabled=music_enabled;}
#if TH15_MULTIPLAYER
app->files.read_only=th15_browser_read_only()!=0;
#endif
if(!app->initialize(true)){last_error=app->failure;app.reset();return 0;}fps_drawing.owner=nullptr;fps_drawing.enabled=true;fps_drawing.run=draw_frame_rate;if(app->scheduler.add(fps_drawing,th15::FramePass::Draw,72)<0){app->fail("Frame-rate draw callback registration failed");return 0;}reset_presentation_clock();for(auto& key:keyboard_map)key.native=eagler::input::SdlScancodeFromName(key.sdl);initialize_controller();window_start=0;window_ticks=0;measured_fps=60;return 1;}
EMSCRIPTEN_KEEPALIVE int th15_room_preview(){
#if TH15_MULTIPLAYER
 using namespace th15::sdl;
 if(running||!app||!app->initialized||!app->title||mp_started)return 0;
 // Settle only the original title's entrance; the ordinary loop then animates
 // it through the input-free, demo-free room-preview branch above.
 clear_inputs();app->loading_startup=false;app->loading_debt=0;
 app->graphics.release_startup_branding();app->graphics.backend.defer=true;
 bool ok=true;
 for(unsigned frame=0;frame<120&&ok;++frame){
  if(!app->title||app->run){ok=false;break;}
  ok=app->step(0,0,0,60,false);
 }
 const bool presented=app->graphics.backend.commit();app->graphics.backend.defer=false;
 room_preview=ok&&presented;clear_inputs();
 return ok&&presented&&app->title&&!app->run;
#else
 return 0;
#endif
}
EMSCRIPTEN_KEEPALIVE int th15_room_return(){
#if TH15_MULTIPLAYER
 using namespace th15::sdl;if(running||!app||!app->initialized)return 0;
 live_fps_text.reset();mp_clear_frames();network.Clear();mp_started=mp_recording=mp_playback=mp_local_results=false;mp_menu={};
#if defined(EAGLER_WEB_ROOM_HUD) || defined(EAGLER_NATIVE_TOUCH)
 eagler::overlay::SetRoomReplaySlotsFull(false);
#endif
 app->multiplayer=false;app->exiting=false;app->pending_destination=-1;
 // A paused or seeking viewer may return without another playback tick.
 // The room title and the next player share this mixer.
 app->audio_device.spectator_silent(false);
 clear_inputs();if(!app->begin_title(1))return 0;room_preview=true;return 1;
#else
 return 0;
#endif
}
EMSCRIPTEN_KEEPALIVE void th15_limit_presentation(unsigned enabled){using namespace th15::sdl;if(limit_presentation_60==(enabled!=0))return;limit_presentation_60=enabled!=0;presentation.reset();if(app){app->graphics.presentation.enabled=!limit_presentation_60;app->graphics.presentation.reset();extrapolation_clock.reset();}}
EMSCRIPTEN_KEEPALIVE void th15_render_scale(unsigned scale){if(!th15::sdl::running)th15::sdl::render_scale=scale>=2?2:1;}
EMSCRIPTEN_KEEPALIVE const char* th15_error(){using namespace th15::sdl;return app?app->failure.c_str():last_error.c_str();}
EMSCRIPTEN_KEEPALIVE unsigned th15_phase(){using namespace th15::sdl;
#if TH15_MULTIPLAYER
 if(app&&mp_started&&app->exiting&&!network.Retired())return 2;
#endif
 return !app?4:app->exiting?4:app->title?0:app->ending?3:app->pause&&app->pause->state.screen!=th15::PauseScreen::Inactive?2:1;}
EMSCRIPTEN_KEEPALIVE unsigned th15_frame(){using namespace th15::sdl;return app?app->frames:0;}
EMSCRIPTEN_KEEPALIVE int th15_save_scores(){using namespace th15::sdl;return !app||app->save_settings();}
EMSCRIPTEN_KEEPALIVE int th15_save_replay(unsigned slot,const char* name){using namespace th15::sdl;
#if TH15_MULTIPLAYER
 // Room slot writes are only issued by the local name editor.
 if(app&&app->multiplayer)return 0;
#endif
 if(!app||!name||std::strlen(name)>8||slot>=99)return 0;std::array<char,9> text{};std::memcpy(text.data(),name,std::strlen(name));return app->prepare_live_replay(false)&&app->save_slot(slot,text);}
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
EMSCRIPTEN_KEEPALIVE void th15_loop_stop(){using namespace th15::sdl;running=false;++loop_epoch;
#if TH15_MULTIPLAYER
 mp_cancel_work();
#endif
 previous_frame=-1;cadence.reset();presentation.reset();if(app)app->graphics.presentation.reset();extrapolation_clock.reset();clear_inputs();window_start=0;window_ticks=0;reset_presentation_clock();if(app)app->audio_device.suspend(true);}
EMSCRIPTEN_KEEPALIVE void th15_loop_pause(unsigned enabled){using namespace th15::sdl;suspended=enabled!=0;
#if TH15_MULTIPLAYER
 mp_cancel_work();
#endif
 previous_frame=-1;cadence.reset();presentation.reset();if(app)app->graphics.presentation.reset();extrapolation_clock.reset();clear_inputs();window_start=0;window_ticks=0;reset_presentation_clock();if(app)app->audio_device.suspend(suspended);}
EMSCRIPTEN_KEEPALIVE void th15_loop_start(){
 using namespace th15::sdl;if(running||!app||!app->initialized)return;
#if TH15_MULTIPLAYER
 mp_cancel_work();
#endif
 // The shared shell already rendered its two-second startup animation while
 // initialization ran. Do not add another native loading hold after it.
 if(app->loading_frames>=120){app->loading_startup=false;app->loading_debt=0;}
 if(!ThpracUi::initialize(*app)){app->fail("THPrac shared font unavailable: /unifont.otf");th15_browser_frame(0,0,0,0);return;}app->graphics.release_startup_branding();running=true;suspended=false;loading_held=loading_preserve_keyboard=false;previous_frame=-1;cadence.reset();presentation.reset();if(app)app->graphics.presentation.reset();extrapolation_clock.reset();clear_inputs();window_start=0;window_ticks=0;reset_presentation_clock();app->audio_device.suspend(false);
#ifdef __EMSCRIPTEN__
 emscripten_request_animation_frame_loop([](double time,void* epoch)->EM_BOOL{
  if(!running||uintptr_t(epoch)!=loop_epoch)return EM_FALSE;
  const double begin=emscripten_get_now();
  const double delta=eagler::presentation::SampleDisplayElapsed(time,previous_frame)/1000.;
  if(suspended
#if TH15_MULTIPLAYER
 &&!mp_started
#endif
 ){cadence.reset();presentation.reset();app->graphics.presentation.reset();return EM_TRUE;}
#if TH15_MULTIPLAYER
  mp_tasks_remaining=3;
  if(mp_started&&!network.Pump(app->scene()!=nullptr)){last_error=network.Error();running=false;th15_browser_frame(0,emscripten_get_now()-begin,0,0);return EM_FALSE;}
#endif
  // Startup retains native 180 loading frames; subsequent loads wait for
  // resource completion. Neither path accumulates gameplay simulation debt.
  if(app->loading_waiting()){
   if(!loading_held){loading_preserve_keyboard=app->pending_load==2;clear_inputs(loading_preserve_keyboard);
#if TH15_MULTIPLAYER
    mp_cancel_work();
#endif
   }loading_held=true;cadence.reset();presentation.reset();app->graphics.presentation.reset();extrapolation_clock.reset();
   if(!(app->loading_startup?app->advance_loading(delta):app->complete_loading())){running=false;th15_browser_frame(0,emscripten_get_now()-begin,0,0);return EM_FALSE;}
   app->audio_device.pump();return EM_TRUE;
  }
  if(loading_held){loading_held=false;clear_inputs(loading_preserve_keyboard);loading_preserve_keyboard=false;cadence.reset();window_start=0;window_ticks=0;measured_fps=60;reset_presentation_clock();return EM_TRUE;}

  bool fast=false,slow=false,debug=false;for(const auto& key:keyboard_map)if(key.hosted){fast|=key.vk==17||key.vk==162||key.vk==163;slow|=key.vk==16||key.vk==160||key.vk==161;debug|=key.vk==32;}
  const double period=app->practice.enabled?app->practice.speed.interval(app->practice.replay,fast,slow,debug):1./60.;if(period!=cadence.period){cadence.period=period;cadence.reset();app->graphics.presentation.reset();extrapolation_clock.reset();}
  const bool interpolate=std::abs(period-1./60.)<1e-12;
  if(!limit_presentation_60&&interpolate)presentation.advance(delta);else presentation.reset();
  bool interpolate_frame=presentation.high_refresh&&!limit_presentation_60&&interpolate;
#if TH15_MULTIPLAYER
  if(mp_live()&&mp_pause_active())interpolate_frame=false;
#endif
  app->graphics.presentation.enabled=interpolate_frame;
  // Refill before simulation/drawing can consume a slow frame's budget.
  app->audio_device.pump();
  bool ok=true;app->graphics.frame_drawn=false;app->graphics.backend.defer=true;
  unsigned completed=0;
#if TH15_MULTIPLAYER
  if(mp_live())completed=mp_run_due(cadence.retry_pending()&&!mp_pause_active()?0:network.PacedElapsed(delta),begin,ok);
  else
#endif
  {
  const auto ticks=cadence.advance(
#if TH15_MULTIPLAYER
 mp_started?network.PacedElapsed(delta):
#endif
 delta);
  for(unsigned i=0;i<ticks&&ok;i++){
#if TH15_MULTIPLAYER
   const auto before=network.NextFrame();
#endif
   ok=sample_and_tick();
#if TH15_MULTIPLAYER
   completed+=!mp_started||(mp_local_results&&network.Retired())||network.NextFrame()!=before;
#else
   ++completed;
#endif
   if(app->exiting||app->pending_load)break;
   // Keep every executed update/draw, but do not turn one expensive tick into
   // four consecutive full renders. Retain the short debt for the next RAF.
   if(i+1<ticks&&emscripten_get_now()-begin>=1000./60.){cadence.debt=std::min(.1,cadence.debt+(ticks-i-1)*cadence.period);break;}
  }
  }
#if TH15_MULTIPLAYER
  if(mp_live()&&mp_pause_active())interpolate_frame=false;
#endif
  if(ok&&interpolate_frame&&!app->pending_load&&!app->exiting){
   const bool frozen=app->pause&&app->pause->state.screen!=th15::PauseScreen::Inactive;
   const double phase=cadence.debt/cadence.period;
   float weight=eagler::presentation::ExtrapolationWeight(phase);
#if TH15_MULTIPLAYER
   if(mp_started&&!mp_local_results)weight=extrapolation_clock.observe(delta,network.NextFrame(),(th15::u64(network.Generation())<<32)|mp_corrections,phase);
#endif
   if(app->graphics.presentation.present(app->graphics.backend,weight,frozen)){
    app->graphics.frame_drawn=true;
    ThpracUi::render(*app);
   }
  }
  commit_browser_frame(begin,time,completed,ok,interpolate_frame);
#if TH15_MULTIPLAYER
  if(!cadence.retry_pending())mp_queue_work();
#endif
  return running?EM_TRUE:EM_FALSE;
 },reinterpret_cast<void*>(uintptr_t(++loop_epoch)));
#else
 ++loop_epoch;
#endif
}
EMSCRIPTEN_KEEPALIVE void th15_touch(unsigned type,int id,float x,float y){
#ifdef EAGLER_WEB_ROOM_HUD
 if(eagler::overlay::HandleBrowserRoomTouch(type,id,x,y))return;
#endif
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
EMSCRIPTEN_KEEPALIVE void th15_touch_cancel(){
#ifdef EAGLER_WEB_ROOM_HUD
 eagler::overlay::CancelBrowserRoomTouch();
#endif
 using namespace th15::sdl;practice_pointers.reset();gestures.reset();ThpracUi::cancel_pointer();if(app){app->touch={};
#if TH15_MULTIPLAYER
 if(!mp_started)
#endif
 if(app->scene())app->scene()->battle.player->motion.touch={};}}
EMSCRIPTEN_KEEPALIVE void th15_touch_options(unsigned enabled,unsigned mode,float sensitivity,unsigned two_finger,unsigned double_tap){using namespace th15::sdl;gestures.enabled=enabled!=0;gestures.mode=mode<=3?int(mode):0;gestures.unlimited=mode==1;gestures.sensitivity=std::isfinite(sensitivity)?std::clamp(sensitivity,.25f,4.f):1;gestures.two_finger=two_finger!=0;gestures.double_tap=double_tap!=0;gestures.cancel();}
EMSCRIPTEN_KEEPALIVE void th15_touch_controls(unsigned enabled,unsigned fire,unsigned focus,unsigned bomb,unsigned escape){using namespace th15::sdl;gestures.enabled=enabled!=0;gestures.controls(fire!=0,focus!=0,bomb,escape,0,0);}
EMSCRIPTEN_KEEPALIVE void th15_touch_stick(float x,float y){using namespace th15::sdl;gestures.stick_x=std::isfinite(x)?std::clamp(x/32767.f,-1.f,1.f):0;gestures.stick_y=std::isfinite(y)?std::clamp(y/32767.f,-1.f,1.f):0;}
}

#include "LocalReplay.inc"

#ifndef __EMSCRIPTEN__
namespace th15::desktop {
RoomFrame room_frame(){
    using namespace sdl;
    if(!app)return {};
    const auto* scene=app->scene();
    const bool loading=app->loading_waiting()||app->pending_destination>=0;
    const bool paused=app->pause&&app->pause->state.screen!=PauseScreen::Inactive;
    const auto& view=network.StagePlayback();
    const auto frame=network.NextFrame();
    const bool active=mp_started&&network.CanStart()&&frame>0&&scene&&!loading&&!paused&&!scene->messages.active()&&
        !(app->progress.scene_flags&0x4000)&&!mp_local_results&&
        !(network.Spectator()&&(view.Paused()||view.Seeking()));
    return {frame,network.Confirmed(),unsigned(app->progress.stage),mp_corrections,
        mp_replayed_frames,network.Setup().input_delay,mp_started,active,network.Spectator(),
        bool(app->title)&&!loading&&!mp_started,app->exiting&&(!mp_started||network.Retired()),network.UploadPending(),
        mp_playback&&frame==mp_replay.FrameCount(),mp_started&&!network.ReadOnly()&&
        network.CalibrationStatus()[1]==unsigned(Netplay::AdonisStartup::Stage::Unavailable)+1,
        mp_score(),mp_playback?mp_replay.Score():0,mp_local_results,
        mp_started&&network.NativeTransport().IsOpen(),
        // Once the confirmed run is over, each seat owns its result menu.
        mp_started&&!mp_local_results&&network.NativeTransport().PeerDisconnected(),
        mp_recording&&mp_replay.FrameCount()>0,
        !mp_local_results&&network.StagePlaybackReady()&&Netplay::SpectatorStageView::Usable(view)};
}

bool needs_service(){
    using namespace sdl;
    return running&&app&&mp_live()&&!app->exiting&&!app->loading_waiting()&&mp_has_work();
}

bool frame(double seconds,bool continuation,FrameTiming* timing){
    using namespace sdl;
    if(!app||!running)return false;
    auto previous=timing?SDL_GetTicksNS():0;
    const auto measure=[&](std::uint64_t FrameTiming::*field){
        if(!timing)return;
        const auto now=SDL_GetTicksNS();
        timing->*field=now-previous;
        previous=now;
    };
    poll_events();
    if(mp_started&&!network.Pump(app->scene()!=nullptr)){
        last_error=network.Error();
        return false;
    }
    auto& backend=app->graphics.backend;
    backend.defer=true;
    app->graphics.frame_drawn=false;
    bool ok=true;
    const auto begin=host_now_ms();
    if(app->loading_waiting()){
        if(!loading_held){
            loading_preserve_keyboard=app->pending_load==2;
            clear_inputs(loading_preserve_keyboard);
        }
        loading_held=true;
        cadence.reset();
        app->graphics.presentation.reset();
        ok=app->loading_startup?app->advance_loading(seconds):app->complete_loading();
    }else if(loading_held){
        loading_held=false;
        clear_inputs(loading_preserve_keyboard);
        loading_preserve_keyboard=false;
        cadence.reset();
        reset_presentation_clock();
    }else if(mp_live()){
        mp_run_due(cadence.retry_pending()&&!mp_pause_active()?0:network.PacedElapsed(seconds),begin,ok);
    }else if(!continuation&&!app->exiting){
        ok=sample_and_tick();
    }
    if(ok&&network.StagePlaybackReady()&&!mp_local_results){
        const auto& view=network.StagePlayback();
        if(view.History().Ended()&&!view.Paused()&&!view.Seeking()&&view.Position()>=view.History().Received()){
            std::vector<u8> archive;
            if(network.TakeSpectatorReplay(archive)&&!th15_mp_spectator_result(archive.data(),unsigned(archive.size()))){
                if(last_error.empty())last_error="Invalid spectator replay";
                ok=false;
            }
        }
    }
    if(ok)ok=draw_live_fps();
    measure(&FrameTiming::update_draw);
    update_room_stats();
    const bool presented=backend.commit();
    if(!eagler::touch::Healthy())return app->fail("Touch rendering failed");
    backend.defer=false;
    measure(&FrameTiming::present);
    if(const char* error=backend.error();*error){
        last_error=error;
        return app->fail(last_error);
    }
    app->audio_device.pump();
    visible_fps.sample(host_now_ms(),loop_epoch,app->frames,0,ok&&presented,false);
    presentation_fps=visible_fps.value();
    measure(&FrameTiming::audio);
    return ok;
}

void attach_room_chat(eagler::netplay::RoomHost& host){
    using namespace sdl;
    eagler::overlay::AttachNativeRoomChat(host,paths::asset("unifont.otf"),eagler::overlay::RoomChatLayout::Cooperative,
        network.Spectator()?nullptr:&network.NativeTransport().Routes());
}

bool leave_room(){
    using namespace sdl;
    th15_loop_stop();
    if(!th15_room_return())return false;
    th15_loop_start();
    return running;
}

bool open_room(const unsigned* words,unsigned size,const char* relay,const char* spectator,unsigned viewers){
    using namespace sdl;
    th15_loop_stop();
    bool ok=th15_mp_configure(words,size);
    if(ok){
        network.SetSpectatorCount(viewers);
        const bool watch=spectator&&*spectator;
        app->files.read_only=watch;
        ok=(watch?th15_mp_spectator_connect(relay,spectator):th15_mp_connect(relay))&&th15_mp_start();
    }
    if(!ok){
        const std::string reason=th15_mp_error();
        if(!leave_room())return false;
        last_error=reason.empty()?"Invalid room setup":reason;
        return false;
    }
    th15_loop_start();
    return running;
}

bool open_replay(const unsigned char* bytes,std::size_t size,const unsigned* build){
    using namespace sdl;
    th15_loop_stop();
    app->files.read_only=true;
    if(!th15_mp_replay_load(bytes,unsigned(size),build)||!th15_mp_start()){
        const std::string reason=th15_mp_error();
        if(!leave_room())return false;
        last_error=reason.empty()?"Invalid or incompatible multiplayer replay":reason;
        return false;
    }
    th15_loop_start();
    return running;
}

bool save_replay(){
    return sdl::mp_started&&sdl::mp_recording&&th15_mp_replay_save();
}

void shutdown(){
    using namespace sdl;
    th15_loop_stop();
    th15_mp_close();
    eagler::input::CloseGamepads();
    if(controller){
        SDL_CloseJoystick(controller);
        controller=nullptr;
    }
    eagler::touch::Shutdown();
    ThpracUi::shutdown();
    if(app)app->scheduler.remove(fps_drawing);
    app.reset();
}
}
#endif
