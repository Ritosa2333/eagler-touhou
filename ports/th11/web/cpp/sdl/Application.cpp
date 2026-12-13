#include <eagler/io/SdlReadFile.hpp>
#include <eagler/wasm/Export.hpp>
#include <eagler/presentation/Extrapolation.hpp>
#include "browser-gamepad-input.hpp"
#include "GraphicsDevice.hpp"
#include "AudioDevice.hpp"
#include "FontDevice.hpp"
#include "HostPaths.hpp"
#ifdef TH_ENABLE_THPRAC
#include "ThpracUi.hpp"
#include "../game/PracticeSections.hpp"
#if TH11_DEVELOPMENT_HARNESS
#include "../game/Localization.hpp"
#include "imgui.h"
#include "imgui_internal.h"
#endif
#endif
#include "../game/PracticeBgm.hpp"
#include "../game/MusicCatalog.hpp"
#include "../game/RuntimeHost.hpp"
#include "../game/GameSession.hpp"
#include "../game/FrameStatistics.hpp"
#include "../game/AnmRenderer.hpp"
#include <SDL3/SDL.h>
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#include <emscripten/html5.h>
#else
#include <eagler/io/OutputPath.hpp>
#include <eagler/audio/LauncherVolume.hpp>
#include "Host.hpp"
#include <eagler/presentation/SdlPresentationPacer.hpp>
#include <eagler/presentation/SdlSwapInterval.hpp>
#ifdef __ANDROID__
#include <eagler/presentation/SdlAndroidLifecycle.hpp>
#include "TouchHost.hpp"
#endif
#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/input/SdlWindowInput.hpp>
#include <eagler/input/LauncherGamepad.hpp>
#ifdef EAGLER_NATIVE_TOUCH
#include <eagler/input/NativeTouch.hpp>
#include <eagler/thprac/PracticeMobilePanels.hpp>
#endif
#include <fstream>
#define EMSCRIPTEN_KEEPALIVE
#endif
#include "../../../portable/sdl/FrameCadence.hpp"
#include "../../../portable/sdl/PresentationCadence.hpp"
#include "../game/HighRefresh.hpp"
#include "../game/PresentationAudit.hpp"
#include "../../../portable/input/TouchController.hpp"
#include <eagler/thprac/PracticePointer.hpp>
#include <algorithm>
#ifdef __EMSCRIPTEN__
EM_JS(int, th11_browser_keyboard, (), { return typeof Module["resetBrowserKeyboard"] === "function"; });
EM_JS(void, th11_reset_browser_keyboard, (), { Module["resetBrowserKeyboard"]?.(); });
EM_JS(void, th11_browser_frame, (int ok,double milliseconds,unsigned ticks), { Module["onGameFrame"]?.(ok,milliseconds,ticks); });
EM_JS(int, th11_limit_presentation_to_60, (), { return Module["eaglerOptions"]?.limitPresentationTo60 ? 1 : 0; });
#else
static bool th11_browser_keyboard(){return false;}
static void th11_reset_browser_keyboard(){eagler::input::Keyboard().Clear();}
static bool th11_limit_presentation_to_60(){return th11::desktop::options().limit;}
#endif
#include <vector>
#include <string>
#include <cstdlib>
#include <ctime>
#include <cstdio>

namespace th11::sdl {
namespace {
struct Application:StageResourceEffects {
    GraphicsDevice graphics;
    AudioDevice audio;
#ifdef TH_ENABLE_THPRAC
    PracticeBgm practice_bgm;
#endif
    FontDevice fonts{graphics};
    GameResources resources;
    GameSession session;
    FrameStatistics frame_statistics;
    // Display-rate readout. Counted once per visible frame (the presentation
    // pass when high refresh is active), never per simulation tick.
    double presentation_origin=0;u32 presentation_frames=0;float presentation_fps=0;
    AsciiText frame_text{session.resources.core.ascii};
    AnmRenderer renderer;
    std::vector<u8> archive;
    std::vector<u8> saved_score_state,saved_config_state;
    bool initialized=false,platform_prepared=false;
    AnmResource loading_signature;
    AnmManager loading_animations;
    AnmVm* loading_credit=nullptr;
    std::string error;

    Application():renderer(graphics) {session.resources.effects=this;}
    void reset_frame_window(){frame_statistics.window_start=double(SDL_GetTicks())*.001;frame_statistics.frames=0;}
    bool read_file(const char* path,std::vector<u8>& data,u32 limit){
        return eagler::io::ReadSdlFile(sdl_host_path(path).c_str(),data,limit);
    }
    bool write_file(const char* name,const std::vector<u8>& data){
        const auto path=sdl_host_path(name);
        const auto temporary=path+".tmp";SDL_IOStream* io=SDL_IOFromFile(temporary.c_str(),"wb");
        if(!io){error="Unable to create save file";return false;}
        const bool written=SDL_WriteIO(io,data.data(),data.size())==data.size();const bool closed=SDL_CloseIO(io);
        if(!written||!closed||!SDL_RenamePath(temporary.c_str(),path.c_str())){error="Unable to finish save file";return false;}return true;
    }
    bool save_scores(){
        if(!initialized)return true;
        if(!session.title)session.scores.write_records(session.spell_records,session.clear_records);
        std::vector<u8> state;state.reserve(7*0x68d4+0x448);
        for(const auto& character:session.scores.characters)state.insert(state.end(),character.begin(),character.end());
        state.insert(state.end(),session.scores.settings.begin(),session.scores.settings.end());
        if(state!=saved_score_state){std::vector<u8> data;if(!session.scores.save(data)){error="Unable to encode scores";return false;}
            if(!write_file("/save/scoreth11.dat",data))return false;saved_score_state=std::move(state);}
        const auto& cfg=session.config.bytes;std::vector<u8> config(cfg.begin(),cfg.end());
        if(config!=saved_config_state){if(!write_file("/save/th11.cfg",config))return false;saved_config_state=std::move(config);}
        return true;
    }
    bool save_replay(u32 slot,const char* name){
        if(slot>99||!name||std::strlen(name)>8)return false;std::vector<u8> data;
        if(!session.save_replay(name,data,true,frame_statistics.slowdown())){error="No active recording to save";return false;}
        const bool touch=session.recording.uses_touch();char path[80];std::snprintf(path,sizeof(path),"/save/replay/th11_%.2u.%s",slot,touch?"rpyx":"rpy");
        if(!write_file(path,data))return false;
        std::snprintf(path,sizeof(path),"/save/replay/th11_%.2u.%s",slot,touch?"rpy":"rpyx");SDL_RemovePath(sdl_host_path(path).c_str());return true;
    }
    bool filter_practice_music(PracticeBgmEvent event,int id=0){
#ifdef TH_ENABLE_THPRAC
        const auto& p=session.practice;
        return p.enabled&&practice_bgm.filter(event,id,p.everlasting_bgm&&!session.state.replay&&p.active&&p.run.section,session.state.practice);
#else
        return false;
#endif
    }
    bool practice_music_skip_intro()const{
#ifdef TH_ENABLE_THPRAC
        return session.practice.enabled&&session.practice.active&&session.practice.run.section;
#else
        return false;
#endif
    }
    bool stage_music_held()const{return session.state.stage==6&&session.battle&&session.battle->frame<300&&!session.state.demo&&!practice_music_skip_intro();}
    bool play_stage_music(u32 stage){
        if(session.state.demo)return true;
        bool boss=false;
#ifdef TH_ENABLE_THPRAC
        const auto& p=session.practice.run;
        boss=session.practice.enabled&&session.practice.active&&p.section>0&&p.section<10000&&!p.dlg&&practice_sections[p.section].bgm;
#endif
        if(!filter_practice_music(PracticeBgmEvent::Other)&&!audio.music(stage_music(stage,boss))){error=audio.error;return false;}
        audio.pause_music(stage==6&&!practice_music_skip_intro());return true;
    }
    void pause_music(bool paused){if(!filter_practice_music(paused?PracticeBgmEvent::Pause:PracticeBgmEvent::Resume))audio.pause_music(paused);}
    bool pause(){if(!session.pause())return false;if(!stage_music_held())pause_music(true);return true;}
    bool resume(){if(!session.resume())return false;if(!stage_music_held())pause_music(false);return true;}
    bool audio_events(){
        if(session.ending){auto& ending=*session.ending;for(const auto sound:ending.sounds)audio.effects.enqueue(sound);
            if(ending.music_request>=0){audio.pause_music(false);if(!audio.music(ending.music_request)){error=audio.error;return false;}}
            if(ending.music_fade>=0)audio.fade_music(ending.music_fade);
        }
        if(session.pause_menu){for(const auto sound:session.pause_menu->sounds)audio.effects.enqueue(sound);session.pause_menu->sounds.clear();}
        if(session.title){
            for(const auto sound:session.title->sounds)audio.effects.enqueue(sound);
            if(session.title->music_pause)audio.pause_music(true);
            if(session.title->music_request>=0){audio.pause_music(false);if(!audio.music(session.title->music_request)){error=audio.error;return false;}}
            if(session.title->volume_changed){
                audio.music_volume=session.config.music_volume();
                audio.effects.master_volume=session.config.sound_volume();
                audio.refresh_volume();
#ifndef __EMSCRIPTEN__
                eagler::audio::launcherVolume.Commit(audio.music_volume,audio.effects.master_volume);
#endif
            }
            session.title->sounds.clear();
        }
        if(!session.battle)return true;
        for(const auto& event:session.battle->events){
            switch(event.kind){
            case BattleEventKind::Sound:
                if(event.positional)audio.effects.positioned(event.value,event.position.x);else audio.effects.enqueue(event.value);
                break;
            case BattleEventKind::StopSound:audio.effects.stop(event.value);break;
            case BattleEventKind::StageMusic:if(!play_stage_music(event.value))return false;break;
            case BattleEventKind::BossMusic:
                if(!filter_practice_music(PracticeBgmEvent::Play,stage_music(event.value,true))&&!audio.music(stage_music(event.value,true))){error=audio.error;return false;}break;
            case BattleEventKind::MusicResume:pause_music(false);break;
            case BattleEventKind::MusicFade:audio.fade_music(i32(event.position.x*60.f));break;
            default:break;
            }
        }
        session.battle->events.clear();return true;
    }
    bool text_events(){
        if(session.ending){renderer.flush();for(const auto& request:session.ending->text_requests){auto* vm=session.animations.find(request.animation);if(vm&&!fonts.text(*vm,request)){error=fonts.error;return false;}}session.ending->text_requests.clear();}
        if(session.title){renderer.flush();for(const auto& request:session.title->text_requests){auto* vm=session.animations.find(request.animation);if(vm&&!fonts.text(*vm,request)){error=fonts.error;return false;}}session.title->text_requests.clear();}
        if(!session.battle)return true;
        renderer.flush();
        for(const auto& request:session.battle->dialogue_text_requests){auto* vm=session.animations.find(request.animation);if(vm&&!fonts.text(*vm,request)){error=fonts.error;return false;}}
        session.battle->dialogue_text_requests.clear();return true;
    }
    bool prepare(StageResources& stage)override{
        renderer.flush();
        for(auto* file:{&stage.background,&stage.logo,&stage.enemies})if(!graphics.preload(*file)){error=graphics.error;return false;}
        return true;
    }
    void release(StageResources& stage)override{
        renderer.flush();renderer.invalidate();
        for(auto* file:{&stage.background,&stage.logo,&stage.enemies})graphics.unload(*file);
    }
    bool prepare_animation(AnmResource& file)override{renderer.flush();return graphics.preload(file);}
    void release_animation(AnmResource& file)override{renderer.flush();renderer.invalidate();graphics.unload(file);}
    bool read_replay(const std::string& path,std::vector<u8>& bytes)override{return read_file(path.c_str(),bytes,64*1024*1024);}

