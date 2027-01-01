#include <eagler/input/SdlWindowInput.hpp>
#include <eagler/io/OutputPath.hpp>
#include <eagler/replay/Workspace.hpp>
#include "Host.hpp"
#include "../web/cpp/sdl/HostPaths.hpp"
#include "../web/cpp/platform/Application.hpp"
#include "../web/cpp/platform/ReplayFiles.hpp"
#include "../portable/sdl/Renderer.hpp"
#ifdef __ANDROID__
#include "../portable/sdl/PlayerFront.hpp"
#endif
#include <SDL3/SDL.h>
#include <SDL3/SDL_main.h>
#include <eagler/presentation/SdlPresentationPacer.hpp>
#include <eagler/presentation/SdlSwapInterval.hpp>
#include <eagler/presentation/LauncherPresentation.hpp>
#ifndef __ANDROID__
#include <eagler/presentation/SdlFullscreen.hpp>
#include <eagler/input/LauncherKeyboard.hpp>
#endif
#include <GLES3/gl3.h>
#include <algorithm>
#ifdef __ANDROID__
#include <eagler/presentation/SdlAndroidLifecycle.hpp>
#include <eagler/presentation/SdlGameViewport.hpp>
#endif
#ifdef EAGLER_NATIVE_TOUCH
#include <eagler/input/NativeTouch.hpp>
#ifdef __ANDROID__
#include "TouchHost.hpp"
#else
#include <eagler/audio/LauncherVolume.hpp>
#endif
#endif
#include <charconv>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <string_view>
#include <vector>

using th10::u32;
using th10::browser::Application;

extern "C" {
Application* sdl_game_open(u32 chinese,u32 seed);
void sdl_game_close();
void sdl_loop_start(Application*);
bool sdl_desktop_frame();
const char* sdl_error();
const char* sdl_audio_open_error();
int sdl_loop_tick(Application*,double,u32);
void sdl_music_enabled(u32);
void sdl_ogg_decode_mode(u32);
void practice_enable(Application*,bool);
int eagler_replay_ready();
int eagler_replay_open(const char*,u32);
const u32* eagler_replay_state();
int eagler_replay_step(u32);
void sdl_audio_pump();
void set_touch_volume(int music,int effects,bool committed);
void application_touch_display(Application*,int);
void application_touch_state(Application*,u32*);
void sdl_loop_pause(u32);
void sdl_keys_clear();
const char* eagler_replay_error();
}

