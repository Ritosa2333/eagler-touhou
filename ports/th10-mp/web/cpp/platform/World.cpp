#include <eagler/compiler/Intrinsics.hpp>
#include "../game/CallbackNames.hpp"
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
#include <eagler/netplay/SnapshotPolicy.hpp>
#endif
#include "World.hpp"
#include "AudioData.hpp"
#include "../game/TextFormat.hpp"
#ifdef TH_ENABLE_THPRAC
#include "../game/PracticeRuntime.hpp"
#endif
#include <new>
#include <cstdlib>
namespace th10::browser {
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
namespace {
struct SpectatorSilentAudio final:AudioCommandSink {
    void capture_effect(i32,i32,const SoundDefinition*) noexcept override{}
    void capture_stop(i32) noexcept override{}
    void capture_music(i32,i32,const char*) override{}
    bool captures_music() const noexcept override{return false;}
};
SpectatorSilentAudio spectator_silent_audio;
}
#endif
World::World(GameState& s,AnimationEngine& e,Common& c,Fonts& f,Input& i,Audio& a,Scores& records,ScreenEffects& fx):state(s),engine(e),common(c),fonts(f),input(i),audio(a),scores(records),effects(fx),backgrounds(s,e,fx,records.files),chain(&e.chain_value),replay_files(records.files,s.game.flags),replay_writer(records.files,default_calendar(),s.game,s.active_time,s.total_time,s.motion.cheat_movement_used,s.chinese),calendar(default_calendar()){engine.register_receiver(*this);
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    engine.rollback_state=nullptr;
    engine.player_view_owner=this;
    engine.player_view_alpha=[](const void* owner,const AnmVm& vm){return static_cast<const World*>(owner)->player_visual_alpha(vm);};
#endif
    engine.callback_environment.bind(callback_id::SessionUpdate,this,[](void* p,void*,i32){auto& w=*static_cast<World*>(p);return w.update_session();});
    engine.callback_environment.bind(callback_id::SessionDraw,this,[](void* p,void*,i32){auto& w=*static_cast<World*>(p);return w.actors.session->draw(w.engine.manager);});
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    engine.callback_environment.bind(callback_id::PlayerUpdate,this,[](void* p,void* player,i32){return static_cast<World*>(p)->update_player(static_cast<Player*>(player));});
    engine.callback_environment.bind(callback_id::PlayerDraw,this,[](void* p,void* player,i32){return static_cast<World*>(p)->draw_player(static_cast<Player*>(player));});
#else
    engine.callback_environment.bind(callback_id::PlayerUpdate,this,[](void* p,void*,i32){auto& w=*static_cast<World*>(p);return w.update_player();});
    engine.callback_environment.bind(callback_id::PlayerDraw,this,[](void* p,void*,i32){auto& w=*static_cast<World*>(p);return w.draw_player();});
#endif
    engine.callback_environment.bind(callback_id::BulletsUpdate,this,[](void* p,void*,i32){auto& w=*static_cast<World*>(p);return w.update_bullets();});
    engine.callback_environment.bind(callback_id::BulletsDraw,this,[](void* p,void*,i32){auto& w=*static_cast<World*>(p);return w.draw_bullets();});
    engine.callback_environment.bind(callback_id::LasersUpdate,this,[](void* p,void*,i32){auto& w=*static_cast<World*>(p);return w.update_lasers();});
    engine.callback_environment.bind(callback_id::LasersDraw,this,[](void* p,void*,i32){auto& w=*static_cast<World*>(p);return w.draw_lasers();});
    engine.callback_environment.bind(callback_id::ItemsUpdate,this,[](void* p,void*,i32){auto& w=*static_cast<World*>(p);return w.actors.session&&(w.actors.session->session_flags&0x405)?1:w.update_items();});
    engine.callback_environment.bind(callback_id::ItemsDraw,this,[](void* p,void*,i32){auto& w=*static_cast<World*>(p);return w.actors.session&&(w.actors.session->session_flags&4)?1:w.draw_items();});
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    engine.callback_environment.bind(callback_id::BombUpdate,this,[](void* p,void* bomb,i32){return static_cast<World*>(p)->update_bomb(static_cast<Bomb*>(bomb));});
#else
    engine.callback_environment.bind(callback_id::BombUpdate,this,[](void* p,void*,i32){auto& w=*static_cast<World*>(p);return w.update_bomb();});
#endif
    engine.callback_environment.bind(callback_id::EnemiesUpdate,this,[](void* p,void*,i32){auto& w=*static_cast<World*>(p);return w.update_enemies();});
    engine.callback_environment.bind(callback_id::SpellUpdate,this,[](void* p,void*,i32){auto& w=*static_cast<World*>(p);return w.update_spell();});
    engine.callback_environment.bind(callback_id::SpellBackground,this,[](void* p,void*,i32){auto& w=*static_cast<World*>(p);return w.draw_spell(false);});
    engine.callback_environment.bind(callback_id::SpellForeground,this,[](void* p,void*,i32){auto& w=*static_cast<World*>(p);return w.draw_spell(true);});
    engine.callback_environment.bind(callback_id::ReplayUpdate,this,[](void* p,void*,i32){auto& w=*static_cast<World*>(p);return w.update_replay();});
    engine.callback_environment.bind(callback_id::ReplayFrame,this,[](void* p,void*,i32){auto& w=*static_cast<World*>(p);return w.replay_frame_action();});
    engine.callback_environment.bind(callback_id::ReplayDraw,this,[](void* p,void*,i32){auto& w=*static_cast<World*>(p);return w.draw_replay();});
    engine.callback_environment.bind(callback_id::ResultsUpdate,this,[](void* p,void*,i32){auto& w=*static_cast<World*>(p);return w.update_results();});
    engine.callback_environment.bind(callback_id::ResultsDraw,this,[](void* p,void*,i32){auto& w=*static_cast<World*>(p);return w.draw_results();});
    engine.callback_environment.bind(callback_id::PopupsUpdate,this,[](void* p,void*,i32){auto& w=*static_cast<World*>(p);return w.update_popups();});
    engine.callback_environment.bind(callback_id::PopupsDraw,this,[](void* p,void*,i32){auto& w=*static_cast<World*>(p);return w.draw_popups();});
    engine.callback_environment.bind(callback_id::HintsUpdate,this,[](void* p,void*,i32){auto& w=*static_cast<World*>(p);return w.update_hints();});
    engine.callback_environment.bind(callback_id::HintsDraw,this,[](void* p,void*,i32){auto& w=*static_cast<World*>(p);return 1;});
    engine.callback_environment.bind(callback_id::BombDraw,this,[](void*,void*,i32){return 1;});
    engine.callback_environment.bind(callback_id::EffectsUpdate,this,[](void*,void*,i32){return 1;});
    engine.callback_environment.bind(callback_id::EffectsDraw,this,[](void*,void*,i32){return 1;});
    engine.callback_environment.bind(callback_id::EnemiesDraw,this,[](void*,void*,i32){return 1;});
    engine.callback_environment.bind(callback_id::HintsDraw,this,[](void*,void*,i32){return 1;});
}
World::~World(){shutdown();while(previews)release_replay(&previews->document.value);release_results_services();if(hud){hud->~Hud();std::free(hud);}std::free(cached_profile);
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    if(engine.rollback_state==rollback.get())engine.rollback_state=nullptr;
    if(engine.player_view_owner==this){engine.player_view_owner=nullptr;engine.player_view_alpha=nullptr;engine.netplay_frame=~u32(0);}
#endif
    engine.callback_environment.unbind(this);engine.unregister_receiver(*this);}
void World::select_screen(i32 screen){state.pending_screen=state.engine_flags&0x1000?2:screen;}
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
bool World::begin_netplay_frame(u32 frame){
    const auto& runtime=state.netplay_runtime;
    spectator_boss_registration_mask=0;
    spectator_activation_checkpoint_frame=Netplay::INVALID_FRAME;
    spectator_activation_checkpoint_stage=0;
    spectator_activation_checkpoint_wire.clear();
    // Exact input at this frame alone is insufficient: an earlier unconfirmed
    // prediction can still change its starting state. Rebuilt confirmed
    // prefixes, Replay and spectator frames need audio, but no undo storage.
    engine.rollback_state=nullptr;
    if(runtime.AllowsRollback()){
        if(!rollback)rollback.reset(new(std::nothrow) multiplayer::RollbackState);
        if(!rollback)return false;
        const auto decision=runtime.Prepare(frame);
        const bool capture=Netplay::NeedsRollbackSnapshot(frame,runtime.ConfirmedThroughAllRemotes(),
            decision.predictedMask,rollback_resimulating,true);
        if(!rollback->BeginFrame(*this,frame,capture))return false;
        if(capture)engine.rollback_state=rollback.get();
    }else if(rollback){
        // Mode changes belong to a new committed run, never an active frame.
        rollback.reset();
    }
    if(runtime.StagePlaybackReady()){
        engine.netplay_frame=frame;
        audio.manager.command_sink=spectator_suppress_audio?&spectator_silent_audio:nullptr;
        return true;
    }
    if(!audio_events.BeginFrame(frame)){
        engine.rollback_state=nullptr;
        if(rollback&&rollback->IsFrameOpen())rollback->EndFrame();
        return false;
    }
    engine.netplay_frame=frame;
    audio.manager.command_sink=&audio_events;return true;
}
void World::suppress_spectator_audio(bool suppress){
    spectator_suppress_audio=suppress;
    if(state.netplay_runtime.StagePlaybackReady())
        audio.manager.command_sink=suppress?&spectator_silent_audio:nullptr;
}
bool World::end_netplay_frame(){
    if(audio.manager.command_sink==&audio_events)audio.manager.command_sink=nullptr;
    if(audio.manager.command_sink==&spectator_silent_audio)audio.manager.command_sink=nullptr;
    spectator_suppress_audio=false;
    engine.rollback_state=nullptr;engine.netplay_frame=~u32(0);
    if(state.netplay_runtime.StagePlaybackReady())return true;
    const bool commands=audio_events.EndFrame();
    const bool state=!rollback||rollback->EndFrame();
    return commands&&state;
}
bool World::commit_audio(){
    const auto& runtime=state.netplay_runtime;
    // Confirmed spectator ticks write directly to the native audio manager.
    // AppLoop skips its normal queue update during multiplayer, so drain it
    // here too, including music commands during silent fast-forward.
    if(runtime.StagePlaybackReady())return audio.update()>=0;
    if(runtime.Correcting()||runtime.HasRollbackRequest())return true;
    return audio_events.CommitThrough(runtime.ConfirmedThroughAllRemotes(),
        runtime.LastSimulatedFrame(),audio.manager,[](void* context){
            auto& audio=*static_cast<Audio*>(context);audio.advance_fades();
            return audio.update()>=0;
        },&audio);
}
#endif
void World::sound(i32 id){audio.manager.queue_effect(id,0,sound_definitions);}
void World::sound(i32 id,float x){audio.manager.queue_effect_position(id,x,sound_definitions);}
AudioGame World::music(){AudioGame game{audio.manager,&scores.data,&state.configuration.display_flags,&engine.speed};
#ifdef TH_ENABLE_THPRAC
    game.practice=&state.practice;
#endif
    return game;}
u32 World::animation(AnmFile& file,i32 script,u32 tag){return engine.manager.create(file,script,tag,AnimationPlacement::WorldBack,engine,engine);}
void World::effect(AnmFile& file,i32 script,const Vec3& point){engine.manager.create_at(file,script,point,true,AnimationPlacement::WorldBack,engine,engine);}
void World::rectangle(const ScreenRect& rect,u32 color){auto renderer=engine.renderer();auto* manager=&engine.manager;const u32 colors[]={color,color,color,color};draw_screen_rectangle(rect,colors,&manager,renderer);}
void World::text(AnmVm& vm,u32 color,const char* pattern,TextAlignment alignment,const TextArgument* words,u32 count){char output[128];if(format_text(output,sizeof(output),pattern,words,count)<0)eagler::compiler::Trap();AnmText::draw(vm,color,output,alignment,fonts);}
void World::queue_text(const Vec3& point,const char* pattern,const TextArgument* words,u32 count){char output[512];if(format_text(output,sizeof(output),pattern,words,count)<0)eagler::compiler::Trap();common.value->queue(output,point,false);}
void* World::read_file(const char* name){return ResourceFiles{scores.files}.load(name,nullptr,false);}
void World::fail(){error=-1;}
void World::clear_for_dialogue(){cancel_bullets(false);cancel_lasers(0);clear_enemies(false);}
void World::show_clear_results(){show_results(true);}
bool World::create_object(SessionObject kind,i32 mode){
    switch(kind){
    case SessionObject::Replay:return create_replay(mode,state.replay_filename);
    case SessionObject::Stage:
        if(backgrounds.current==backgrounds.previous)backgrounds.current=nullptr;
        return backgrounds.create(state.current_stage->resources.background)!=nullptr;
    case SessionObject::Gui:
        if(!hud)hud=new(std::malloc(sizeof(Hud))) Hud(state,actors,engine,common,fonts,input,audio,scores,effects,*this);
        hud->controller_stage=&actors.session->replay_mode;hud->difficulty_visible=new_game;return hud->initialize();
    case SessionObject::Player:return create_player();case SessionObject::Bullets:return create_bullets();case SessionObject::Items:return create_items();case SessionObject::Lasers:return create_lasers();
    case SessionObject::Results:return create_results();case SessionObject::TextOverlay:return create_hints();case SessionObject::ScorePopups:return create_popups();case SessionObject::Enemies:return create_enemies();
    case SessionObject::Effects:return create_effects();case SessionObject::Bomb:return create_bomb();case SessionObject::Spell:return create_spell();default:return false;
    }
}
void World::destroy_object(SessionObject kind,GameSystemCallbacks* object){
    switch(kind){
    case SessionObject::Replay:destroy_replay(reinterpret_cast<Replay*>(object));break;
    case SessionObject::Stage:case SessionObject::PreviousStage:backgrounds.destroy(reinterpret_cast<Stage*>(object));break;
    case SessionObject::Gui:hud->shutdown();break;
    case SessionObject::Player:destroy_player(reinterpret_cast<Player*>(object));break;
    case SessionObject::Bullets:destroy_bullets(reinterpret_cast<EnemyBulletManager*>(object));break;
    case SessionObject::Items:destroy_items(reinterpret_cast<ItemManager*>(object));break;
    case SessionObject::Lasers:destroy_lasers(reinterpret_cast<LaserManager*>(object));break;
    case SessionObject::Results:destroy_results(reinterpret_cast<Results*>(object));break;
    case SessionObject::TextOverlay:destroy_hints(reinterpret_cast<StageHints*>(object));break;
    case SessionObject::ScorePopups:destroy_popups(reinterpret_cast<ScorePopups*>(object));break;
    case SessionObject::Enemies:destroy_enemies(reinterpret_cast<EnemyManager*>(object));break;
    case SessionObject::Effects:destroy_effects(reinterpret_cast<GameEffects*>(object));break;
    case SessionObject::Bomb:destroy_bomb(reinterpret_cast<Bomb*>(object));break;
    case SessionObject::Spell:destroy_spell(reinterpret_cast<SpellCard*>(object));break;default:break;
    }
}
#ifndef TH_NATIVE_PLATFORM
bool World::invoke(CallbackToken token,void*,i32& result){
    switch(token){
    case callback_id::SessionUpdate:result=update_session();break;case callback_id::SessionDraw:result=actors.session->draw(engine.manager);break;
    case callback_id::PlayerUpdate:result=update_player();break;case callback_id::PlayerDraw:result=draw_player();break;
    case callback_id::BulletsUpdate:result=update_bullets();break;case callback_id::BulletsDraw:result=draw_bullets();break;
    case callback_id::LasersUpdate:result=update_lasers();break;case callback_id::LasersDraw:result=draw_lasers();break;
    case callback_id::ItemsUpdate:result=actors.session&&(actors.session->session_flags&0x405)?1:update_items();break;
    case callback_id::ItemsDraw:result=actors.session&&(actors.session->session_flags&4)?1:draw_items();break;
    case callback_id::BombUpdate:result=update_bomb();break;case callback_id::EnemiesUpdate:result=update_enemies();break;
    case callback_id::SpellUpdate:result=update_spell();break;case callback_id::SpellBackground:result=draw_spell(false);break;case callback_id::SpellForeground:result=draw_spell(true);break;
    case callback_id::ReplayUpdate:result=update_replay();break;case callback_id::ReplayFrame:result=replay_frame_action();break;case callback_id::ReplayDraw:result=draw_replay();break;
    case callback_id::ResultsUpdate:result=update_results();break;case callback_id::ResultsDraw:result=draw_results();break;
    case callback_id::PopupsUpdate:result=update_popups();break;case callback_id::PopupsDraw:result=draw_popups();break;
    case callback_id::HintsUpdate:result=update_hints();break;
    // These original callback bodies intentionally return 1 without work.
    case callback_id::BombDraw:case callback_id::EffectsUpdate:case callback_id::EffectsDraw:case callback_id::EnemiesDraw:case callback_id::HintsDraw:result=1;break;
    default:return false;
    }return true;
}
#endif
}