    bool read_archive() {
        SDL_IOStream* io=SDL_IOFromFile(sdl_host_path("/th11.dat").c_str(),"rb");
        if(!io){error="Unable to open /th11.dat";return false;}
        const Sint64 size=SDL_GetIOSize(io);
        if(size<=0||size>256*1024*1024){SDL_CloseIO(io);error="Invalid th11.dat size";return false;}
        archive.resize(size_t(size));
        const size_t got=SDL_ReadIO(io,archive.data(),archive.size());
        SDL_CloseIO(io);
        if(got!=archive.size()){error="Unable to read /th11.dat";return false;}
        return resources.open_archive(archive.data(),u32(archive.size()));
    }

    bool prepare_platform(){
        if(platform_prepared)return true;
#ifdef TH_ENABLE_THCRAP
        RuntimeHost::file_reader = [](const char* path, std::vector<u8>& bytes, std::size_t limit) {
            bool oversized;
            if (eagler::io::ReadSdlFile(sdl_host_path(path).c_str(), bytes, limit, &oversized))
                return RuntimeHost::FileResult::Read;
            return oversized ? RuntimeHost::FileResult::Oversized : RuntimeHost::FileResult::Missing;
        };
#endif
        bool unsynchronized=false;
#ifndef __EMSCRIPTEN__
        const auto& options=desktop::options();
        unsynchronized=options.no_vsync||options.logic_only||(options.playback()&&!options.pace_replay);
#endif
        if(!graphics.initialize(unsynchronized)){error=graphics.error;return false;}
        if(!read_archive()){if(error.empty())error=resources.error();return false;}
        platform_prepared=true;return true;
    }
    void release_loading(){renderer.invalidate();loading_animations.clear();loading_credit=nullptr;graphics.unload(loading_signature);graphics.release_startup_branding();}
    bool prepare_loading(){
        release_loading();
        if(!prepare_platform()||!resources.open_anm("sig.anm",loading_signature)||!graphics.preload(loading_signature)){
            if(error.empty())error=graphics.error.empty()?resources.error():graphics.error;return false;
        }
        loading_credit=loading_animations.create(loading_signature,0,1,0);
        if(!loading_credit){error="Startup signature animation failed";return false;}
        return draw_loading(1);
    }
    bool draw_loading(u32 frames){
        if(!loading_credit)return false;
        for(u32 i=0;i<std::min(frames,120u);++i)if(!loading_animations.update(false)||!loading_animations.update(true)){error="Startup signature update failed";return false;}
        session.compositor.reset_cameras(false);renderer.viewport={0,0,640,480,0,1};
        renderer.invalidate();if(!renderer.select_target(nullptr,0)||!renderer.clear_target(0xff000000))return false;
        renderer.set_camera(session.compositor.full_camera,true);
        for(u32 layer=0;layer<31;++layer){
            if(renderer.draw_layer(loading_animations.layer_first(layer))==-2){error="Startup signature draw failed";return false;}
        }
        // This isolated manager contains only sig.anm and its background children.
        // Finish those children before drawing the credit, including the build
        // timestamp outside the central signature panel. Keep the same fade tint.
        renderer.flush();graphics.draw_startup_branding(loading_credit->color);
        renderer.flush();graphics.present();return true;
    }
    bool initialize() {
        if(initialized){if(!audio.initialize(resources)){error=audio.error;return false;}return true;}
        if(!prepare_platform())return false;
        if(!audio.initialize(resources)){error=audio.error;return false;}
        if(!fonts.initialize()){error=fonts.error;return false;}
#ifdef TH_ENABLE_THPRAC
#ifdef __EMSCRIPTEN__
        session.practice.enabled=EM_ASM_INT({return Module.eaglerOptions?.thpracEnabled?1:0;})!=0;
#else
        session.practice.enabled=desktop::options().practice;
#endif
        if(!browser::ThpracUi::initialize()){error="Unable to initialize TH11 thprac font/UI";return false;}
#endif
        SDL_CreateDirectory(sdl_host_path("/save/replay").c_str());
        if(SDL_GetPathInfo(sdl_host_path("/save/scoreth11.dat").c_str(),nullptr)){std::vector<u8> saved;if(!read_file("/save/scoreth11.dat",saved,4*1024*1024)||!session.load_scores(saved.data(),u32(saved.size()))){error="Invalid scoreth11.dat: "+session.scores.error;return false;}}
        if(SDL_GetPathInfo(sdl_host_path("/save/th11.cfg").c_str(),nullptr)){std::vector<u8> saved;if(!read_file("/save/th11.cfg",saved,60)||!session.config.open(saved.data(),u32(saved.size()))){error="Invalid th11.cfg";return false;}saved_config_state=saved;}
#ifndef __EMSCRIPTEN__
        auto music=session.config.music_volume(),effects=session.config.sound_volume();
        eagler::audio::launcherVolume.Load(music,effects);
        session.config.set_volumes(u8(music),u8(effects));
#endif
        audio.music_volume=session.config.music_volume();audio.effects.master_volume=session.config.sound_volume();audio.refresh_volume();
        session.recording_timestamp=u64(std::time(nullptr));
        if(!session.open_title(resources,true)){error=session.error;return false;}
        auto& core=session.resources.core;
        for(AnmResource* file:{&core.text,&core.ascii,&core.bullet,&core.enemy,&core.front,&core.title,&core.title_variant,&core.players[0],&core.players[1]})
            if(!graphics.preload(*file)){error=graphics.error;return false;}
        renderer.viewport={0,0,640,480,0,1};
        // GameBattle's STD owner creates backdrop VMs and publishes its camera.
        frame_statistics.window_start=double(SDL_GetTicks())*.001;
        initialized=true;return audio_events()&&text_events();
    }

    bool restart(u32 stage=1,i32 character=0,i32 subtype=0,i32 difficulty=1) {
        if(!initialize())return false;
        if(!save_scores())return false;session.recording_timestamp=u64(std::time(nullptr));
        renderer.invalidate();
        auto& core=session.resources.core;
        for(AnmResource* file:{&core.text,&core.ascii,&core.bullet,&core.enemy,&core.front,&core.title,&core.title_variant,&core.players[0],&core.players[1]})graphics.unload(*file);
        if(session.resources.stage)for(AnmResource* file:{&session.resources.stage->background,&session.resources.stage->logo,&session.resources.stage->enemies})graphics.unload(*file);
        if(!session.begin(resources,stage,character,subtype,difficulty,false)){error=session.error;return false;}
        frame_statistics.reset_run();
        for(AnmResource* file:{&core.text,&core.ascii,&core.bullet,&core.enemy,&core.front,&core.title,&core.title_variant,&core.players[0],&core.players[1],&session.resources.stage->background,&session.resources.stage->logo,&session.resources.stage->enemies})
            if(!graphics.preload(*file)){error=graphics.error;return false;}
        if(!play_stage_music(session.state.stage))return false;
        return audio_events()&&text_events();
    }

