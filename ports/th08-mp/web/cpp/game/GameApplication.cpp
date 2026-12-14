#include "GameApplication.hpp"
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
#include "../multiplayer/WorldJournal.hpp"
#endif
#include "Presentation.hpp"
#include "PresentationAudit.hpp"
#ifdef TH_MULTIPLAYER_FIXTURES
#include "../multiplayer/MotionCadenceProbe.hpp"
#endif
#include <algorithm>
#include <cstdio>
namespace th08 {
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
bool GameApplication::TitleIo::before_spells_write(){return !a.world_journal||a.world_journal->TouchTitleSpells();}
#endif
namespace {
u32 flag_bits(const TitleGameFlags& flags){u32 value;std::memcpy(&value,&flags,4);return value;}
constexpr u32 title_unlock_mask=0x38000;
void set_game_flags(TitleGameFlags& flags,u32 value){
    const auto combined=(flag_bits(flags)&title_unlock_mask)|(value&~title_unlock_mask);
    std::memcpy(&flags,&combined,4);
}
std::string replay_path(i32 slot){char path[64];
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    std::snprintf(path,sizeof(path),"replay/th8_%02d.rpyx",slot);
#else
    std::snprintf(path,sizeof(path),"replay/th8_%02d.rpy",slot);
#endif
    return path;}
}
GameApplication::GameApplication(ApplicationPlatform& p,SpriteBackend& backend)
 :platform(p),library(textures),renderer(backend),animations(session.random),ascii(animations,renderer,p),screen(chain,renderer,session.random),loading(library,animations,renderer,ascii,loading_io),statistics(ascii,p),supervisor(renderer,supervisor_io),
 title(session,library,renderer,ascii,ascii_context,p,screen,title_io),game(session,textures,library,renderer,game_io,&chain,&ascii),results(session,library,renderer,ascii,p,result_io),music(animations,renderer,ascii,p,music_io),ending(library,animations,renderer,p,ending_io){}
AnmLoaded* GameApplication::load_animation(i32 slot,const char* path){const auto bytes=platform.read(path);return library.load(slot,bytes.data(),bytes.size());}
bool GameApplication::initialize(u32 frequency){
    if(initialized)return false;failed=stopping=false;animations.invalid=false;
    const auto config=platform.read("th08.cfg"),wave=platform.read_prefix("thbgm.dat",16);
    if(!load_configuration(session.display_config,config.data(),config.size(),wave.empty()?nullptr:wave.data(),wave.size()))return false;
    if(!platform.write("th08.cfg",reinterpret_cast<const u8*>(&session.display_config),sizeof(session.display_config)))return false;
    const auto& options=session.display_config.options;library.force_16bit=options&4;renderer.vertex_buffer_disabled=options&2;renderer.depth_test_disabled=options&64;renderer.color_compositing_disabled=options&256;renderer.fog_disabled=options&1024;ascii_context.fog_disabled=renderer.fog_disabled;
    session.statistics={};session.statistics.header={fourcc('P','L','S','T'),sizeof(PlayRecord),sizeof(PlayRecord),2,0,0};
    const auto bytes=platform.read("score.dat");ScoreFile score;score.decode(bytes.data(),bytes.size());
    score.copy_chapter(fourcc('P','L','S','T'),2,&session.statistics,sizeof(session.statistics),false);score.clears(session.clears);score.practice(session.practices);score.spells(session.records);score.copy_chapter(fourcc('F','L','S','P'),1,&session.last_words,sizeof(session.last_words),true);
    std::memcpy(title.context.clears,session.clears,sizeof(session.clears));title.context.flags.isExtraUnlocked=title.context.IsExtraUnlocked();title.context.flags.isSpellPracticeUnlocked=title.context.IsSpellPracticeUnlocked();title.context.flags.isExtraUnlockedWithAllTeams=title.context.IsExtraUnlockedWithAllTeams();
    version=platform.read("th08_0100d.ver");if(version.empty())return false;
    if(!platform.has_surface(8)&&!platform.load_surface(8,"title/th08logo.jpg"))return false;
    if(!library.get(2)&&!load_animation(2,"nowloading.anm"))return false;
    show_loading({500,440,0},false);session.total_clock=platform.milliseconds();session.random.seed=u16(session.total_clock);
    if(!load_animation(0,"text.anm")||!load_animation(1,"ascii.anm")||!load_animation(3,"capture.anm"))return false;
    ascii.state.ascii=library.get(1);ascii.state.capture=library.get(3);ascii.initialize_vms(ascii_context);
    platform.apply_volume(session.display_config);if(!(options&8192))platform.start_bgm();
    statistics.context.frequency=frequency;supervisor.state.active=0;supervisor.state.target=1;bind_jobs();initialized=running=true;return !invalid();
}
void GameApplication::bind_jobs(){
    const auto bind=[&](ChainElement& job,i32 priority,bool draw,JobCallback call){job.set_callback(call);job.argument=this;chain.add(&job,priority,draw);};
    bind(supervisor_job,0,false,[](void* p){return static_cast<GameApplication*>(p)->update_supervisor();});
    bind(ascii_calc,1,false,[](void* p){auto& a=*static_cast<GameApplication*>(p);if(!a.game_attached){a.ascii.tick_popups(a.ascii_context,a.timing);a.ascii.tick_vms(false);}return JobResult::Continue;});
    bind(background_draw,0,true,[](void* p){auto& a=*static_cast<GameApplication*>(p);a.loading.background();return JobResult::Continue;});
    bind(loading_draw,2,true,[](void* p){static_cast<GameApplication*>(p)->loading.draw();return JobResult::Continue;});
    bind(fps_draw,16,true,[](void* p){auto& a=*static_cast<GameApplication*>(p);if(presentation::render_only)a.statistics.draw_text();else a.statistics.calculate(true);return JobResult::Continue;});
    bind(ascii_draw,20,true,[](void* p){auto& a=*static_cast<GameApplication*>(p);if(!a.game_attached){a.ascii.draw_strings(a.ascii_context);a.ascii.state.string_count=0;}return JobResult::Continue;});
}
void GameApplication::start_effect(){if(!transition_effect)transition_effect=screen.create(ScreenEffectType::MenuFullFade,60,0,0,0,1);}
void GameApplication::finish_effect(){if(transition_effect){transition_effect->phase=1;transition_effect->timer.set(0);transition_effect=nullptr;}}
void GameApplication::show_loading(const Vec3& p,bool capture){failed|=!loading.show(p,capture);}
void GameApplication::fade_loading(){loading.fade();finish_effect();}
bool GameApplication::enter_title(bool replay_finished){
    session.practice.menu=session.practice.accepted=false;
    music.detach();results.detach();title.detach();
    title.context.supervisor_state=1;title.context.supervisor_previous=supervisor.state.previous;
    if(replay_finished)title.context.flags.isReplay=true;
    ascii_context=AsciiContext{};ascii_context.fog_disabled=renderer.fog_disabled;timing={1,false};
    return title.attach(chain);
}
bool GameApplication::enter_game(){
    const auto target=Scene(supervisor.state.target);const bool from_title=supervisor.state.previous==i32(Scene::Title);
    const bool initial=target!=Scene::Reinitialize&&target!=Scene::SpellRestart&&target!=Scene::NextStage;
    auto& g=game.globals;
    if(from_title){const auto& c=title.context;g.stage=c.currentStage;g.difficulty=c.difficulty;g.shot=c.character;g.current_spell=c.currentSpellCardNumber;g.game_flags=flag_bits(c.flags)&~title_unlock_mask;
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
        if(session.multiplayer_session.configured){const auto& setup=session.multiplayer_session;
            // Extra uses its own stage, exactly as the native Extra title route does.
            g.stage=setup.difficulty==4?8:0;g.difficulty=setup.difficulty;g.shot=i32(setup.characters[0]);g.current_spell=-1;g.game_flags=0;
            session.random={u16(setup.seed),u16(setup.seed),0};
        }
#endif
        supervisor.state.stage=g.stage;supervisor.state.difficulty=g.difficulty;supervisor.state.practice=g.game_flags&1;}
    else if(target==Scene::Restart)g.stage=supervisor.state.stage;
    const auto request=GameplayLoad{i32(g.stage),i32(g.difficulty),g.shot,g.current_spell,g.game_flags,initial,supervisor.state.keep_resources,initial,i32(target)};
    if(from_title){
        auto& p=session.practice;p.cheats=0;p.assisted=false;p.replay=bool(g.game_flags&8);p.active=false;
        if(p.replay){const auto bytes=platform.read(title.context.replayFilename);
            // THGuiRep::State(3) already copied the replay's PRAC parameters
            // into run at the title menu. Without them (vanilla replay, an
            // unreadable block, or thprac disabled) playback is just Original;
            // attract demos never go through the replay menu and stay vanilla.
            if(!game.load_replay(bytes.data(),bytes.size())){platform.replay_error();return false;}
            p.active=p.enabled&&p.run.mode==1&&!(g.game_flags&2);
        }else p.active=p.enabled&&(g.game_flags&1)&&!(g.game_flags&2)&&p.run.mode==1&&
            (!(g.game_flags&0x4000)||practice_last_word_matches(p.run,i32(g.stage),g.current_spell));
    }
    title.detach();show_loading(from_title?Vec3{500,440,0}:Vec3{280,430,0},true);if(from_title)start_effect();
    GameplayLoad prepared=request;if((prepared.flags&0x60)>=0x40)prepared.flags=(prepared.flags&~0x60u)|0x20;
    if(!game.load(prepared,true))return false;game_attached=true;
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    if(session.multiplayer_session.configured)session.multiplayer_session.started=true;
#endif
    game.menus.context.supervisor_state=2;game.control.state.load_state=1;game.control.state.replay_mode=title.context.replayMode;game.control.state.demo_index=title.context.currentDemoReplay;
    // The platform implements the original capture request. Enable the ANM
    // pause/retry background after load() resets the menu context each stage.
    game.menus.context.lockable_backbuffer=true;
    if(target!=Scene::Reinitialize)statistics.state.rendered=statistics.state.total=0;
    synchronize();statistics.calculate(false);loading_gate=true;loading_hidden=false;return true;
}
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
bool GameApplication::restore_multiplayer_stage(const GameplayLoad& request,bool initial_ready_boundary,u32* failure,bool native_loading,u32 native_loading_frames){
    if(failure)*failure=0;
    if(!session.multiplayer_session.configured||request.stage<0||request.stage>=9||
       request.difficulty<0||request.difficulty>4||request.character<0||request.character>=12){if(failure)*failure=1;return false;}
    // The native Replay entry replaces the departing presentation scene.
    failed=false;animations.invalid=false;
    title.detach();results.detach();music.detach();
    if(game_attached){game.unload(false,true);game_attached=false;}
    supervisor.state.active=supervisor.state.target=i32(Scene::Game);
    supervisor.state.previous=i32(Scene::Game);supervisor.state.stage=u32(request.stage);
    supervisor.state.difficulty=request.difficulty;supervisor.state.practice=0;
    supervisor.state.keep_resources=false;session.practice.active=false;session.practice.replay=false;
    // Each streamed Replay entry constructs a complete native stage.
    GameplayLoad constructor=request;constructor.initial=true;constructor.keep_resources=false;
    constructor.release_resources=true;constructor.supervisor_state=i32(Scene::Game);
    restoring_multiplayer_stage=true;const bool loaded=game.load(constructor,true);restoring_multiplayer_stage=false;
    if(!loaded){if(failure)*failure=2;return false;}
    game_attached=true;session.multiplayer_session.started=true;
    results.clear_inactive_failure_for_restore();
    game.menus.context.supervisor_state=i32(Scene::Game);game.menus.context.lockable_backbuffer=true;
    // The stage header identifies the native loading input position.
    loading_gate=native_loading;loading_hidden=!native_loading;
    game.control.state.load_state=native_loading?1:0;
    game.control.state.load_frames=i32(native_loading_frames);
    failed|=invalid();synchronize();
    if(failed){if(failure)*failure=u32(3)|(u32(animations.invalid)<<8)|(u32(title.invalid())<<9)|
        (u32(results.invalid())<<10)|(u32(game.invalid())<<11)|(u32(screen.invalid())<<12);return false;}
    if(initial_ready_boundary){
        // A source's frame-zero checkpoint is captured only after its native
        // loading gate closes and one ready update/draw has initialized the
        // gameplay owners. Re-enter that native boundary before consuming
        // the first published input.
        if(session.network_frame_open){if(failure)*failure=7;return false;}
        const i32 minimum=game.globals.game_flags&8?80:30;
        // During source loading both counters advance together. The last
        // loading update leaves them at the native gate threshold; the next
        // application update closes the gate and runs the first ready tick.
        supervisor.input={};game.control.state.frames=minimum;game.control.state.load_frames=minimum;
        game.control.state.load_state=1;loading_gate=true;loading_hidden=false;
        set_spectator_playback_input(0);
        if(!update()){if(failure)*failure=4;return false;}
        if(!draw()){if(failure)*failure=5;return false;}
        if(loading_gate||!loading_hidden||game.control.state.load_state||session.network_frame_open){if(failure)*failure=6;return false;}
    }
    return true;
}
#endif
ResultContext GameApplication::result_context()const{
    const auto& g=game.globals;ResultContext c;c.character=g.shot;c.difficulty=g.difficulty;c.stage=g.stage;c.flags=g.game_flags;c.slow_mode=session.config.slow_mode;c.cheat_movement_used=platform.cheat_movement_used();c.play_frames=game.control.state.frames;c.human_frames=game.enemies.state.unfocused_frames;c.active_frames=game.enemies.state.active_frames;c.rendered_frames=statistics.state.rendered;c.total_frames=statistics.state.total;c.total_game_frames=game.enemies.state.frames;c.software_texturing=ascii_context.software_texturing;c.supervisor_state=supervisor.state.target;return c;
}
void GameApplication::leave_game(){
    if(!game_attached)return;last_game=result_context();const auto target=Scene(supervisor.state.target);const bool release=target!=Scene::Reinitialize&&target!=Scene::SpellRestart&&target!=Scene::NextStage;
    game.screen_counter=1;ascii.state.blindness_color=0;
    // thprac's everlasting-BGM lock must also cover this teardown stop: when a
    // thprac practice restart swallowed the pause-menu Stop, a raw platform stop
    // here would silence the BGM while the next play command stays swallowed.
    // On a real release the stop is unconditional, so the ElBgmTest lock/block
    // state must be dropped too: a stale lock would swallow the first play of
    // the same track in a later game.
    if(release){session.practice.el_bgm_lock=-1;session.practice.el_bgm_block=false;}
    if(release||(!(game.globals.game_flags&0x4000)&&!game.practice_bgm_stop())){platform.stop_audio();if(session.display_config.music==2)platform.midi_reset();}platform.process_sounds();
    game.unload(supervisor.state.keep_resources,release);game_attached=false;loading_gate=false;
    if(!(game.globals.game_flags&8))accumulate_play_time(session.statistics.game_time,game.menus.context.system_time,platform.milliseconds());game.menus.context.system_time=0;results.scores.update_time(platform.milliseconds());
    game.globals.game_flags&=~4u;ascii.reset();game.control.state.sticky_input=false;
    session.numbers.score=std::min(session.numbers.score,999999999u);session.numbers.display_score=session.numbers.score;timing={1,false};
}
bool GameApplication::enter_results(bool from_game){title.detach();music.detach();auto context=from_game?last_game:result_context();context.supervisor_state=from_game?6:5;return results.attach(chain,from_game?RESULT_SCREEN_ACTION_GAME_RESULTS:RESULT_SCREEN_ACTION_TITLESCREEN,context);}
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
bool GameApplication::enter_spectator_results(){
    clear_spectator_playback_input();supervisor.input={};
    supervisor.state.target=i32(Scene::GameResults);
    if(game_attached)leave_game();
    ending.detach();results.detach();
    last_game.flags&=~8u;
    supervisor.state.active=supervisor.state.target=i32(Scene::GameResults);
    return enter_results(true);
}
#endif
bool GameApplication::enter_music(){title.detach();music.context={};music.context.text=library.get(0);music.context.preload=session.display_config.options&8192;music.context.software_texturing=ascii_context.software_texturing;music.context.supervisor_state=8;return music.attach(chain);}
bool GameApplication::enter_ending(){title.detach();if(!load_animation(24,"staff01.anm"))return false;return ending.attach(chain,session,game.globals.shot,game.globals.difficulty,game.globals.stage,game.globals.game_flags);}
void GameApplication::publish_scene(){
    auto& s=supervisor.state;
    switch(Scene(s.active)){
    case Scene::Title:s.target=title.context.supervisor_state;break;
    case Scene::Game:
        s.target=game.menus.context.supervisor_state;s.stage=game.globals.stage;s.difficulty=game.globals.difficulty;s.practice=game.globals.game_flags&1;s.sticky_input=game.control.state.sticky_input;
        set_game_flags(title.context.flags,game.globals.game_flags);title.context.character=game.globals.shot;title.context.difficulty=game.globals.difficulty;title.context.currentStage=game.globals.stage;break;
    case Scene::Results:case Scene::GameResults:s.target=results.controls.context.supervisor_state;break;
    case Scene::Music:s.target=music.context.supervisor_state;break;
    default:break;
    }
}
void GameApplication::synchronize(){
    if(game_attached)timing=game.player.timing;
    animations.timing=timing;const auto& input=supervisor.input;title.input(input,timing);results.input(input,timing);music.context.keys=input.current;music.context.previous=input.previous;music.context.scrolling=input.scrolling;ending.set_input(input.current,input.previous);
    screen.context.timing=timing;screen.context.paused=game_attached&&game.paused;screen.context.retry=game_attached&&game.retrying;screen.context.terminating=!running;screen.context.transition_state=supervisor.state.target;
    auto& f=statistics.context;f.game_flags=game_attached?game.globals.game_flags:flag_bits(title.context.flags);f.paused=game_attached&&game.paused;f.frameskip=session.display_config.frameskip;f.software_texturing=ascii_context.software_texturing;
    if(game_attached){statistics.state.replay_fps=game.globals.game_flags&8?game.playback.input.timing_level:statistics.state.replay_fps;game.menus.context.timing_level=statistics.state.replay_fps;}
}
void GameApplication::finish_loading(){
    if(!loading_gate)return;
    if(!loading_hidden){const i32 minimum=game.globals.game_flags&8?80:30;if(game.control.state.load_frames<minimum)return;
        if(!spectator_playback){loading.hide();finish_effect();}loading_hidden=true;}
    if(game.globals.game_flags&0x60)return;
    game.control.state.load_state=0;game.globals.game_flags&=~512u;supervisor.state.keep_resources=false;game.screen_counter=2;loading_gate=false;
}
JobResult GameApplication::update_supervisor(){
    publish_scene();const auto result=supervisor.update();if(result!=JobResult::Continue)return result;
    synchronize();if(title.modal())return JobResult::Break;
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    // The lobby already selected every loadout. Use the native title->game
    // transition once its resources and the all-seat HELLO/READY gate are ready.
    if(session.netplay.Configured()&&(session.netplay.CanStart()||session.netplay.PreparingWorld())&&
       !session.multiplayer_session.started&&supervisor.state.active==i32(Scene::Title)&&
       title.ready_for_session())title.context.supervisor_state=i32(Scene::Game);
#endif
    if(game_attached){finish_loading();if(!game.prepare_frame(supervisor.input.current,timing.rate,timing.force_step))return JobResult::Error;}
    return invalid()?JobResult::Error:JobResult::Continue;
}
bool GameApplication::update(){
    if(!running||invalid()){
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
        last_update_result=-2;
#endif
        return false;
    }
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    if(world_journal&&!world_journal->CanAdvance()){last_update_result=-3;failed=true;return false;}
#endif
    presentation::CalculationScope presentation_tick;
    // ECL callbacks 18/28/29 write the game's persistent global time scale.
    // The browser's next presentation does not reset it to a unit timestep.
    if(game_attached)timing=game.player.timing;animations.timing=timing;
    if(title.modal()){
        title.modal_step();
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
        last_update_result=invalid()?-4:1;
#endif
        return !invalid();
    }
    platform.begin_frame();const i32 value=chain.run();publish_scene();synchronize();
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    last_update_result=value;
#endif
    if(value<=0){failed|=value<0;running=false;}failed|=invalid();return running&&!failed;
}
bool GameApplication::draw(float presentation_alpha,bool presentation_active,bool presentation_only,bool world_interpolate){
    if(!running||invalid())return false;if(title.modal())return true;
    TH08_AUDIT_FRAME(presentation_only,presentation_active?presentation_alpha:1.f);
    const auto string_count=ascii.state.string_count;const u32 ascii_color=ascii.state.color;const float ascii_scale_x=ascii.state.scale_x,ascii_scale_y=ascii.state.scale_y;const i32 ascii_gui=ascii.state.gui,ascii_selected=ascii.state.selected,ascii_space=ascii.state.space_width;const Vec2 saved_shake=renderer.shake;
    if(presentation_only&&presentation_shake_valid)renderer.shake=presentation_shake;else if(!presentation_only){presentation_shake=renderer.shake;presentation_shake_valid=true;}
    presentation::begin(presentation_alpha,presentation_active,presentation_only,world_interpolate);
#ifdef TH_MULTIPLAYER_FIXTURES
    multiplayer::motion_probe::BeginDraw(presentation::calculation_epoch,presentation::alpha,
        presentation::world_alpha,presentation::active,presentation::render_only);
#endif
    const i32 value=chain.run(true);renderer.flush();if(presentation_only){ascii.state.string_count=string_count;ascii.state.color=ascii_color;ascii.state.scale_x=ascii_scale_x;ascii.state.scale_y=ascii_scale_y;ascii.state.gui=ascii_gui;ascii.state.selected=ascii_selected;ascii.state.space_width=ascii_space;}
    TH08_AUDIT_END();
    if(!presentation_only&&value<=0){failed|=value<0;running=false;}
    if(!presentation_only){if(game_attached&&!(game.globals.game_flags&8))game.recording.input.timing_level=statistics.state.replay_fps;platform.process_sounds();}
    if(!platform.present())platform.reset_device();if(presentation_only)renderer.shake=saved_shake;presentation::end();if(!presentation_only)failed|=invalid();return running&&!failed;
}
bool GameApplication::save_score(){auto context=game_attached?result_context():last_game;return results.attach(chain,RESULT_SCREEN_ACTION_SAVE_SCORE,context);}
// ResultScreen indexes rows 0..14; replay filenames and the public save API use 1..15.
std::vector<u8> GameApplication::ResultIo::read_replay(i32 slot){const auto path=replay_path(slot+1);return a.platform.read(path.c_str());}
void GameApplication::save_replay(i32 slot,const char* name){
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    if(session.multiplayer_session.configured){
        if(!session.netplay.ReadOnly()||(session.netplay.Spectator()&&session.netplay.Retired()))failed|=!platform.save_multiplayer_replay(slot,name);
        return;
    }
#endif
    if(slot<1||slot>15||!name||!game.recording.ready())return;ReplayExportContext context;std::memcpy(context.player_name,name,std::min<std::size_t>(8,std::strlen(name)));platform.calendar(context.date,context.timestamp);
    context.rendered_frames=last_game.rendered_frames;context.total_frames=last_game.total_frames;context.human_frames=last_game.human_frames;context.active_frames=last_game.active_frames;context.cheat_movement_used=last_game.cheat_movement_used;
    const auto bytes=export_replay(game.recording,session,game.globals,context);const auto path=replay_path(slot);failed|=bytes.empty()||!platform.write(path.c_str(),bytes.data(),bytes.size());
}
void GameApplication::export_records(){char date[6]{},stamp[20]{};platform.calendar(date,stamp);const auto text=score_report(session,results.scores,stamp,platform.milliseconds());failed|=!platform.write("score.txt",reinterpret_cast<const u8*>(text.data()),text.size());}
bool GameApplication::MusicIo::load(MusicRoom& room){if(!a.platform.load_surface(0,"result/music.jpg"))return false;auto* animation=a.load_animation(23,"music00.anm");if(!animation)return false;const auto bytes=a.platform.read("sprt/musiccmt.txt");return room.initialize(*animation,bytes.data(),bytes.size(),a.session.statistics.music_unlocked);}
void GameApplication::MusicIo::release(){a.renderer.flush();a.library.release(23);a.platform.release_surface(0);}
void GameApplication::shutdown(){
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    if(world_journal)world_journal->Clear();
#endif
    if(stopping)return;stopping=true;
    if(initialized){if(game_attached){supervisor.state.target=-1;leave_game();save_score();}title.detach();results.detach();music.detach();ending.detach();platform.write("th08.cfg",reinterpret_cast<const u8*>(&session.display_config),sizeof(session.display_config));}
    finish_effect();screen.clear();chain.release();renderer.flush();platform.discard_graphics();for(i32 i=0;i<256;i++)library.release(i);platform.release_surface(8);platform.stop_audio();if(session.display_config.music==2)platform.midi_reset();game.recording.reset();initialized=running=false;
}
}

#ifndef TH_ENABLE_MULTIPLAYER_GAMEPLAY
namespace th08 {
bool GameApplication::begin_local_replay(const char* path,i32 stage){
    const auto bytes=platform.read(path);ReplayPlayback candidate;
    if(!candidate.load(bytes.data(),u32(bytes.size()))||!candidate.has_stage(stage))return false;
    const auto metadata=candidate.metadata();if(std::strlen(path)>=sizeof(title.context.replayFilename))return false;
    if(game_attached)leave_game();music.detach();results.detach();ending.detach();title.detach();
    failed=false;animations.invalid=false;running=true;supervisor.state.close_requested=false;
    auto& c=title.context;c.SetIsReplayWeird(true);std::strcpy(c.replayFilename,path);c.currentStage=stage;c.difficulty=metadata.difficulty;c.character=metadata.shot_type;c.flags.isSpellPractice=metadata.spell_number>=0;c.currentSpellCardNumber=metadata.spell_number;c.replayMode=0;c.supervisor_state=2;
    supervisor.state.active=1;supervisor.state.target=2;supervisor.state.previous=1;supervisor.state.keep_resources=false;return true;
}
}
#endif