namespace th10::desktop {
namespace {
namespace fs=std::filesystem;

bool graphics_ok(){
#ifdef EAGLER_NATIVE_TOUCH
    if(!eagler::touch::Healthy())return false;
#endif
    if(const char* error=sdl_error();*error){
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Graphics: %s",error);
        return false;
    }
    return true;
}
constexpr std::string_view replay_name="replay/th10_udeagler.rpy";
struct Options {
    fs::path content,save,replay,frame_times,touch_config,archive;
    std::optional<unsigned> stage;
    bool limit=false,music=true,practice=true,chinese=false,pace_replay=false,always_hitbox=false,fullscreen=false;
    int locale=0;
    bool no_vsync=false,decode_full=false;
#ifdef __ANDROID__
    std::string latency;
    bool player_front=false;
#endif
} options;

bool stopping=false;
int exit_code=0;
#ifdef __ANDROID__
eagler::presentation::SdlAndroidLifecycle android_lifecycle;
bool pump_android_lifecycle(){
    return android_lifecycle.Pump([](bool paused) {
        sdl_keys_clear();
        sdl_loop_pause(paused);
    });
}
#endif

void usage(){
    std::puts("th10 --content DIRECTORY [--save DIRECTORY] [--no-music] [--ogg-full]\n"
              "     [--replay FILE [--stage 1..7] [--paced]] [--frame-times FILE]\n"
              "     [--limit-presentation-to-60] [--save-language jp|chs] [--no-thprac] [--thprac-locale chs|en|ja]\n"
              "     [--archive FILE] [--touch-config FILE] [--always-hitbox] [--fullscreen]");
}

bool parse(int argc,char** argv){
    for(int i=1;i<argc;++i){
        const std::string_view name=argv[i];
#ifdef __ANDROID__
        if(name=="--input-latency" && i+1<argc){
            options.latency=argv[++i];
            if(options.latency!="stable"&&options.latency!="adaptive"&&options.latency!="front")return false;
            continue;
        }
        if(name=="--player-front-buffer"){options.player_front=true;continue;}
#endif
        if(name=="--no-vsync"){options.no_vsync=true;continue;}
        if(name=="--always-hitbox"){options.always_hitbox=true;continue;}
        if(name=="--fullscreen"){options.fullscreen=true;continue;}
        if(name=="--no-music"){options.music=false;continue;}
        if(name=="--ogg-full"){options.decode_full=true;continue;}
        if(name=="--paced"){options.pace_replay=true;continue;}
        if(name=="--no-thprac"){options.practice=false;continue;}
        if(name=="--limit-presentation-to-60"){options.limit=true;continue;}
        if(i+1>=argc)return false;
        const std::string_view value=argv[++i];
        if(name=="--archive"){options.archive=fs::u8path(value);continue;}
        if(name=="--touch-config"){options.touch_config=fs::u8path(value);continue;}
        if(name=="--content")options.content=fs::u8path(value);
        else if(name=="--save")options.save=fs::u8path(value);
        else if(name=="--replay")options.replay=fs::u8path(value);
        else if(name=="--frame-times")options.frame_times=fs::u8path(value);
        else if(name=="--save-language"&&(value=="jp"||value=="chs"))options.chinese=value=="chs";
        else if(name=="--stage"){
            const auto end=value.data()+value.size();
            const auto number=std::from_chars(value.data(),end,options.stage.emplace());
            if(number.ec!=std::errc{}||number.ptr!=end||options.stage<1||options.stage>7)return false;
        }else if(name=="--thprac-locale"&&(value=="chs"||value=="en"||value=="ja"))
            options.locale=value=="ja"?2:value=="en"?1:0;
        else return false;
    }
    if(eagler::io::OutputAliasesInput(options.frame_times,
                                    {options.replay})){
        std::fputs("Frame-time output refers to an input file\n",stderr);
        return false;
    }
    return !options.content.empty()&&(!options.pace_replay||!options.replay.empty());
}

bool initialize_paths(){
    if(options.save.empty()){
        char* path=SDL_GetPrefPath("Eagler","th10");
        if(!path)return false;
        options.save=fs::u8path(path);
        SDL_free(path);
    }
    return SDL_CreateDirectory((options.save/(options.chinese?"chs":"jp")/"replay").u8string().c_str());
}

void configure_egl(){
    SDL_SetHint(SDL_HINT_OPENGL_ES_DRIVER,"1");
    const char* base=SDL_GetBasePath();
    if(!base||SDL_GetHint(SDL_HINT_EGL_LIBRARY))return;
    const auto library=(fs::u8path(base)/"libEGL.dll").u8string();
    SDL_PathInfo info{};
    if(SDL_GetPathInfo(library.c_str(),&info)&&info.type==SDL_PATHTYPE_FILE)
        SDL_SetHint(SDL_HINT_EGL_LIBRARY,library.c_str());
}

bool closed(){
    SDL_Event event{};
    while(SDL_PollEvent(&event)){
        if(!eagler::input::IsGameWindowEvent(event))continue;
        if(event.type==SDL_EVENT_QUIT||event.type==SDL_EVENT_WINDOW_CLOSE_REQUESTED)return true;
#ifndef __ANDROID__
        if(eagler::input::Keyboard().FullscreenShortcut(event)){
            if(event.type==SDL_EVENT_KEY_DOWN&&!event.key.repeat&&!toggle_fullscreen())
                SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot toggle fullscreen: %s",SDL_GetError());
            continue;
        }
#endif
#ifdef EAGLER_NATIVE_TOUCH
        eagler::touch::ProcessEvent(event,nullptr);
#endif
    }
    return false;
}

struct GraphicsSample {u32 texture_upload,readback,vertex_upload,batches,compiles,resamples,generic_batches,presentations;};
GraphicsSample graphics_since(const touhou::sdl::Statistics& before){
    const auto& after=*sdl_stats();
    return {after.uploadBytes-before.uploadBytes,after.readBytes-before.readBytes,
        after.vertexUploadBytes-before.vertexUploadBytes,after.batches-before.batches,
        after.programCompiles-before.programCompiles,after.resamples-before.resamples,
        after.genericBatches-before.genericBatches,after.presentations-before.presentations};
}
struct InputSample {float player_x=0,player_y=0,scale=1,pan_x=0,pan_y=0;bool focus=false;};
InputSample input_sample(Application& app){
    u32 state[8]{};application_touch_state(&app,state);
    InputSample sample;std::memcpy(&sample.player_x,state+3,sizeof(float));std::memcpy(&sample.player_y,state+4,sizeof(float));
    sample.focus=app.input.snapshot.virtual_keys[16]!=0;
#ifdef __ANDROID__
    const auto viewport=eagler::presentation::nativeViewport;
    sample.scale=viewport.scale;sample.pan_x=viewport.panX;sample.pan_y=viewport.panY;
#endif
    return sample;
}
struct FrameSample {u32 stage,frame,stage_frame;Uint64 work,interval;bool gameplay;std::int64_t score;u32 rng,rng_calls;GraphicsSample graphics;InputSample input;Uint64 pacing_wait=0;};

bool write_frame_times(const std::vector<FrameSample>& times){
    if(options.frame_times.empty())return true;
    if(eagler::io::OutputAliasesInput(options.frame_times,{options.replay,options.archive,options.content/"game/th10.dat"}))return false;
    std::ofstream file(options.frame_times,std::ios::binary|std::ios::trunc);
    file<<"tick,stage,replay_frame,stage_frame,work_ns,active_gameplay,interval_ns,score,rng,rng_calls,texture_upload_bytes,readback_bytes,vertex_upload_bytes,draw_batches,program_compiles,resamples,generic_batches,presentations,player_x,player_y,viewport_scale,viewport_pan_x,viewport_pan_y,focus,pacing_wait_ns\n";
    for(std::size_t i=0;i<times.size();++i){
        const auto& s=times[i];const auto& g=s.graphics;const auto& input=s.input;
        file<<i+1<<','<<s.stage<<','<<s.frame<<','<<s.stage_frame<<','<<s.work<<','<<s.gameplay<<','<<s.interval<<','<<s.score<<','<<s.rng<<','<<s.rng_calls
            <<','<<g.texture_upload<<','<<g.readback<<','<<g.vertex_upload<<','<<g.batches<<','<<g.compiles<<','<<g.resamples<<','<<g.generic_batches<<','<<g.presentations
            <<','<<input.player_x<<','<<input.player_y<<','<<input.scale<<','<<input.pan_x<<','<<input.pan_y<<','<<input.focus<<','<<s.pacing_wait<<'\n';
    }
    file.close();return bool(file);
}

bool active_gameplay(const Application& app){
    const auto* world=app.world;
    return app.value.screen==7&&world&&!world->loading&&world->actors.session
        &&!(world->actors.session->session_flags&0x74);
}

int run_replay(Application& app){
#ifdef EAGLER_NATIVE_TOUCH
    eagler::touch::SetReplayMode(true);
    eagler::touch::SetGameState(true,app.state.practice.enabled,false);
#endif
    // The title loader waits on wall time, as it does in the browser.
    eagler::presentation::SdlPresentationPacer startup(SDL_GL_GetCurrentWindow(),true);
    for(unsigned ticks=0;!eagler_replay_ready();){
        if(closed())return 0;
#ifdef __ANDROID__
        if(!pump_android_lifecycle())return 1;
        if(android_lifecycle.IsPaused()){SDL_Delay(10);continue;}
#endif
        if(ticks++==1800){
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Replay title preparation timed out");
            return 1;
        }
        startup.Wait();
        if(sdl_loop_tick(&app,1./60.,17)||!graphics_ok())return 1;
    }
    const std::string path="/"+std::string(replay_name);
    th10::browser::ReplayDocument document(app.files,0);
    constexpr std::string_view replay_directory="replay/";
    if(document.load(replay_name.substr(replay_directory.size()).data())||!document.value.info)return 1;
    const auto start_stage=eagler::replay::SelectStage(options.stage,1,7,[&](unsigned n){return document.value.readers[n].stage;});
    if(!start_stage||!eagler_replay_open(path.c_str(),*start_stage)){
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"%s",start_stage?eagler_replay_error():"Replay stage unavailable");
        return 1;
    }
    unsigned expected_stages=0;
    for(u32 stage=*start_stage;stage<8;++stage)
        if(document.value.readers[stage].stage)expected_stages|=1u<<stage;
    const auto& recorded=*document.value.info;
    const auto expected_score=std::int64_t(recorded.score)*10+recorded.score_units;
    const auto* gpu=glGetString(GL_RENDERER);
    SDL_Log("th10 graphics: %s",gpu?reinterpret_cast<const char*>(gpu):"unknown");
    std::vector<FrameSample> times;
    if(!options.frame_times.empty())times.reserve(160000);
    const auto start=SDL_GetTicksNS();
    eagler::presentation::SdlPresentationPacer pacer(SDL_GL_GetCurrentWindow(),options.limit);
    if(options.pace_replay)sdl_loop_start(&app);
    Uint64 previous=0;
    unsigned ticks=0,stages=0,consumed=0,final_stage_frame=0;
    std::int64_t score=0;
    bool started=false;
    while(ticks<1000000){
        if(options.pace_replay)pacer.Wait();
        if(!options.pace_replay&&closed())return write_frame_times(times)?0:1;
#ifdef __ANDROID__
        if(!pump_android_lifecycle())return 1;
        if(android_lifecycle.IsPaused()){SDL_Delay(10);previous=0;continue;}
#endif
        const auto previous_stage=app.state.game.stage;
        const bool already_playing=active_gameplay(app);
        touhou::sdl::Statistics graphics{};
        if(!options.frame_times.empty())graphics=*sdl_stats();
        const auto presented_before=sdl_stats()->presentations;
        const auto before=SDL_GetTicksNS();
#ifdef __ANDROID__
        touhou::sdl::current()->begin_presentation_frame();
#endif
        const bool ok=options.pace_replay?sdl_desktop_frame():eagler_replay_step(0)!=0;
#ifdef __ANDROID__
        touhou::sdl::current()->trace_context(app.state.game.stage,app.state.game.stage_frames,
                                            already_playing&&active_gameplay(app)&&app.state.game.stage==previous_stage);
#endif
        if(!options.pace_replay)sdl_audio_pump();
        if(!graphics_ok())return 1;
        const auto work=SDL_GetTicksNS()-before;
        const bool presented=sdl_stats()->presentations!=presented_before;
        if(!options.pace_replay||presented)++ticks;
        const auto* state=eagler_replay_state();
        consumed=std::max(consumed,state[0]);
        if(app.value.screen==7&&app.world&&app.world->actors.session){
            started=true;
            if(state[3]<8)stages|=1u<<state[3];
            score=std::int64_t(app.state.game.score)*10+app.state.game.score_units;
            final_stage_frame=app.state.game.stage_frames;
        }
        if(!options.frame_times.empty()&&(!options.pace_replay||presented||stopping||(started&&app.value.screen==4))){
            const bool active=already_playing&&active_gameplay(app)&&app.state.game.stage==previous_stage;
            times.push_back({state[3],state[0],app.state.game.stage_frames,work,previous?before-previous:0,active,std::int64_t(app.state.game.score)*10+app.state.game.score_units,app.engine.script_random.seed,app.engine.script_random.calls,graphics_since(graphics),input_sample(app)});
            previous=before;
        }
        if(options.pace_replay&&stopping)return write_frame_times(times)?exit_code:1;
        if(!ok){
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"%s",eagler_replay_error());
            return 1;
        }
        if(state[2]||(options.pace_replay&&started&&app.value.screen==4)){
            if(!write_frame_times(times))return 1;
            // The original title retires a cleared scene before trailing replay input.
            const bool complete=consumed&&stages==expected_stages&&score==expected_score;
            std::printf("%s ticks=%u recorded=%u consumed=%u stages=%02x expected_stages=%02x stage_frame=%u score=%lld expected_score=%lld seconds=%.3f\n",
                complete?"complete":"diverged",ticks,state[1],consumed,stages,expected_stages,
                final_stage_frame,static_cast<long long>(score),static_cast<long long>(expected_score),double(SDL_GetTicksNS()-start)/1e9);
            return complete?0:1;
        }
        if(options.pace_replay&&eagler::presentation::SwapPacesFrames(SDL_GL_GetCurrentWindow())&&!presented)
            SDL_DelayNS(100000);
    }
    SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Replay interrupted at tick %u",ticks);
    return 1;
}
}