    bool tick(u32 held,bool pause_key=false,bool draw=true) {
        if(!initialize())return false;
        const auto before=session.state.phase;
        const GameSessionInput input{held,0,0,pause_key,bool(held&0x100),bool(held&0x2),frame_statistics.fps};
        if(!session.update(input)){error=session.error;return false;}
        presentation_audit::simulation_tick();
        presentation_audit::sample_state(session);
        const auto after=session.state.phase;
        if(before!=GameSessionPhase::title&&after==GameSessionPhase::title)filter_practice_music(PracticeBgmEvent::Stop);
        if(before!=GameSessionPhase::stage&&after==GameSessionPhase::stage&&session.state.frame==0)frame_statistics.reset_run();
        if(session.pause_menu)session.pause_menu->slowdown=frame_statistics.slowdown();
        if(session.title&&session.title->screen==TitleScreen::Results)session.title->result_slowdown=frame_statistics.slowdown();
        if(before!=GameSessionPhase::stage&&after==GameSessionPhase::stage){
            if(before==GameSessionPhase::paused&&session.state.frame!=0){if(!stage_music_held())pause_music(false);}
            else{audio.effects.reset();if(!play_stage_music(session.state.stage))return false;}
        }
        if(before!=GameSessionPhase::paused&&after==GameSessionPhase::paused&&!stage_music_held())pause_music(true);
        if(before!=GameSessionPhase::game_over&&after==GameSessionPhase::game_over){session.pause_menu->timestamp=u64(std::time(nullptr));audio.pause_music(false);if(!audio.music(17)){error=audio.error;return false;}}
        if(before==GameSessionPhase::ending&&session.title)session.title->result_timestamp=u64(std::time(nullptr));
        if(session.title&&session.title->replay_scan_requested)scan_replays();
        if(session.title&&session.title->screen==TitleScreen::ReplaySave){auto& menu=*session.title;
            if(menu.substate==3&&!menu.pending_replay){const u64 stamp=u64(std::time(nullptr));std::memcpy(session.recording.header.data()+12,&stamp,8);auto entry=std::make_shared<ReplayMenuEntry>();
                if(!session.save_replay("        ",entry->file,true,frame_statistics.slowdown())||!entry->replay.open(entry->file.data(),u32(entry->file.size()))){error="Completed replay metadata unavailable";return false;}menu.pending_replay=std::move(entry);
            }
            if(menu.replay_save_requested){if(!save_replay(menu.replay_file+1,menu.entered_name.data()))return false;menu.replay_save_requested=false;menu.pending_replay.reset();scan_replays();if(!save_scores())return false;}
        }
        if(session.pause_menu){auto& menu=*session.pause_menu;
            if(menu.capture_requested){
                auto* vm=session.animations.find(menu.background_animation);if(!vm||!vm->sprite||!vm->resource){error="Pause screenshot sprite missing";return false;}
                const auto& sprite=*vm->sprite;const u32 target=graphics.texture(*vm->resource,sprite.texture);renderer.flush();
                const i32 from[]={32,16,416,464},to[]={i32(sprite.x),i32(sprite.y),i32(sprite.x+sprite.width),i32(sprite.y+sprite.height)};
                if(!graphics.backend.resample(GraphicsDevice::screen,from,target,to,nullptr,0,0)){error="Pause GPU capture failed";return false;}
                graphics.changed(target);renderer.invalidate();menu.capture_requested=false;
            }
            if(menu.scan_requested)scan_replays();
            if(menu.recording_metadata_requested){menu.timestamp=u64(std::time(nullptr));std::memcpy(session.recording.header.data()+12,&menu.timestamp,8);}
            if(menu.save_requested){if(!save_replay(menu.cursor.selected+1,menu.entered_name.data()))return false;menu.save_requested=false;scan_replays();if(!save_scores())return false;}
        }
        if(session.battle&&after==GameSessionPhase::stage&&!session.battle->spell_timing.update(session.battle->spell_flags,session.battle->spells.frame_count,double(SDL_GetTicks())*.001,session.state.replay)){error="Invalid spell timing state";return false;}
        if(!audio_events()||!text_events())return false;
        if(!audio.update()){error=audio.error;return false;}audio.pump();
        frame_statistics.sample(double(SDL_GetTicks())*.001,after==GameSessionPhase::stage&&session.battle&&session.battle->stage_active&&!session.state.replay);
        if(draw)return draw_session();
        session.skip_draw();
        return true;
    }
    void presentation_frame(double seconds){
        if(!presentation_origin)presentation_origin=seconds;
        ++presentation_frames;
        const double elapsed=seconds-presentation_origin;
        if(elapsed<.5)return;
        presentation_fps=float(double(presentation_frames)/elapsed);
        presentation_origin=seconds;presentation_frames=0;
    }
    void reset_presentation_frames(){presentation_origin=0;presentation_frames=0;presentation_fps=0;}
    bool draw_session(){
        if(presentation_audit::enabled()){
            if(high_refresh::render_only)presentation_audit::begin_sample(high_refresh::alpha);
            else presentation_audit::begin_reference();
        }
        // TH10 behavior: the on-screen counter follows the presented frames, so
        // a 120/144 Hz display reads 120/144 while logic stays at 60.
        const float shown=high_refresh::render_only&&presentation_fps>0?presentation_fps:frame_statistics.fps;
        frame_text.clear();const auto label=frame_statistics.label(shown);frame_text.add(label.text.c_str(),label.position,label.style);
        if(high_refresh::render_only)presentation_frame(double(SDL_GetTicks())*.001);
        if(!session.draw(renderer,&frame_text)){error=session.error;presentation_audit::end_frame();return false;}
#ifdef TH_ENABLE_THPRAC
        renderer.flush();browser::ThpracUi::render(session,graphics.backend);
#endif
        presentation_audit::end_frame();
        graphics.present();
        return true;
    }
    // Display-only Draw transaction. Simulation, input, RNG, audio and
    // Replay/recording cursors are untouched; the only state written here is
    // the temporary presentation window owned by GameSession/Stage.
    bool presentation_draw(float alpha,bool interpolate,bool world_interpolate){
        high_refresh::begin(alpha,interpolate,true,world_interpolate);
        const bool ok=draw_session();
        high_refresh::end();
        return ok;
    }
    bool return_to_title(){
        if(!save_scores())return false;
        if(!session.return_to_title()){error=session.error;return false;}
        filter_practice_music(PracticeBgmEvent::Stop);
        audio.effects.reset();return true;
    }
    void scan_replays(){
        if(!session.title&&!session.pause_menu)return;
        auto load=[&](u32 slot,const std::string& path){std::vector<u8> bytes;if(!read_file(path.c_str(),bytes,64*1024*1024))return;
            auto entry=std::make_shared<TitleMenu::ReplayEntry>();if(!entry->replay.open(bytes.data(),u32(bytes.size())))return;
            entry->path=path;entry->replay.retain_metadata();if(session.title)session.title->replay_files[slot]=std::move(entry);else if(slot<25)session.pause_menu->replay_files[slot]=std::move(entry);};
        for(u32 slot=0;slot<25;++slot){char path[80];std::snprintf(path,sizeof(path),"/save/replay/th11_%.2u.rpy",slot+1);load(slot,path);load(slot,std::string(path)+"x");}
        if(session.title&&session.title->screen==TitleScreen::Replays){std::vector<std::string> names;
            SDL_EnumerateDirectory(sdl_host_path("/save/replay").c_str(),[](void* context,const char*,const char* filename){
                const std::string n=filename;
                if(n.size()>=15&&n.rfind("th11_ud",0)==0&&(n.substr(11)==".rpy"||n.substr(11)==".rpyx"))
                    static_cast<std::vector<std::string>*>(context)->push_back(n);
                return SDL_ENUM_CONTINUE;
            },&names);
            std::sort(names.begin(),names.end());for(u32 i=0;i<names.size()&&i<50;++i)load(25+i,"/save/replay/"+names[i]);}
        if(session.title&&session.title->screen==TitleScreen::Replays)session.title->replay_scan_complete();
    }
};
Application app;
struct Key {const char* code;const char* sdl;u32 scan,vk;bool hosted=false;SDL_Scancode native=SDL_SCANCODE_UNKNOWN;};
#include "../../../portable/input/KeyboardMap.inc"
touhou::input::TouchController gestures;
eagler::thprac::PracticePointer practice_pointers;
touhou::sdl::FrameCadence cadence;
#ifdef TH_ENABLE_THPRAC
th11::PracticeCadence practice_cadence;
#endif
touhou::sdl::PresentationCadence presentation;
touhou::sdl::PresentationGate presentation_gate;
unsigned presentation_draws=0;
bool running=false,suspended=false;u32 loop_epoch=0;double previous_frame=-1;
#ifndef __EMSCRIPTEN__
bool closing=false;
bool window_closed(const SDL_Event& event){return event.type==SDL_EVENT_QUIT||event.type==SDL_EVENT_WINDOW_CLOSE_REQUESTED;}
#endif
std::array<u8,256> previous_scans{};
SDL_Joystick* controller=nullptr;
void add_controller(SDL_JoystickID id){
    if(!eagler::input::ClaimGamepad(id)&&!controller)controller=SDL_OpenJoystick(id);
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
    for(int i=0;i<count;++i)add_controller(ids[i]);SDL_free(ids);
}

u32 sample_controller(){
    if(app.session.title)app.session.title->controller_buttons=0;
    if(!controller)return 0;std::array<u8,128> buttons{};
    for(int i=0;i<std::min(128,SDL_GetNumJoystickButtons(controller));++i)if(SDL_GetJoystickButton(controller,i)){
        buttons[i]=128;if(i<32&&app.session.title)app.session.title->controller_buttons|=1u<<i;
    }
    const auto axis=[&](int index){const int value=index<SDL_GetNumJoystickAxes(controller)?SDL_GetJoystickAxis(controller,index):0;return i32(std::floor((value<0?value/32768.:value/32767.)*1000+.5));};
    i32 x=axis(0),y=axis(1);const auto hat=SDL_GetNumJoystickHats(controller)?SDL_GetJoystickHat(controller,0):0;
    if(hat&SDL_HAT_LEFT)x=-1000;if(hat&SDL_HAT_RIGHT)x=1000;if(hat&SDL_HAT_UP)y=-1000;if(hat&SDL_HAT_DOWN)y=1000;
    return controller_keys(0,buttons.data(),u32(buttons.size()),x,y,app.session.config.bytes.data());
}
touhou::input::TouchState touch_state(){
    touhou::input::TouchState s;auto& session=app.session;
    if(session.state.phase==GameSessionPhase::ending){s.context=2;return s;}
    if(session.state.phase!=GameSessionPhase::stage||!session.battle||!session.battle->player)return s;
    if(session.state.replay){s.context=3;return s;}
    const auto& player=*session.battle->player;const auto& p=player.motion.state;
    s.context=session.battle->dialogue&&session.battle->dialogue->active?2:1;s.instance=int(session.state.stage);s.ready=player.state.life_state==1;
    s.x=p.position.x;s.y=p.position.y;s.fast=float(p.normal_speed)/128;s.slow=float(p.focus_speed)/128;
    s.min_x=-184;s.max_x=184;s.min_y=32;s.max_y=432;return s;
}
void clear_inputs(){
    practice_pointers.reset();
#ifdef TH_ENABLE_THPRAC
    browser::ThpracUi::cancel_pointer();
    app.session.practice.input.reset();
#endif
    th11_reset_browser_keyboard();SDL_ResetKeyboard();for(auto& k:keyboard_map)k.hosted=false;previous_scans.fill(0);gestures.reset();if(app.session.battle)app.session.battle->player_input.movement.touch_mode=0;
}
#ifdef EAGLER_NATIVE_TOUCH
void sync_touch(){
    if(!eagler::touch::Configured())return;
    const auto c=eagler::touch::Sample();
    gestures.enabled=c.enabled;gestures.unlimited=c.mode==1;
    gestures.two_finger=c.twoFinger;gestures.double_tap=c.doubleTap;gestures.sensitivity=c.sensitivity;
    if(gestures.set_mode(c.mode)&&app.session.battle)app.session.battle->player_input.movement.touch_mode=0;
    gestures.controls(c.fire,c.focus,c.bomb,c.escape,c.joystickX,c.joystickY);
}
#endif
void touch_event(int type,int id,float x,float y){
#ifdef EAGLER_NATIVE_TOUCH
    sync_touch();
#endif
    if(unsigned(type)>2||!std::isfinite(x)||!std::isfinite(y))return;
#ifdef TH_ENABLE_THPRAC
    // Same normalized direct-touch -> native ImGui bridge as TH08/TH10.
    // Both the launcher carrier and canvas-origin SDL fingers enter here.
    if(type==0&&practice_pointers.route(1,id,false))browser::ThpracUi::cancel_pointer();
    using Route=eagler::thprac::PracticePointer::TouchRoute;
    const auto decision=practice_pointers.route_touch(type,id,type==0&&browser::ThpracUi::captures_pointer(x*640.f,y*480.f),type==0&&browser::ThpracUi::passive_pointer(x*640.f,y*480.f),x*640.f,y*480.f);
    if(decision.route==Route::Pending)return;
    if(decision.route==Route::Tap){browser::ThpracUi::mouse(1,decision.x,decision.y);browser::ThpracUi::mouse(2,x*640.f,y*480.f);return;}
    if(decision.route==Route::Ui){browser::ThpracUi::mouse(type==0?1:type==1?0:2,x*640.f,y*480.f);return;}
    if(decision.route==Route::BeginGame)gestures.pointer(0,id,decision.x/640.f,decision.y/480.f,SDL_GetTicks(),touch_state(),false);
#endif
    gestures.pointer(type,id,x,y,SDL_GetTicks(),touch_state(),false);
}
void cancel_touch(){
    practice_pointers.reset();
#ifdef TH_ENABLE_THPRAC
    browser::ThpracUi::cancel_pointer();
#endif
    gestures.cancel_transient();if(app.session.battle)app.session.battle->player_input.movement.touch_mode=0;
}
bool sample_and_tick(){
#ifdef EAGLER_NATIVE_TOUCH
    const auto& practice=app.session.practice;
    if(eagler::touch::SetGameState(app.session.state.replay,practice.enabled,practice.menu))cancel_touch();
    eagler::thprac::mobile::update(eagler::touch::PracticePanelsEnabled(),eagler::touch::PracticePanelsVisible());
    bool android_back=false;
#endif
    SDL_Event event;while(SDL_PollEvent(&event)){
        if(!eagler::input::IsGameWindowEvent(event))continue;
#ifndef __EMSCRIPTEN__
        if(window_closed(event)){closing=true;return true;}
        eagler::input::Keyboard().Handle(event);
        eagler::input::Gamepads().Handle(event);
#endif
#ifdef EAGLER_NATIVE_TOUCH
        if(eagler::touch::ProcessEvent(event,touch_event))continue;
        if(event.type==SDL_EVENT_FINGER_CANCELED||event.type==SDL_EVENT_WINDOW_PIXEL_SIZE_CHANGED){
            eagler::touch::Cancel();cancel_touch();continue;
        }
        if(event.type==SDL_EVENT_WINDOW_FOCUS_LOST)eagler::touch::Cancel();
        if(event.type==SDL_EVENT_KEY_DOWN&&event.key.key==SDLK_AC_BACK&&!event.key.repeat){android_back=true;continue;}
#endif
#ifdef TH_ENABLE_THPRAC
        browser::ThpracUi::process_event(event);
#endif
#ifdef EAGLER_NATIVE_TOUCH
        if(!eagler::touch::Configured())
#endif
        {
            // Canvas gestures belong to SDL; the host bridge handles only gestures
            // originating outside it. Match TH08/TH10's native finger-event path.
            if(event.type==SDL_EVENT_FINGER_CANCELED){cancel_touch();continue;}
            if(event.type==SDL_EVENT_FINGER_DOWN||event.type==SDL_EVENT_FINGER_MOTION||event.type==SDL_EVENT_FINGER_UP)
                touch_event(event.type==SDL_EVENT_FINGER_DOWN?0:event.type==SDL_EVENT_FINGER_MOTION?1:2,
                            int(event.tfinger.fingerID),event.tfinger.x,event.tfinger.y);
        }
        if(event.type==SDL_EVENT_WINDOW_FOCUS_LOST||event.type==SDL_EVENT_WILL_ENTER_BACKGROUND)clear_inputs();
        else if(event.type==SDL_EVENT_JOYSTICK_ADDED)add_controller(event.jdevice.which);
        else if(event.type==SDL_EVENT_JOYSTICK_REMOVED&&controller&&SDL_GetJoystickID(controller)==event.jdevice.which){SDL_CloseJoystick(controller);controller=nullptr;int count=0;auto* ids=SDL_GetJoysticks(&count);for(int i=0;i<count;++i)add_controller(ids[i]);SDL_free(ids);}
    }
    bool keys[256]{};std::array<u8,256> scans{};const auto* physical=eagler::input::GameplayKeys(th11_browser_keyboard());
    for(const auto& k:keyboard_map){
        bool down=k.hosted||(physical&&k.native!=SDL_SCANCODE_UNKNOWN&&physical[k.native]);
#ifdef EAGLER_NATIVE_TOUCH
        down=down||eagler::touch::KeyDown(k.vk);
#endif
        if(!down)continue;
        if(k.scan<256)scans[k.scan]=128;
        if(k.vk<256)keys[k.vk]=true;
        if(k.vk>=160&&k.vk<=165)keys[16+(k.vk-160)/2]=true;
        if(k.scan==28||k.scan==156)keys[13]=true;
    }
#ifdef EAGLER_NATIVE_TOUCH
    sync_touch();
    if(android_back){keys[27]=true;scans[1]=128;}
    if(eagler::touch::CapturesInput()){
        cancel_touch();
        previous_scans.fill(0);
        if(auto& title=app.session.title){
            for(auto& edge:title->key_edges)edge=0;
            title->number_keys=title->controller_buttons=0;
        }
        return app.tick(0);
    }
#endif
    const int mappedPad=eagler::input::GameplayPad(eagler::input::BrowserGamepadState());eagler::input::ApplyGamepadVirtualKeys(keys,mappedPad);eagler::input::ApplyGamepadScanKeys(scans,mappedPad);
    if(app.session.title){auto& title=*app.session.title;for(u32 i=0;i<256;++i)title.key_edges[i]=scans[i]&~previous_scans[i];title.number_keys=0;for(u32 i=0;i<9;++i)if(keys[49+i])title.number_keys|=1u<<i;}
    previous_scans=scans;
    const auto sample=gestures.sample(touch_state(),SDL_GetTicks(),keys[16],keys[37]||keys[38]||keys[39]||keys[40]);
    for(u32 n=0;n<256;++n)keys[n]=keys[n]||sample.keys[n];
#ifdef TH_ENABLE_THPRAC
    browser::ThpracUi::update_input(app.session,keys);
    const bool captured=browser::ThpracUi::captures_game_input();
    browser::ThpracUi::apply_input(app.session,keys);
#else
    const bool captured=false;
#endif
    if(auto* b=app.session.battle.get()){b->player_input.movement.touch_mode=sample.motion;b->player_input.movement.touch_x=sample.x;b->player_input.movement.touch_y=sample.y;}
    if(mappedPad>=0&&app.session.title)app.session.title->controller_buttons=0;
    const u32 raw=(mappedPad<0?sample_controller():0)|keyboard_keys(keys);
    const u32 held=(raw&~0x80100u)|((raw&0x80000)?256:0);
    return app.tick(captured?0:held,!captured&&(raw&256)!=0);
}
}
}

