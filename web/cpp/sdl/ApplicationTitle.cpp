#include "../multiplayer/FrameFence.hpp"
#include "ApplicationState.hpp"
#ifndef __EMSCRIPTEN__
#include <eagler/audio/LauncherVolume.hpp>
#endif
#include <SDL3/SDL.h>
#include <ctime>
#include <cstdio>
namespace th15::sdl {
void ApplicationState::practice_overlay_state(i32 state){
 if(!practice.enabled)return;
 if(state==1){practice.menu=true;practice.accepted=practice.cancelled=false;practice.active=false;practice.run.reset();}
 else if(state==3){practice.menu=false;practice.active=practice.configured.mode==1;practice.run=practice.configured;practice.replay=false;practice.misses=practice.bombs=0;practice.ab_result_frames=0;}
 else if(state==4){practice.clear_run();}
}
i32 ApplicationState::practice_overlay_action(i32& stage){
 if(practice.cancelled)return -1;
 if(!practice.accepted)return 0;
 const i32 difficulty=practice.configured.stage==6?4:progress.difficulty;
 if(!practice.configured.valid(difficulty))return 0;
 stage=practice.configured.stage;return 1;
}
bool ApplicationState::sound(i32 id){if(frame_effects){frame_effects->events.push_back([this,id](){return sound(id);});return true;}return audio_device.effects.enqueue(id)||fail(audio_device.effects.error);}
bool ApplicationState::text(AnmVm& vm,const DialogueText& value){if(!multiplayer::FrameFence::allow())return false;return fonts.text(vm,value)||fail(fonts.error);}
bool ApplicationState::hud_text(const HudTextDraw& value){return captions.enqueue(value,0,value.style.shadow)||fail(captions.error);}
bool ApplicationState::keyboard(TitleKeyboard& value){value=keyboard_state;return true;}
bool ApplicationState::calendar(i64 stamp,ReplayCalendar& value){const time_t time=stamp;const auto* tm=std::localtime(&time);if(!tm)return fail("Replay timestamp outside calendar range");value={tm->tm_year+1900,tm->tm_mon+1,tm->tm_mday,tm->tm_hour,tm->tm_min};return true;}
bool ApplicationState::seconds(double& value){value=double(SDL_GetTicksNS())/1e9;return true;}
bool ApplicationState::capture_score_details(PauseScoreDetails& value){const auto time=i64(std::time(nullptr));value={{signed_bits(u32(time)),signed_bits(u32(u64(time)>>32))},double(frames),double(frames)};return true;}
bool ApplicationState::music(const std::string& name){return request_music(0,1,0,name.size()>=4&&name.compare(name.size()-4,4,".wav")==0?name:name+".wav");}
bool ApplicationState::music(const std::string& name,i32 track){return music(name)&&music_command(2)&&records.unlock_music(track);}
bool ApplicationState::music_command(i32 code){return request_music(0,code,0,"dummy");}
bool ApplicationState::start_title_music(){return music_command(2)&&records.unlock_music(0);}
bool ApplicationState::volume(i32 music,i32 sound,i32){
 audio_device.set_volumes(music,sound);
#ifndef __EMSCRIPTEN__
 eagler::audio::launcherVolume.Commit(music,sound);
#endif
 return true;
}
bool ApplicationState::save(const TitleControllerSettings& value){controller=value;return save_settings();}
bool ApplicationState::checkpoint_available(i32 character,i32 difficulty,bool& value){CheckpointHeader header;bool present=false;if(!files.checkpoint_header(character,difficulty,header,present))return fail(files.error);value=present&&header.compatible(character,difficulty,0)&&header.stage()>=1&&header.stage()<=7;return true;}
bool ApplicationState::checkpoint_stage(i32 character,i32 difficulty,i32& stage){CheckpointHeader header;bool present=false;if(!files.checkpoint_header(character,difficulty,header,present))return fail(files.error);if(!present||!header.compatible(character,difficulty,0)||header.stage()<1||header.stage()>7)return fail("Selected Pointdevice checkpoint is unavailable");stage=header.stage();return true;}
bool ApplicationState::reset_resume_selection(){progress.new_run=true;return true;}
bool ApplicationState::prepare_game_music(){return music_command(5);}
bool ApplicationState::begin_transition(u32& value){value=animations.create(8,0,-1,0);transition_overlay=value;auto* vm=animations.registry.find(value);return vm&&(vm->geometry.overlay||scene_effects&&scene_effects->configure(*vm,0))||fail(animations.error);}
bool ApplicationState::start_game(i32 stage){if(!practice.accepted||!(selection_player.mode_flags&0x10))practice.clear_run();selected_stage=stage;selected_replay.clear();progress.replay=false;progress.new_run=true;pending_destination=13;return true;}
bool ApplicationState::fade_music(float duration){return request_music(0,5,truncate_int(duration),"FadeOut");}
bool ApplicationState::transition_size(float width,float height){auto* vm=animations.registry.find(transition_overlay);if(!vm)return fail("Title transition animation unavailable");vm->visual.sprite_size={width*2,height*2};return true;}
bool ApplicationState::request_catalog(){if(!title)return fail("Replay catalog has no title owner");if(!files.catalog(title->catalog))return fail(files.error);title->replay_catalog_ready();return true;}
bool ApplicationState::release_catalog(){if(title)title->catalog.clear();return true;}
bool ApplicationState::start_replay(const ReplayStartRequest& value){
 const auto at=value.filename.find_last_of("/\\");const auto name=value.filename.substr(at==std::string::npos?0:at+1);if(name.empty()||name=="."||name=="..")return fail("Invalid replay filename");
 const auto path=paths::save("replay/"+name);
 size_t size=0;auto* bytes=static_cast<u8*>(SDL_LoadFile(path.c_str(),&size));
 if(!bytes)return fail("Selected replay file unavailable");
 std::unique_ptr<u8,decltype(&SDL_free)> owner(bytes,SDL_free);
 if(size>64*1024*1024)return fail("Replay file outside allowed size");
 return start_replay_data(value,std::vector<u8>(bytes,bytes+size));
}
bool ApplicationState::start_replay_data(const ReplayStartRequest& value,std::vector<u8> bytes){
 Replay validate;if(!validate.open(bytes.data(),u32(bytes.size())))return fail(validate.error());
 practice.clear_run();practice.replay=true;selected_replay=std::move(bytes);
 selection_player.mode_flags=(selection_player.mode_flags&~0x30u)|(value.spell_practice?0x20u:0);
 PracticeConfig candidate;const i32 practice_status=practice_replay_status(selected_replay.data(),u32(selected_replay.size()),candidate);if(practice_status<0)return fail("Malformed practice replay parameters");if(practice_status==1){
  if(!practice.enabled)return fail("Practice replay requires THPrac enabled");
  if(candidate.stage+1!=value.stage||!candidate.valid(value.difficulty)||(candidate.reisen_shield&&value.character!=3))return fail("Practice replay selection mismatch");
  practice.run=candidate;practice.active=candidate.mode==1;
 }
 selected_stage=value.stage;progress.stage=value.stage;progress.character=value.character;progress.subcharacter=value.subcharacter;progress.difficulty=value.difficulty;progress.spell_id=value.spell;progress.replay=true;progress.new_run=true;selection_player.mode_flags&=~0x300u;pending_destination=13;return true;
}
bool ApplicationState::clear_page(){auto* bank=animations.resource(19);return bank&&graphics.clear_image(graphics.texture(*bank,1))||fail(graphics.error);}
bool ApplicationState::request_page(i32 page){pending_page=page;return true;}
bool ApplicationState::upload_page(i32){auto* bank=animations.resource(19);return bank&&graphics.upload_png(graphics.texture(*bank,1),pending_png.data(),pending_png.size())||fail(graphics.error);}
bool ApplicationState::read_slot(i32 slot,std::shared_ptr<Replay>& value){
#if TH15_MULTIPLAYER
 if(multiplayer){
  // Both pickers load the rows in order on entry.
  if(slot==0)refresh_room_replays();
  value.reset();return true;
 }
#endif
return files.replay_slot(slot,value)||fail(files.error);}
bool ApplicationState::prepare_live_replay(bool cleared){
#if TH15_MULTIPLAYER
 if(multiplayer&&title){
  if(!replay||!replay->live())return fail("No live recording to save");
  title->live=replay->live();
  return prepare_room_caption(title->live->description());
 }
#endif
 if(!replay||!replay->live())return fail("No live recording to save");if(!completed_recording){replay->live()->finish(i64(std::time(nullptr)),progress.stage,cleared);completed_recording=true;}live_description=replay->live()->description();if(title)title->live=replay->live();return true;
}
bool ApplicationState::save_slot(i32 slot,const std::array<char,9>& name){
#if TH15_MULTIPLAYER
 if(multiplayer){
  const bool saved=multiplayer_replay_save&&multiplayer_replay_save(slot,name);
  refresh_room_replays();
  return saved;
 }
#endif

 if(practice.active&&replay&&replay->live()&&!replay->live()->set_practice(practice.run))return fail("Practice replay parameters unavailable");
 if(!replay||!replay->live())return fail("Replay save has no recording");ReplayCalendar date;if(!calendar(i64(std::time(nullptr)),date))return false;const auto score=scene()?scene()->battle.score.score:selection_score.score;
 const ReplayExportDetails details{score,double(frames),double(frames?frames:1),date.year,date.month,date.day,date.hour,date.minute};return files.save_replay(slot,*replay->live(),name,details)||fail(files.error);
}
bool ApplicationState::release_live_replay(){
#if TH15_MULTIPLAYER
 if(multiplayer)exiting=true;
#endif
 if(title)title->live=nullptr;return true;}
bool ApplicationState::release_transient_animations(){for(i32 bank=20;bank<24;bank++)animations.unload(bank);return true;}
bool ApplicationState::clear_title_overlay(){return animations.retire(transition_overlay)||fail(animations.error);}
bool ApplicationState::read_demo(i32 index,std::shared_ptr<Replay>& value){std::vector<u8> bytes;if(index<0||index>=3||!read("demo"+std::to_string(index)+".rpy",bytes))return fail("Original demo unavailable");value=std::make_shared<Replay>();return value->open(bytes.data(),bytes.size())||fail(value->error());}
bool ApplicationState::begin_demo(const ReplayStartRequest& value){practice.clear_run();practice.replay=true;if(!read(value.filename,selected_replay))return false;selected_stage=value.stage;progress.replay=true;progress.new_run=true;pending_destination=13;return true;}
bool ApplicationState::queue_title_music(i32 code,i32 value,const std::string& name){return request_music(0,code,value,name);}
bool ApplicationState::clear_current_wave(){audio_device.clear_current_wave();return true;}
bool ApplicationState::reset_replay_selection(){progress.replay=false;return true;}
bool ApplicationState::return_practice_transition(){progress.new_run=true;return true;}
bool ApplicationState::title_exit(i32 value){if(pending_destination==13)return true;pending_destination=value;return true;}
bool ApplicationState::fade_out_title_music(){return music_command(5);}
}