#ifndef __ANDROID__
bool toggle_fullscreen(){
    static eagler::presentation::SdlFullscreen mode;
    auto* window=SDL_GL_GetCurrentWindow();
    mode.Remember(window);
    if(mode.Toggle(window)==eagler::presentation::SdlFullscreen::Change::Failed)return false;
    // A sync timeout can leave SDL's last error untouched.
    SDL_ClearError();
    if(!SDL_SyncWindow(window)){
        if(!*SDL_GetError())SDL_SetError("Timed out waiting for fullscreen change");
        return false;
    }
    return eagler::presentation::ConfigureSwapSynchronization(
        options.no_vsync||(!options.replay.empty()&&!options.pace_replay));
}
#endif
void request_stop(){stopping=true;}
void frame_finished(int result){if(result){exit_code=result==2?1:0;request_stop();}}
bool limit_presentation(){return options.limit;}
bool chinese_saves(){return options.chinese;}
bool practice_enabled(){return options.practice;}
int practice_locale(){return options.locale;}
void write_practice_csv(const char* data){
    const auto path=(options.save/"APS.csv").u8string();
    if(!SDL_SaveFile(path.c_str(),data,std::strlen(data)))SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"%s",SDL_GetError());
}
std::string replay_source(const std::string& name){return name==replay_name?options.replay.u8string():std::string{};}
}