extern "C" {
EMSCRIPTEN_KEEPALIVE int th11_validate_file(unsigned kind,const unsigned char* data,unsigned size){
    if(kind==0){th11::ScoreFile scores;return scores.open(data,size);}
    if(kind==1){th11::Replay replay;return replay.open(data,size);}
    if(kind==2){th11::GameConfig config;return config.open(data,size);}
    return 0;
}
EMSCRIPTEN_KEEPALIVE int th11_save_scores(){return th11::sdl::app.save_scores();}
EMSCRIPTEN_KEEPALIVE int th11_save_replay(unsigned slot,const char* name){return th11::sdl::app.save_replay(slot,name);}
EMSCRIPTEN_KEEPALIVE int th11_initialize(){if(!th11::sdl::app.initialize())return 0;for(auto& k:th11::sdl::keyboard_map)k.native=SDL_GetScancodeFromName(k.sdl);th11::sdl::initialize_controller();return 1;}
EMSCRIPTEN_KEEPALIVE int th11_draw_loading(unsigned frames){return th11::sdl::app.draw_loading(frames);}
EMSCRIPTEN_KEEPALIVE int th11_prepare_loading(){return th11::sdl::app.prepare_loading();}
#if TH11_DEVELOPMENT_HARNESS
#ifdef TH_ENABLE_THPRAC
EMSCRIPTEN_KEEPALIVE int th11_probe_practice_menu(int character,int subtype,int difficulty){auto& a=th11::sdl::app;auto& s=a.session;if(!s.open_title(a.resources,false,th11::TitleScreen::Practice))return 0;s.title->selection.character=character;s.title->selection.partner=subtype;s.title->selection.difficulty=difficulty;return a.tick(0);}
EMSCRIPTEN_KEEPALIVE const double* th11_probe_practice_state(){static double words[20];const auto& s=th11::sdl::app.session;s.practice.run.encode(words);words[14]=s.practice.menu;words[15]=s.practice.active;words[16]=s.economy.power;words[17]=s.practice.cheats;words[18]=s.practice.tracker_bombs;words[19]=s.practice.tracker_misses;return words;}
EMSCRIPTEN_KEEPALIVE const int* th11_probe_title_state(){static int words[4];const auto* t=th11::sdl::app.session.title.get();words[0]=t?int(t->screen):-1;words[1]=t?t->substate:-1;words[2]=t?t->cursor.selected:-1;words[3]=t?t->timer.current:-1;return words;}
EMSCRIPTEN_KEEPALIVE int th11_probe_paused(){return th11::sdl::app.session.state.phase==th11::GameSessionPhase::paused;}
EMSCRIPTEN_KEEPALIVE int th11_probe_tracker_death(){auto* b=th11::sdl::app.session.battle.get();if(!b||!b->player)return -1;b->events.clear();if(!b->player->die())return -1;int deaths=0;for(const auto& e:b->events)if(e.kind==th11::BattleEventKind::Death)++deaths;return deaths;}
EMSCRIPTEN_KEEPALIVE int th11_probe_function_pose(int side){auto* b=th11::sdl::app.session.battle.get();if(!b||!b->player)return 0;auto& p=b->player->motion.state;p.x=side<0?-0x5c00:side>0?0x5c00:0;p.position.x=float(p.x)/128;p.warp=p.warp_timer=0;return 1;}
EMSCRIPTEN_KEEPALIVE const int* th11_probe_function_state(){static int out[5];const auto* b=th11::sdl::app.session.battle.get();if(!b||!b->player)return out;const auto& p=b->player->motion.state;out[0]=p.x;out[1]=p.warp;out[2]=p.weapon_mode;out[3]=b->player_input.movement.enemies;out[4]=b->player_input.movement.bomb;return out;}
EMSCRIPTEN_KEEPALIVE unsigned th11_probe_gameplay_held(){const auto* b=th11::sdl::app.session.battle.get();return b?b->player_input.movement.held:0;}
EMSCRIPTEN_KEEPALIVE const char* th11_probe_spell_name(unsigned id,unsigned rank){return th11::Localization::SpellName(id,"original",rank);}
EMSCRIPTEN_KEEPALIVE const double* th11_probe_practice_pending(){static double words[th11::PracticeConfig::word_count];th11::sdl::app.session.practice.configured.encode(words);return words;}
EMSCRIPTEN_KEEPALIVE const int* th11_probe_practice_tools(){static int words[12];const auto& s=th11::sdl::app.session.practice;words[0]=s.input.disable_xkey;words[1]=s.input.disable_shiftkey;words[2]=s.input.disable_zkey;words[3]=s.input.force_shiftkey;words[4]=s.input.enable_fast_retry;words[5]=s.show_keyboard_monitor;words[6]=s.map_inf_life_to_no_continue;words[7]=s.force_boss_move_down;words[8]=s.disable_master_display;words[9]=s.lock_marisa_b;words[10]=s.show_lock_timer;words[11]=s.all_clear_bonus;return words;}
EMSCRIPTEN_KEEPALIVE int th11_probe_practice_popup(){return th11::browser::ThpracUi::captures_pointer(-100,-100);}
EMSCRIPTEN_KEEPALIVE int th11_probe_records(){
 auto& a=th11::sdl::app;auto& s=a.session;if(!s.open_title(a.resources,false,th11::TitleScreen::Records))return 0;
 for(int id:{162,164,171}){auto* aggregate=s.scores.characters[6].data()+0x664+id*0x90;auto* own=s.scores.characters[0].data()+0x664+id*0x90;
  std::snprintf(reinterpret_cast<char*>(aggregate),64,"Original spell %d",id+1);
  const int seen=id+1,captured=id-160;std::memcpy(aggregate+0x84,&seen,4);std::memcpy(own+0x80,&captured,4);std::memcpy(own+0x84,&seen,4);
 }return a.tick(0);
}
EMSCRIPTEN_KEEPALIVE unsigned th11_probe_practice_windows(){unsigned mask=0;const char* names[]{"Mod Menu###th11-thprac-overlay","Tracker###th11-thprac-tracker","Advanced Options###th11-thprac-advanced"};for(unsigned i=0;i<3;++i){auto* w=ImGui::FindWindowByName(names[i]);if(w&&w->Active&&!w->Hidden)mask|=1u<<i;}return mask;}
static std::vector<th11::u8> th11_probe_replay;
EMSCRIPTEN_KEEPALIVE int th11_probe_practice_save(){return th11::sdl::app.session.save_replay("THPRAC",th11_probe_replay,true);}
EMSCRIPTEN_KEEPALIVE unsigned th11_probe_practice_replay_size(){return unsigned(th11_probe_replay.size());}
EMSCRIPTEN_KEEPALIVE const th11::u8* th11_probe_practice_replay_data(){return th11_probe_replay.data();}
EMSCRIPTEN_KEEPALIVE int th11_probe_practice_play(){auto& a=th11::sdl::app;return a.session.begin_replay(a.resources,th11_probe_replay.data(),unsigned(th11_probe_replay.size()))&&a.tick(0);}
#endif
EMSCRIPTEN_KEEPALIVE int th11_tick(unsigned held){return !th11::sdl::running&&th11::sdl::app.tick(held)?1:0;}
EMSCRIPTEN_KEEPALIVE int th11_probe_platform_tick(){return !th11::sdl::running&&th11::sdl::sample_and_tick()?1:0;}
EMSCRIPTEN_KEEPALIVE float th11_probe_player_x(){return th11::sdl::touch_state().x;}
EMSCRIPTEN_KEEPALIVE int th11_probe_touch_motion(){const auto* b=th11::sdl::app.session.battle.get();return b?b->player_input.movement.touch_mode:0;}
EMSCRIPTEN_KEEPALIVE int th11_probe_stage(unsigned stage,int character,int subtype,int difficulty){return th11::sdl::app.restart(stage,character,subtype,difficulty);}
EMSCRIPTEN_KEEPALIVE int th11_probe_finish(){auto& s=th11::sdl::app.session;if(!s.battle)return 0;s.economy.score_units=1234567;s.battle->completion.state.exit=th11::StageExit::Ending;return 1;}
EMSCRIPTEN_KEEPALIVE int th11_probe_complete(){auto& s=th11::sdl::app.session;return s.battle&&s.battle->dialogue_stage_complete();}
EMSCRIPTEN_KEEPALIVE int th11_probe_dialogue(int id){auto& app=th11::sdl::app;return app.session.battle&&app.session.battle->start_dialogue(id)&&app.text_events();}
EMSCRIPTEN_KEEPALIVE unsigned th11_text_writes(){return th11::sdl::app.fonts.writes;}
EMSCRIPTEN_KEEPALIVE int th11_audio_probe(unsigned command,int value,float x){
    auto& a=th11::sdl::app.audio;
    if(command==0)return a.music(value);
    if(command==1){a.effects.positioned(value,x);a.update();return 1;}
    if(command==2){for(unsigned n=1;n<=56;++n)a.sound_stop(n);a.effects.reset();return a.music(-1);}
    if(command==3){a.fade_music(value);return 1;}
    if(command==4){a.update();return 1;}
    return 0;
}
EMSCRIPTEN_KEEPALIVE const float* th11_audio_samples(){static float pcm[2048];return th11::sdl::app.audio.mix(pcm,1024)?pcm:nullptr;}
#endif
EMSCRIPTEN_KEEPALIVE const char* th11_error(){return th11::sdl::app.error.c_str();}
EMSCRIPTEN_KEEPALIVE unsigned th11_frame(){return th11::sdl::app.session.state.frame;}
EMSCRIPTEN_KEEPALIVE unsigned th11_phase(){return unsigned(th11::sdl::app.session.state.phase);}
EMSCRIPTEN_KEEPALIVE int th11_return_title(){return th11::sdl::app.return_to_title()?1:0;}
EMSCRIPTEN_KEEPALIVE int th11_restart(){return th11::sdl::app.restart()?1:0;}
EMSCRIPTEN_KEEPALIVE int th11_pause(){return th11::sdl::app.pause()?1:0;}
EMSCRIPTEN_KEEPALIVE int th11_resume(){return th11::sdl::app.resume()?1:0;}
EMSCRIPTEN_KEEPALIVE void th11_key(unsigned scan,unsigned down){for(auto& k:th11::sdl::keyboard_map)if(k.scan==scan)k.hosted=down!=0;}
EMSCRIPTEN_KEEPALIVE void th11_keys_clear(){th11::sdl::clear_inputs();}
#ifdef TH_ENABLE_THPRAC
EAGLER_WASM_EXPORT("sdl_thprac_mouse") void sdl_thprac_mouse(int type,float x,float y){th11::browser::ThpracUi::mouse(type,x,y);}
EMSCRIPTEN_KEEPALIVE int th11_practice_configure(const double* words,unsigned count){th11::PracticeConfig p;if(!p.decode(words,count))return 0;auto& s=th11::sdl::app.session;s.practice.configured=p;s.practice.warp=p.section>=10000?1:p.section?(th11::practice_sections[p.section].spell?5:4):0;if(p.section>0&&p.section<10000)s.practice.spell_category=th11::practice_sections[p.section].appearance>7?th11::practice_sections[p.section].appearance-7:0;return 1;}
#endif
EMSCRIPTEN_KEEPALIVE void th11_music_enabled(unsigned on){using namespace th11::sdl;app.audio.music_enabled=on!=0;app.audio.refresh_volume();}
EMSCRIPTEN_KEEPALIVE const unsigned* th11_audio_statistics(){return th11::sdl::app.audio.statistics();}
EMSCRIPTEN_KEEPALIVE void th11_loop_pause(unsigned on){using namespace th11::sdl;suspended=on!=0;app.audio.suspend(suspended);previous_frame=-1;cadence.reset();presentation.reset();presentation_gate.reset();app.reset_presentation_frames();clear_inputs();app.reset_frame_window();}
EMSCRIPTEN_KEEPALIVE void th11_loop_stop(){using namespace th11::sdl;th11::high_refresh::smooth_submission=false;running=false;++loop_epoch;previous_frame=-1;cadence.reset();presentation.reset();presentation_gate.reset();app.reset_presentation_frames();clear_inputs();app.audio.suspend(true);app.reset_frame_window();}
EMSCRIPTEN_KEEPALIVE void th11_audio_close(){th11::sdl::app.audio.close();}
bool interpolation_ready(){
    auto& application=th11::sdl::app;
    if(!application.initialized||!application.error.empty())return false;
    const auto& session=application.session;
    // Menus animate continuously through the ANM manager (background, cursor,
    // transitions), so the title screen interpolates like gameplay. Only the
    // in-stage frozen states (dialogue, pause) stay on the logic rate.
    if(session.state.phase==th11::GameSessionPhase::title)return true;
    if(session.state.phase!=th11::GameSessionPhase::stage)return false;
    if(!session.battle||!session.battle->stage_active||session.battle->transitioning)return false;
    if(session.battle->dialogue&&session.battle->dialogue->active)return false;
    return true;
}
#ifdef TH11_PRESENTATION_DIAGNOSTICS
// Diagnostic surface for high-refresh verification. Read-only; never affects
// simulation. Excluded from production packages by build.mjs.
EMSCRIPTEN_KEEPALIVE const unsigned* th11_presentation_state(){
    static unsigned state[10];
    auto& s=th11::sdl::app.session;
    state[0]=th11::sdl::presentation.high_refresh?1u:0u;
    state[1]=unsigned(th11::sdl::cadence.interpolation_alpha()*1000.);
    state[2]=th11::sdl::presentation_draws;
    state[3]=interpolation_ready()?1u:0u;
    state[4]=unsigned(s.state.phase);
    state[5]=s.battle?1u:0u;
    state[6]=s.battle&&s.battle->stage_active?1u:0u;
    state[7]=(s.battle&&s.battle->transitioning?1u:0u)|((s.battle&&s.battle->dialogue&&s.battle->dialogue->active)?2u:0u);
    state[8]=unsigned(th11::sdl::app.presentation_fps*100.f);
    state[9]=th11::sdl::app.session.state.frame;
    return state;
}
#endif
#ifdef TH_PRESENTATION_AUDIT
EMSCRIPTEN_KEEPALIVE void th11_loop_start();
// A launch may finish after the lab has already frozen the session; block the
// shell's loop start until resume() so freeze is not silently undone.
bool presentation_lab_frozen=false;
// Isolated diagnostic driver. Freeze stops the display callback without an
// in-game pause; tick and draw are separate transactions.
EMSCRIPTEN_KEEPALIVE int presentation_lab_freeze(){
    using namespace th11::sdl;
    presentation_lab_frozen=true;
    if(!running)return 0;
    running=false;++loop_epoch;previous_frame=-1;cadence.reset();presentation.reset();presentation_gate.reset();
    app.audio.suspend(true);clear_inputs();app.graphics.backend.defer=false;
    return 0;
}
EMSCRIPTEN_KEEPALIVE int presentation_lab_resume(){
    using namespace th11::sdl;
    presentation_lab_frozen=false;
    if(running)return 0;
    th11_loop_start();
    return running?0:1;
}
EMSCRIPTEN_KEEPALIVE int presentation_lab_tick(){
    using namespace th11::sdl;
    if(running)return -1;
    // The lab studies the high-refresh presentation, so authoritative
    // references use the same continuous-submission rule as live 120 Hz.
    th11::high_refresh::smooth_submission=true;
    return sample_and_tick()?0:1;
}
EMSCRIPTEN_KEEPALIVE int presentation_lab_draw(float alpha,int world){
    using namespace th11::sdl;
    if(running)return -1;
    ++presentation_draws;
    return app.presentation_draw(alpha,true,world!=0)?0:1;
}
// Opens a real stage through the production restart path so a diagnostic
// session has gameplay owners to observe. Diagnostic builds only.
EMSCRIPTEN_KEEPALIVE int presentation_lab_start_stage(unsigned stage,int character,int subtype,int difficulty){
    using namespace th11::sdl;
    if(running)return -1;
    return app.restart(stage,character,subtype,difficulty)?0:1;
}
// Recompute the authoritative digests for every read so a draw-only pass is
// compared against the current state, not a cached post-update snapshot.
extern "C" EAGLER_WASM_EXPORT("audit_state") const th11::u32* audit_state_live(){
    th11::presentation_audit::sample_state(th11::sdl::app.session);
    return th11::presentation_audit::state();
}
EMSCRIPTEN_KEEPALIVE void presentation_lab_fault(unsigned on){th11::presentation_audit::fault(on!=0);}
EMSCRIPTEN_KEEPALIVE int presentation_lab_gate(){using namespace th11::sdl;return presentation_gate.primed?1:0;}
EMSCRIPTEN_KEEPALIVE int presentation_lab_world_frozen(){return interpolation_ready()?0:1;}
// Start an archive demo (0..3) or an explicit replay payload without the title
// menu, so a campaign can cover real stage/boss motion.
// Read-only replay metadata: [count, character, subtype, difficulty,
// stage1..7 numbers, stage1..7 frames].
EMSCRIPTEN_KEEPALIVE const unsigned* presentation_lab_replay_info(const unsigned char* data,unsigned size){
    static unsigned info[20]{};
    th11::Replay replay;
    if(!data||!replay.open(data,size)){info[0]=0;return info;}
    info[0]=replay.stage_count();info[1]=replay.character();info[2]=replay.subtype();info[3]=replay.difficulty();
    for(th11::u32 i=0;i<8;++i){const auto* stage=replay.stage(i);info[4+i]=stage?stage->number:0u;info[12+i]=stage?stage->frames:0u;}
    return info;
}
EMSCRIPTEN_KEEPALIVE int presentation_lab_demo(unsigned index){
    using namespace th11::sdl;
    if(running)return -1;
    if(!app.session.load_demo(index))return 1;
    return app.tick(0)?0:2;
}
EMSCRIPTEN_KEEPALIVE int presentation_lab_replay(const unsigned char* data,unsigned size,unsigned stage){
    using namespace th11::sdl;
    if(running||!data||size<16)return -1;
    if(!app.session.begin_replay(app.resources,data,size,stage,false))return 1;
    return app.tick(0)?0:2;
}
#endif
static bool display_frame(double time,bool follow_vsync=false){
    using namespace th11::sdl;
#ifdef __EMSCRIPTEN__
    const double begin=emscripten_get_now();
#endif
    const double delta=previous_frame<0?0:(time-previous_frame)/1000.;previous_frame=time;
    if(suspended){cadence.reset();
#ifdef TH_ENABLE_THPRAC
        practice_cadence.reset();
#endif
        presentation.reset();presentation_gate.reset();return true;}
    bool custom_speed=false;
#ifdef TH_ENABLE_THPRAC
    const auto period=th11::browser::ThpracUi::simulation_interval(app.session);
    custom_speed=std::abs(period-1./60.)>1e-12;
    if(period!=practice_cadence.period){practice_cadence.period=period;practice_cadence.reset();cadence.reset();presentation.reset();presentation_gate.reset();}
#endif
    // Display cadence is independent of the fixed 60 Hz simulation. The
    // kill switch restores retail one-tick-per-picture presentation.
    const bool limit60=th11_limit_presentation_to_60()!=0;
    const bool ready=interpolation_ready()&&!limit60&&!custom_speed;
    if(ready)presentation.advance(delta);else{app.reset_presentation_frames();presentation.reset();}
    const auto simulation_delta=follow_vsync&&limit60?touhou::sdl::FrameCadence::interval:delta;
#ifdef TH_ENABLE_THPRAC
    const auto ticks=custom_speed?practice_cadence.advance(delta):cadence.advance(simulation_delta);
#else
    const auto ticks=cadence.advance(simulation_delta);
#endif
    bool ok=true;app.graphics.backend.defer=true;
    const bool high=presentation.high_refresh&&ready;
    th11::high_refresh::smooth_submission=high;
    const bool interpolate=presentation_gate.advance(high,ticks!=0);
    for(unsigned n=0;n<ticks&&ok;++n)ok=sample_and_tick();
    // Extra draw-only frames never consume input, RNG, audio or Replay.
    if(ok&&high){++presentation_draws;ok=app.presentation_draw(eagler::presentation::ExtrapolationWeight(cadence.interpolation_alpha()),interpolate,true);}
    app.graphics.backend.commit();app.graphics.backend.defer=false;
    app.audio.pump();
#ifdef __EMSCRIPTEN__
    if(ticks)th11_browser_frame(ok?1:0,emscripten_get_now()-begin,ticks);
#endif
    if(!ok)running=false;
    return running;
}

EMSCRIPTEN_KEEPALIVE void th11_loop_start(){
    using namespace th11::sdl;
#ifdef TH_PRESENTATION_AUDIT
    if(presentation_lab_frozen)return;
#endif
    if(running||!app.initialized)return;app.release_loading();
    running=true;suspended=false;previous_frame=-1;cadence.reset();
#ifdef TH_ENABLE_THPRAC
    practice_cadence.reset();
#endif
    presentation.reset();presentation_gate.reset();app.reset_presentation_frames();clear_inputs();app.audio.suspend(false);app.reset_frame_window();
#ifdef __EMSCRIPTEN__
    emscripten_request_animation_frame_loop([](double time,void* epoch)->EM_BOOL{
        if(!running||uintptr_t(epoch)!=loop_epoch)return EM_FALSE;
        return display_frame(time)?EM_TRUE:EM_FALSE;
    },reinterpret_cast<void*>(uintptr_t(++loop_epoch)));
#endif
}
EMSCRIPTEN_KEEPALIVE void th11_touch(unsigned type,int id,float x,float y){th11::sdl::touch_event(type,id,x,y);}
EMSCRIPTEN_KEEPALIVE void th11_touch_cancel(){th11::sdl::cancel_touch();}
EMSCRIPTEN_KEEPALIVE void th11_always_hitbox(unsigned on){th11::sdl::app.session.always_hitbox=on!=0;}
EMSCRIPTEN_KEEPALIVE void th11_touch_options(unsigned enabled,unsigned mode,float sensitivity,unsigned two_finger,unsigned double_tap){using namespace th11::sdl;gestures.enabled=enabled!=0;gestures.unlimited=mode==1;gestures.sensitivity=std::isfinite(sensitivity)?std::clamp(sensitivity,1.f,3.f):1;gestures.two_finger=two_finger!=0;gestures.double_tap=double_tap!=0;if(gestures.set_mode(mode<=3?int(mode):0))if(app.session.battle)app.session.battle->player_input.movement.touch_mode=0;if(!enabled)gestures.cancel();}
EMSCRIPTEN_KEEPALIVE void th11_touch_controls(unsigned enabled,unsigned fire,unsigned focus,unsigned bomb,unsigned escape){using namespace th11::sdl;gestures.enabled=enabled!=0;gestures.controls(fire!=0,focus!=0,bomb,escape,0,0);}
EMSCRIPTEN_KEEPALIVE void th11_touch_stick(float x,float y){using namespace th11::sdl;gestures.stick_x=std::isfinite(x)?std::clamp(x/32767.f,-1.f,1.f):0;gestures.stick_y=std::isfinite(y)?std::clamp(y/32767.f,-1.f,1.f):0;}
// Shared-host ABI (mirrors th10/th20 cpp/sdl/GameHost.cpp). The portable
// eagler-host.mjs drives touch through these names; game entry points above
// stay TH11-specific for the development harness.
EAGLER_WASM_EXPORT("sdl_touch") void sdl_touch(unsigned type,int id,float x,float y){th11_touch(type,id,x,y);}
EAGLER_WASM_EXPORT("sdl_touch_cancel") void sdl_touch_cancel(){th11_touch_cancel();}
EAGLER_WASM_EXPORT("sdl_touch_options") void sdl_touch_options(unsigned on,unsigned free,float speed){using namespace th11::sdl;gestures.enabled=on!=0;gestures.unlimited=free!=0;gestures.sensitivity=std::isfinite(speed)?std::clamp(speed,1.f,3.f):1;if(!on)gestures.cancel();}
EAGLER_WASM_EXPORT("sdl_touch_gestures") void sdl_touch_gestures(unsigned two,unsigned taps){using namespace th11::sdl;gestures.two_finger=two!=0;gestures.double_tap=taps!=0;}
EAGLER_WASM_EXPORT("sdl_touch_mode") void sdl_touch_mode(unsigned mode){using namespace th11::sdl;if(gestures.set_mode(mode<=3?int(mode):0))if(app.session.battle)app.session.battle->player_input.movement.touch_mode=0;}
EAGLER_WASM_EXPORT("sdl_touch_controls") void sdl_touch_controls(unsigned shoot,unsigned slow,unsigned bomb,unsigned escape,float x,float y){using namespace th11::sdl;gestures.controls(shoot!=0,slow!=0,bomb,escape,x,y);}
EAGLER_WASM_EXPORT("sdl_loop_pause") void sdl_loop_pause(unsigned on){th11_loop_pause(on);}
EAGLER_WASM_EXPORT("sdl_music_resource_changed") void sdl_music_resource_changed(){th11::sdl::app.audio.resource_changed();}
}

// Selected local Replay API. Uses the same decoder and session as the title menu.
#include <eagler/replay/Workspace.hpp>
namespace {
std::string local_replay_description;unsigned local_replay_start=0;
std::uint32_t local_u32(const th11::u8* p){std::uint32_t v;std::memcpy(&v,p,4);return v;}
}
extern "C" {
EMSCRIPTEN_KEEPALIVE EAGLER_WASM_EXPORT("eagler_replay_inspect") const char* eagler_replay_inspect(const th11::u8* data,unsigned size){
    th11::Replay r;if(!r.open(data,size))return nullptr;const auto* h=r.decoded().data();eagler::replay::Description d;
    d.encoded_name(reinterpret_cast<const char*>(h),8);d.number("character",r.character());d.number("shot",r.subtype());d.number("difficulty",r.difficulty());
    d.number("score",double(local_u32(h+20))*10+local_u32(h+108));float slow;std::memcpy(&slow,h+84,4);d.number("slowdown",slow);d.number("timestamp",double(local_u32(h+12))+double(local_u32(h+16))*4294967296.);d.number("lastStage",local_u32(h+104));
    for(unsigned n=1;n<=7;n++)if(const auto* st=r.stage(n)){
        const auto* next=n<6?r.header(n+1):nullptr;
        d.stage(n,double(next?local_u32(next+12):local_u32(h+20))*10+local_u32(next?next+40:h+108),st->frames,n==7?"EXTRA":"STAGE "+std::to_string(n));
    }
    local_replay_description=d.finish();return local_replay_description.c_str();
}
EMSCRIPTEN_KEEPALIVE EAGLER_WASM_EXPORT("eagler_replay_open") int eagler_replay_open(const char* path,unsigned stage){
    auto& a=th11::sdl::app;std::vector<th11::u8> bytes;
    if(!a.read_file(path,bytes,64*1024*1024))return 0;
    a.renderer.flush();a.renderer.invalidate();a.error.clear();
    if(!a.session.begin_replay(a.resources,bytes.data(),unsigned(bytes.size()),stage))return 0;
    local_replay_start=stage;a.audio.suspend(false);return a.tick(0);
}
EMSCRIPTEN_KEEPALIVE EAGLER_WASM_EXPORT("eagler_replay_state") const unsigned* eagler_replay_state(){
    static unsigned v[5];auto& a=th11::sdl::app;auto& r=a.session.playback;v[0]=v[1]=0;
    for(unsigned n=local_replay_start;n<=7;n++)if(const auto* st=r.stage(n)){v[1]+=st->frames;if(n<a.session.state.stage)v[0]+=st->frames;}
    v[0]+=r.frame();v[0]=std::min(v[0],v[1]);v[2]=!a.session.state.replay||a.session.state.phase==th11::GameSessionPhase::title||a.session.state.phase==th11::GameSessionPhase::finished;
    v[3]=a.session.state.stage;v[4]=local_replay_start;return v;
}
EMSCRIPTEN_KEEPALIVE EAGLER_WASM_EXPORT("eagler_replay_step") int eagler_replay_step(unsigned){return th11::sdl::app.tick(0);}
}