namespace th10 {
std::string sdl_host_path(const char* path){
    if(std::string_view(path)=="/game/th10.dat"&&!desktop::options.archive.empty())return desktop::options.archive.u8string();
    const std::string_view name(path);
    if(name.empty()||name.front()!='/')return path;
    constexpr std::string_view prefix="/savesth10/";
    const bool save=name.substr(0,prefix.size())==prefix;
    const auto& root=save?desktop::options.save:desktop::options.content;
    const auto resolved=root/std::filesystem::u8path(name.substr(save?prefix.size():1));
#ifdef __ANDROID__
    // SDL file I/O reads bundled host fonts from APK assets by relative name.
    if(!save&&name.substr(0,7)=="/fonts/"&&!std::filesystem::exists(resolved))return std::string(name.substr(1));
#endif
    return resolved.u8string();
}
}

int main(int argc,char** argv){
    using namespace th10::desktop;
    if(argc==2&&std::string_view(argv[1])=="--help"){usage();return 0;}
    if(!parse(argc,argv)){usage();return 2;}
    if(!initialize_paths()){
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot create the save directory: %s",SDL_GetError());
        return 1;
    }
#ifndef __ANDROID__
    configure_egl();
#endif
#ifdef EAGLER_NATIVE_TOUCH
#ifdef __ANDROID__
    initialize_android_touch(set_touch_volume);
#endif
    if(!eagler::touch::Configure(options.touch_config.u8string().c_str()))return 2;
#ifndef __ANDROID__
    eagler::audio::LauncherVolume::BindTouch<set_touch_volume>();
#endif
#endif
#ifdef __ANDROID__
    playerfront::requested=options.player_front&&options.replay.empty()&&
        (options.latency=="stable"||options.latency=="adaptive");
    if(!android_lifecycle.Start()){
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot watch Android lifecycle: %s",SDL_GetError());
        return 1;
    }
#endif
    sdl_music_enabled(options.music);
    sdl_ogg_decode_mode(options.decode_full);
    SDL_Time now=0;
    SDL_GetCurrentTime(&now);
    const auto seed=options.replay.empty()?u32(SDL_NS_TO_MS(now)):100000u;
    auto* app=sdl_game_open(0,seed);
    if(!app){
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot open th10 content or video: %s",SDL_GetError());
#ifdef __ANDROID__
        android_lifecycle.Stop();
#endif
        sdl_game_close();
        SDL_Quit();
        return 1;
    }
    application_touch_display(app,options.always_hitbox?1:0);
    if(options.fullscreen){
#ifdef __ANDROID__
        auto* window=SDL_GL_GetCurrentWindow();
        if(!SDL_SetWindowFullscreen(window,true)||!SDL_SyncWindow(window)||
           !(SDL_GetWindowFlags(window)&SDL_WINDOW_FULLSCREEN)||!eagler::presentation::ConfigureSwapSynchronization()){
#else
        if(!toggle_fullscreen()){
#endif
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot enter fullscreen: %s",SDL_GetError());
            sdl_game_close();SDL_Quit();return 1;
        }
    }
    const bool unpaced_replay=!options.replay.empty()&&!options.pace_replay;
    if((options.no_vsync||unpaced_replay)&&!eagler::presentation::ConfigureSwapSynchronization(true)){
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot turn off VSync: %s",SDL_GetError());
        sdl_game_close();SDL_Quit();return 1;
    }
#ifdef __ANDROID__
    touhou::sdl::current()->configure_display_monitor(options.replay.empty()||options.pace_replay);
    if(!options.frame_times.empty()) {
        auto path=options.frame_times;path+=".present.csv";
        if(eagler::io::OutputAliasesInput(path,{options.replay,options.archive,options.content/"game/th10.dat"})) {
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Presentation trace refers to an input file");
            sdl_game_close();SDL_Quit();return 1;
        }
        touhou::sdl::current()->begin_present_trace(path.string());
    }
#endif
#ifdef TH_ENABLE_THPRAC
    practice_enable(app,options.practice);
#endif
    if(!options.replay.empty())exit_code=run_replay(*app);
    else{
        eagler::presentation::LauncherPresentation launch;
        sdl_loop_start(app);
        eagler::presentation::SdlPresentationPacer pacer(SDL_GL_GetCurrentWindow(),options.limit);
#ifdef __ANDROID__
        auto& timing=touhou::sdl::current()->timing;
        timing.adaptive=options.latency=="adaptive";
        timing.full=options.latency=="front";
        pacer.UseGameTiming(timing,!playerfront::requested);
        SDL_Log("Input latency: %s player=%d limit60=%d",options.latency.c_str(),playerfront::requested,options.limit);
#endif
        std::vector<FrameSample> times;
        if(!options.frame_times.empty())times.reserve(160000);
        Uint64 previous=0;
        while(!stopping&&launch.Ok()){
#ifdef __ANDROID__
            if(!pump_android_lifecycle()){exit_code=1;break;}
            if(android_lifecycle.IsPaused()){pacer.Reset();SDL_Delay(10);continue;}
#endif
            pacer.Wait();
            const bool recording=!options.frame_times.empty()&&times.size()<1000000;
            touhou::sdl::Statistics graphics{};
            if(recording)graphics=*sdl_stats();
            const auto before=recording?SDL_GetTicksNS():0;const auto stage=app->state.game.stage;
            const bool was_playing=recording&&active_gameplay(*app);
            const auto presented_before=sdl_stats()->presentations;
#ifdef __ANDROID__
            touhou::sdl::current()->begin_presentation_frame();
#endif
            const bool alive=sdl_desktop_frame();
#ifdef __ANDROID__
            touhou::sdl::current()->trace_context(app->state.game.stage,app->state.game.stage_frames,
                                                was_playing&&active_gameplay(*app)&&stage==app->state.game.stage);
#endif
            const bool presented=sdl_stats()->presentations!=presented_before;
            // A close consumed during input can still leave a final draw to swap.
            if(presented&&!stopping)launch.Presented();
            if(recording&&(presented||!alive||stopping)){
                const auto work=SDL_GetTicksNS()-before;
                bool active=was_playing&&active_gameplay(*app)&&stage==app->state.game.stage;
#ifdef __ANDROID__
                active=active&&!android_lifecycle.IsPaused();
#endif
                times.push_back({u32(app->state.game.stage),0,app->state.game.stage_frames,work,previous?before-previous:0,active,std::int64_t(app->state.game.score)*10+app->state.game.score_units,app->engine.script_random.seed,app->engine.script_random.calls,graphics_since(graphics),input_sample(*app)});
                previous=before;
                if(times.size()==1000000)SDL_Log("Frame recording reached its sample limit");
            }
            if(!graphics_ok()){exit_code=1;break;}
            if(!alive)break;
#ifdef __ANDROID__
            if(eagler::presentation::SwapPacesFrames(SDL_GL_GetCurrentWindow())&&!presented)
                SDL_DelayNS(100000);
#endif
        }
        if(!launch.Ok()||!write_frame_times(times))exit_code=1;
    }
    if(const char* error=sdl_audio_open_error();exit_code&&*error)
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"%s",error);
    sdl_game_close();
#ifdef __ANDROID__
    android_lifecycle.Stop();
#endif
    SDL_Quit();
    return exit_code;
}