#ifndef __EMSCRIPTEN__
namespace th11::desktop {
namespace {
#ifdef __ANDROID__
eagler::presentation::SdlAndroidLifecycle lifecycle;
bool pump_lifecycle(){
    return lifecycle.Pump([](bool paused){
        eagler::touch::Cancel();
        th11_loop_pause(paused);
    });
}
#endif
bool graphics_ok(){
#ifdef EAGLER_NATIVE_TOUCH
    if(!eagler::touch::Healthy()){sdl::app.error="Touch overlay failed";return false;}
#endif
    if(const char* error=sdl::app.graphics.backend.error();*error){
        sdl::app.error=error;
        return false;
    }
    return true;
}
bool active_gameplay(const GameSession& session){
    const auto* battle=session.battle.get();
    return session.state.phase==GameSessionPhase::stage&&battle&&battle->stage_active&&
        !battle->transitioning&&(!battle->dialogue||!battle->dialogue->active);
}

int run_replay(){
    using namespace sdl;
    const auto& config=options();
    const auto* gpu=glGetString(GL_RENDERER);
    SDL_Log("th11 graphics: %s",gpu?reinterpret_cast<const char*>(gpu):"unknown");
    app.release_loading();
    app.session.interactive=false;
    bool opened=false;
    if(config.demo>=0)opened=app.session.load_demo(u32(3-config.demo));
    else{
        std::vector<u8> bytes;
        if(!eagler::io::ReadSdlFile(config.replay.u8string().c_str(),bytes,64*1024*1024)){
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot open the replay: %s",SDL_GetError());
            return 1;
        }
        opened=app.session.begin_replay(app.resources,bytes.data(),u32(bytes.size()),config.stage,false);
    }
    if(!opened){
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"%s",app.session.error.c_str());
        return 1;
    }
    const auto& session=app.session;
    unsigned expected=0;
    for(u32 n=session.state.stage;n<=7;++n)if(session.playback.stage(n))expected|=1u<<n;
    struct Sample{u32 stage,frame;Uint64 work;bool active;i32 score_stored;};
    std::vector<Sample> samples;
    if(!config.frame_times.empty())samples.reserve(160000);
    unsigned ticks=0,stages=0;
    const auto start=SDL_GetTicksNS();
    // This reader advances exactly one recorded input per call, even on a
    // high-refresh surface. Its playback clock must stay at 60 Hz.
    constexpr Uint64 period=SDL_NS_PER_SECOND/60;
    auto next=start;
    while(ticks<1000000&&session.state.phase==GameSessionPhase::stage){
#ifdef __ANDROID__
        if(!pump_lifecycle())return 1;
        if(lifecycle.IsPaused()){SDL_Delay(10);continue;}
#endif
        if(config.pace_replay){
            const auto now=SDL_GetTicksNS();
            if(now<next)SDL_DelayPrecise(next-now);
            if(now>next+period)next=now;
            next+=period;
        }
        SDL_Event event;
        while(SDL_PollEvent(&event)){
            if(!eagler::input::IsGameWindowEvent(event))continue;
            if(window_closed(event))return 1;
#ifdef EAGLER_NATIVE_TOUCH
            eagler::touch::ProcessEvent(event,nullptr);
#endif
        }
        const auto stage=session.state.stage;
        const bool already_playing=active_gameplay(session);
        const auto before=SDL_GetTicksNS();
        const bool ok=app.tick(0,false,!config.logic_only);
        const auto work=SDL_GetTicksNS()-before;
        if(!graphics_ok()||!ok)break;
        ++ticks;
        stages|=1u<<stage;
        const auto cursor=session.playback.frame();
        // The stage scene changes before the replay switches input streams.
        if(!config.frame_times.empty())samples.push_back({session.playback.selected_stage(),cursor,work,
            cursor>1&&already_playing&&active_gameplay(session)&&stage==session.state.stage,
            session.economy.score_units});
    }
    if(!app.error.empty())SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"%s",app.error.c_str());
    if(!config.frame_times.empty()){
        if(eagler::io::OutputAliasesInput(config.frame_times,{config.replay,config.archive,config.touch_config}))return 1;
        std::ofstream file(config.frame_times,std::ios::binary|std::ios::trunc);
        file<<"tick,stage,replay_frame,work_ns,active_gameplay,score_stored\n";
        for(size_t i=0;i<samples.size();++i){
            const auto& sample=samples[i];
            file<<i+1<<','<<sample.stage<<','<<sample.frame<<','<<sample.work<<','<<sample.active<<','
                <<sample.score_stored<<'\n';
        }
        file.close();
        if(!file)return 1;
    }
    const bool complete=app.error.empty()&&session.state.phase==GameSessionPhase::finished&&stages==expected;
    std::printf("%s ticks=%u stages=%02x expected_stages=%02x cursor=%u score=%d lives=%d seconds=%.3f\n",
        complete?"complete":"incomplete",ticks,stages,expected,session.playback.frame(),session.economy.score_units,
        session.economy.lives,double(SDL_GetTicksNS()-start)/1e9);
    return complete?0:1;
}
}

#ifdef EAGLER_NATIVE_TOUCH
void set_touch_volume(int music,int effects,bool committed){
    if(!sdl::app.initialized)return;
    if(committed){
        sdl::app.session.config.set_volumes(u8(music),u8(effects));
        if(sdl::app.session.title)sdl::app.session.title->set_volumes(u8(music),u8(effects));
    }
    sdl::app.audio.music_volume=music;
    sdl::app.audio.effects.master_volume=effects;
    sdl::app.audio.refresh_volume();
}
#endif

int run(){
    using namespace sdl;
    const auto& config=options();
    app.audio.music_enabled=config.music;
#ifdef EAGLER_NATIVE_TOUCH
#ifdef __ANDROID__
    initialize_android_touch(set_touch_volume);
    if(!lifecycle.Start())return 1;
#endif
    if(!eagler::touch::Configure(config.touch_config.u8string().c_str()))return 1;
#ifndef __ANDROID__
    eagler::audio::LauncherVolume::BindTouch<set_touch_volume>();
#endif
    eagler::touch::SetReplayMode(config.playback());
#endif
    if(!th11_initialize()){
#ifdef __ANDROID__
        lifecycle.Stop();
#endif
#ifdef EAGLER_NATIVE_TOUCH
        eagler::touch::Shutdown();
#endif
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"%s",app.error.c_str());
        return 1;
    }
    th11_always_hitbox(config.always_hitbox);
#ifdef __ANDROID__
    app.graphics.backend.display_timing.SetEnabled(!config.logic_only&&(!config.playback()||config.pace_replay),config.limit);
#endif
    int result=0;
    if(!config.playback()){
        th11_loop_start();
        auto* const window=SDL_GL_GetCurrentWindow();
        eagler::presentation::SdlPresentationPacer pacer(window,config.limit);
#ifdef __ANDROID__
        eagler::presentation::AndroidSwapPacer swap_pacer;
        eagler::presentation::AndroidFrameTiming timing;
        if(config.limit&&eagler::presentation::SwapPacesFrames(window)){
            timing.pair_refreshes=true;
            pacer.UseTiming(timing);
        }
#endif
        while(!closing&&app.session.state.phase!=GameSessionPhase::finished){
            bool follow_vsync=false;
#ifdef __ANDROID__
            if(!pump_lifecycle()){result=1;break;}
            if(lifecycle.IsPaused()){swap_pacer.Reset();timing.Reset();SDL_Delay(10);continue;}
            const auto presented=app.graphics.backend.stats.presentations;
            follow_vsync=config.limit&&swap_pacer.Pace60Hz(window);
#endif
            if(!follow_vsync)pacer.Wait();
            double stamp=double(SDL_GetTicksNS())/1e6;
#ifdef __ANDROID__
            // At 120 Hz the locked game uses every other compositor deadline.
            if(!follow_vsync&&timing.requested_ns){
                timing.BeforeSwap();
                stamp=timing.frame_ms;
            }
#endif
            const bool alive=display_frame(stamp,follow_vsync);
            if(!graphics_ok()||!alive)break;
#ifdef __ANDROID__
            if(eagler::presentation::SwapPacesFrames(SDL_GL_GetCurrentWindow())&&
               presented==app.graphics.backend.stats.presentations)SDL_DelayNS(100000);
#endif
        }
        if(!app.error.empty()||!app.save_scores()){
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"%s",app.error.c_str());
            result=1;
        }
    }else result=run_replay();
#ifdef __ANDROID__
    lifecycle.Stop();
    app.graphics.backend.display_timing.SetEnabled(false);
#endif
#ifdef EAGLER_NATIVE_TOUCH
    eagler::touch::Shutdown();
#endif
#ifdef TH_ENABLE_THPRAC
    browser::ThpracUi::shutdown();
#endif
    if(controller){SDL_CloseJoystick(controller);controller=nullptr;}
    eagler::input::CloseGamepads();
    app.audio.close();
    return result;
}
}
#endif
