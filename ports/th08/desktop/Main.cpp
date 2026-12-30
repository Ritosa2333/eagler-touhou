#include <eagler/io/OutputPath.hpp>
#include <eagler/replay/Workspace.hpp>
#include "Host.hpp"
#include "Renderer.hpp"
#include "PlatformHost.hpp"

#include <SDL3/SDL.h>
#include <SDL3/SDL_main.h>
#include <eagler/presentation/LauncherPresentation.hpp>
#include <eagler/presentation/SdlPresentationPacer.hpp>
#include <eagler/presentation/SdlLinkedGles.hpp>
#ifdef __ANDROID__
#include <eagler/presentation/SdlAndroidLifecycle.hpp>
#endif
#ifdef EAGLER_NATIVE_TOUCH
#ifdef __ANDROID__
#include "TouchHost.hpp"
#else
#include <eagler/audio/LauncherVolume.hpp>
#endif
#include <eagler/input/NativeTouch.hpp>
#endif
#include <eagler/presentation/SdlSwapInterval.hpp>

#include <charconv>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <limits>
#include <memory>
#include <optional>
#include <string_view>
#ifdef TH08_NATIVE_ROOM
#include "RollbackDriver.hpp"
#include "SessionSetup.hpp"
#include "LauncherSetup.hpp"
#include <eagler/netplay/RoomHost.hpp>
#include <eagler/overlay/RoomChat.hpp>
#include <eagler/io/NativeRuntime.hpp>
#include <nlohmann/json.hpp>
#include <algorithm>
#include <stdexcept>
#endif

namespace th08 {
extern "C" {
BrowserRuntime* sdl_game_open(u32 milliseconds);
u32 sdl_prepare_total();
i32 sdl_prepare_next();
bool sdl_game_initialize();
void sdl_game_close();
void sdl_loop_start();
void sdl_loop_stop();
#ifdef __ANDROID__
bool sdl_prepare_loading();
bool sdl_draw_loading(u32 advance);
void sdl_loop_pause(u32);
void sdl_keys_clear();
#endif
bool sdl_desktop_frame(bool profile=false);
i32 sdl_loop_tick(BrowserRuntime*,double,u32);
void sdl_music_source(u32);
void sdl_music_enabled(u32);
void sdl_ogg_decode_mode(u32);
const u32* sdl_audio_stats();
const u32* sdl_music_stats();
#ifdef EAGLER_NATIVE_TOUCH
void set_touch_volume(int music,int effects,bool committed);
#endif
#ifdef TH08_NATIVE_ROOM
bool sdl_room_preview();
bool sdl_room_preview_ready();
bool sdl_room_return();
u32 browser_multiplayer_configure(BrowserRuntime*,const u32*,u32);
u32 multiplayer_spectator_result(BrowserRuntime*,const u8*,u32);
const u32* multiplayer_replay_gameplay_state(BrowserRuntime*);
#endif
}
}

namespace th08::desktop {
namespace {
namespace fs=std::filesystem;
struct Options {
    fs::path content;
    fs::path archive;
    fs::path save;
    fs::path replay;
    fs::path trace;
    fs::path frame_times;
#ifdef TH08_NATIVE_ROOM
    fs::path room;
    std::string roomJson;
    bool hasRoom()const{return !room.empty()||!roomJson.empty();}
#endif
    std::string music="ogg";
    std::optional<unsigned> stage;
    bool uncapped=false;
    bool limit_presentation=false;
    bool practice=true;
    bool decode_full=false;
    bool always_hitbox=false;
#ifdef EAGLER_NATIVE_TOUCH
    std::string touch_config;
#endif
    bool no_vsync=false;
#ifdef __ANDROID__
    bool adaptive=false;
#endif
    int practice_language=0;
} options;

bool stopping=false;
int exit_code=0;

#ifdef __ANDROID__
eagler::presentation::SdlAndroidLifecycle android_lifecycle;
bool pump_android_lifecycle(){
    if(!android_lifecycle.Pump([](bool paused){
        sdl_keys_clear();
        sdl_loop_pause(paused);
    })){
        exit_code=1;
        stopping=true;
    }else if(SDL_HasEvent(SDL_EVENT_QUIT)){
        stopping=true;
    }
    return !stopping;
}

// Loading can outlast an Android surface. Let SDL bind the foreground window
// before uploading more resources or initializing the first scene.
bool resume_android_loading(){
    while(pump_android_lifecycle()){
        if(!android_lifecycle.IsPaused())return true;
        SDL_Delay(10);
    }
    return false;
}
#endif

bool graphics_ok(){
    if(const char* error=sdl_error();*error){
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"%s",error);
        exit_code=1;
        stopping=true;
        return false;
    }
    return true;
}

void wait_for_presentation(){
    static eagler::presentation::SdlPresentationPacer pacer(SDL_GL_GetCurrentWindow(),options.limit_presentation);
    pacer.Wait();
}

void run_display_loop(eagler::presentation::LauncherPresentation* launch=nullptr){
    eagler::presentation::SdlPresentationPacer pacer(SDL_GL_GetCurrentWindow(),options.limit_presentation);
#ifdef __ANDROID__
    eagler::presentation::AndroidFrameTiming timing;
    timing.adaptive=options.adaptive;
    if(timing.adaptive)pacer.UseGameTiming(timing);
#endif
    while(!stopping){
#ifdef __ANDROID__
        if(!pump_android_lifecycle())break;
        if(android_lifecycle.IsPaused()){pacer.Reset();SDL_Delay(10);continue;}
#endif
        pacer.Wait();
        const auto before=launch?sdl_stats()->presentations:0;
        const bool alive=sdl_desktop_frame();
        if(!graphics_ok()||!alive)break;
        // A close collected by the input poll can still finish the current draw.
        if(launch&&!stopping&&sdl_stats()->presentations!=before){
            launch->Presented();
            if(!launch->Ok()){exit_code=1;break;}
            launch=nullptr;
        }
    }
}

#ifdef TH08_NATIVE_ROOM
bool room_return=false;

struct Room {
    std::vector<u32> words;
    std::string relay,viewer;
    std::unique_ptr<eagler::netplay::RoomHost> host;
};

nlohmann::json read_room(const eagler::io::NativeRuntime& installed){
    if(!options.roomJson.empty()){
        if(options.roomJson.size()>32*1024)throw std::runtime_error("Room setup is too large");
        return multiplayer::launcher_setup(nlohmann::json::parse(options.roomJson),installed);
    }
    std::ifstream file(options.room,std::ios::binary|std::ios::ate);
    const auto size=file.tellg();
    if(size<=0||size>std::streamoff(32*1024))throw std::runtime_error("Room setup is missing or too large");
    file.seekg(0);
    return nlohmann::json::parse(file);
}

Room load_room(const eagler::io::NativeRuntime& installed){
    const auto data=read_room(installed);
    if(data.value("runtimeGeneration",std::string{})!=installed.runtimeGeneration)
        throw std::runtime_error("th08 room requires the prepared Runtime generation");
    const auto& words=data.at("setup");
    if(!words.is_array()||words.size()>23)throw std::runtime_error("Invalid room setup");
    Room room;
    for(const auto& word:words){
        if(!word.is_number_unsigned()||word.get<std::uint64_t>()>UINT32_MAX)throw std::runtime_error("Invalid room setup word");
        room.words.push_back(word.get<u32>());
    }
    multiplayer::SessionSetup setup;
    if(!multiplayer::decode_session_setup(setup,room.words.data(),room.words.size())||!setup.session_id||
       !std::equal(setup.build,setup.build+4,installed.build.begin()))
        throw std::runtime_error("th08 room requires the prepared Runtime build");
    room.relay=data.at("relay").get<std::string>();
    room.viewer=data.value("spectator",std::string{});
    if(!options.roomJson.empty()){
        room.host=std::make_unique<eagler::netplay::RoomHost>(
            "th08mp",room.relay,data.at("lobbyClientId").get<std::string>(),data.at("run").get<u32>());
    }
    return room;
}
#endif

void usage(){
    std::puts("th08 --content DIRECTORY [--save DIRECTORY] [--music ogg|midi|none]\n"
              "     [--replay FILE [--stage 0..8] [--uncapped [--trace FILE]] [--frame-times FILE]]\n"
              "     [--limit-presentation-to-60] [--ogg-full] [--no-thprac]\n"
              "     [--thprac-locale chs|en|ja]");
#ifdef EAGLER_NATIVE_TOUCH
    std::puts("     [--touch-config FILE]");
#endif
#ifdef TH08_NATIVE_ROOM
    std::puts("     [--room FILE | --launcher-room] [--frame-times FILE]");
#endif
}

bool parse(int argc,char** argv){
    for(int i=1;i<argc;++i){
        const std::string_view name=argv[i];
        if(name=="--uncapped"){options.uncapped=true;continue;}
#ifdef __ANDROID__
        if(name=="--adaptive-pacing"){options.adaptive=true;continue;}
#endif
        if(name=="--no-vsync"){options.no_vsync=true;continue;}
        if(name=="--no-music"){options.music="none";continue;}
        if(name=="--always-hitbox"){options.always_hitbox=true;continue;}
        if(name=="--paced")continue;
        if(name=="--limit-presentation-to-60"){options.limit_presentation=true;continue;}
        if(name=="--ogg-full"){options.decode_full=true;continue;}
        if(name=="--no-thprac"){options.practice=false;continue;}
#if defined(TH08_NATIVE_ROOM) && !defined(__ANDROID__)
        if(name=="--launcher-room"&&!options.hasRoom()){
            options.roomJson=eagler::netplay::RoomHost::ReadLaunch();
            continue;
        }
#endif
        if(i+1>=argc)return false;
        const std::string_view value=argv[++i];
        if(name=="--content")options.content=fs::u8path(value);
        else if(name=="--archive")options.archive=fs::u8path(value);
#ifdef EAGLER_NATIVE_TOUCH
        else if(name=="--touch-config")options.touch_config=value;
#endif
        else if(name=="--save")options.save=fs::u8path(value);
        else if(name=="--replay")options.replay=fs::u8path(value);
        else if(name=="--trace")options.trace=fs::u8path(value);
        else if(name=="--frame-times")options.frame_times=fs::u8path(value);
#ifdef TH08_NATIVE_ROOM
        else if(name=="--room"&&!options.hasRoom()&&!value.empty())options.room=fs::u8path(value);
#ifdef __ANDROID__
        else if(name=="--room-json"&&!options.hasRoom()&&!value.empty())options.roomJson=value;
#endif
#endif
        else if(name=="--stage"){
            const auto end=value.data()+value.size();
            const auto number=std::from_chars(value.data(),end,options.stage.emplace());
            if(number.ec!=std::errc{}||number.ptr!=end||options.stage>8)return false;
        }else if(name=="--music"&&(value=="ogg"||value=="none"
#ifndef __ANDROID__
                                  ||value=="midi"
#endif
                                  ))options.music=value;
        else if(name=="--thprac-locale"&&(value=="chs"||value=="en"||value=="ja"))options.practice_language=value=="ja"?2:value=="en"?1:0;
        else return false;
    }
    if(eagler::io::OutputAliasesInput(options.frame_times,{options.archive,options.replay,options.trace})||
       eagler::io::OutputAliasesInput(options.trace,{options.archive,options.replay,options.frame_times})){
        std::fputs("Diagnostic output refers to an input file or another output\n",stderr);
        return false;
    }
#ifdef TH08_NATIVE_ROOM
    if(eagler::io::OutputAliasesInput(options.frame_times,{options.room})){
        std::fputs("Frame-time output refers to the room input\n",stderr);
        return false;
    }
    if(options.hasRoom()&&(!options.replay.empty()||!options.trace.empty()))return false;
    if(options.hasRoom())return !options.content.empty()&&!options.uncapped&&!options.stage;
#endif
    return !options.content.empty()
        &&(!options.replay.empty()||(!options.uncapped&&!options.stage&&options.frame_times.empty()))
        &&(options.trace.empty()||options.uncapped);
}

bool initialize_paths(){
    if(options.save.empty()){
#ifdef TH08_NATIVE_ROOM
        constexpr const char* save_product="th08-multiplayer";
#else
        constexpr const char* save_product="th08";
#endif
        std::unique_ptr<char,decltype(&SDL_free)> pref(SDL_GetPrefPath("Eagler",save_product),SDL_free);
        if(!pref)return false;
        options.save=fs::u8path(pref.get());
    }
    return SDL_CreateDirectory((options.save/"replay").u8string().c_str());
}

bool open_replay_trace(std::ofstream& trace){
    if(options.trace.empty())return true;
    if(eagler::io::OutputAliasesInput(options.trace,{options.replay,options.frame_times}))return false;
    trace.open(options.trace,std::ios::binary|std::ios::trunc);
    if(!trace){
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot open the replay trace");
        return false;
    }
    trace.precision(std::numeric_limits<double>::max_digits10);
    return true;
}

void write_replay_sample(std::ostream& out,BrowserRuntime& runtime){
    const auto& app=runtime.app;
    const auto& game=app.game;
#ifdef TH08_NATIVE_ROOM
    const auto frame=runtime.replay_archive.Cursor();
#else
    const auto& cursor=game.playback.stream;
    const auto frame=cursor.frame;
#endif
    const auto& player=game.player_state;
    const auto& random=app.session.random;
    const auto& numbers=app.session.numbers;
    const auto& position=player.motion.movement.position;
    out<<"{\"frame\":"<<frame<<",\"stage\":"<<game.globals.stage
       <<",\"gameFrames\":"<<game.enemies.state.frames<<",\"controlFrames\":"<<game.control.state.frames
       <<",\"flags\":"<<game.globals.game_flags<<",\"rng\":"<<random.seed
       <<",\"rngCalls\":"<<random.calls<<",\"player\":["<<double(position.x)<<','<<double(position.y)
       <<"],\"playerState\":"<<unsigned(u8(player.life.state))<<",\"keys\":"<<game.playback.input.current
       <<",\"numbers\":[";
    const auto* bytes=reinterpret_cast<const unsigned char*>(&numbers);
    for(size_t i=0;i<sizeof(numbers);++i){
        if(i)out<<',';
        out<<unsigned(bytes[i]);
    }
    out<<']';
#ifdef TH08_NATIVE_ROOM
    const auto* gameplay=multiplayer_replay_gameplay_state(&runtime);
    out<<",\"inGame\":"<<(app.in_game()?"true":"false")<<",\"gameplayState\":[";
    for(unsigned i=0;i<13;++i){if(i)out<<',';out<<gameplay[i];}
    out<<']';
#endif
    out<<"}\n";
}

struct FrameMeasurement {
    Uint64 duration_ns;
    Uint64 interval_ns;
    int stage;
    int replay_frame;
    bool active_gameplay;
    TickTiming timing;
};

bool write_frame_times(const std::vector<FrameMeasurement>& frames){
    if(options.frame_times.empty())return true;
    if(eagler::io::OutputAliasesInput(options.frame_times,{options.replay,options.trace}))return false;
#ifdef TH08_NATIVE_ROOM
    if(eagler::io::OutputAliasesInput(options.frame_times,{options.room}))return false;
#endif
    std::ofstream out(options.frame_times,std::ios::binary|std::ios::trunc);
    out<<"tick,stage,replay_frame,work_ns,logic_ns,draw_ns,present_ns,audio_ns,active_gameplay,interval_ns\n";
    for(size_t i=0;i<frames.size();++i){
        const auto& sample=frames[i];
        out<<i+1<<','<<sample.stage<<','<<sample.replay_frame<<','<<sample.duration_ns<<','
           <<sample.timing.logic<<','<<sample.timing.draw<<','<<sample.timing.present<<','<<sample.timing.audio<<','
           <<sample.active_gameplay<<','<<sample.interval_ns<<'\n';
    }
    out.close();
    return bool(out);
}

#ifndef TH08_NATIVE_ROOM
int run_replay(BrowserRuntime& runtime){
    size_t size=0;
    std::unique_ptr<void,decltype(&SDL_free)> data(SDL_LoadFile(options.replay.u8string().c_str(),&size),SDL_free);
    constexpr const char* name="replay/desktop.rpy";
    ReplayPlayback replay;
    if(!data||size>128*1024*1024||!replay.load(static_cast<const u8*>(data.get()),u32(size))
            ||!runtime.put(name,static_cast<const u8*>(data.get()),u32(size)))return 1;
    const auto start_stage=eagler::replay::SelectStage(options.stage,0,8,[&](unsigned n){return replay.has_stage(n);});
    if(!start_stage||!runtime.app.begin_local_replay(name,i32(*start_stage))){
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot start the selected replay stage");
        return 1;
    }
    if(!options.uncapped&&options.frame_times.empty()){
        sdl_loop_start();
        run_display_loop();
        return exit_code;
    }

    std::ofstream trace;
    if(!open_replay_trace(trace))return 1;
    const unsigned expected_stages=replay.stage_mask()&(~0u << *start_stage);
    u32 expected_score=0;
    for(int i=8;i>=int(*start_stage);--i){
        ReplayStage recorded;
        if(replay.snapshot(i,recorded)){expected_score=recorded.end_score;break;}
    }
    if(replay.metadata().spell_number>=0)expected_score=replay.metadata().spell_score;

    std::vector<FrameMeasurement> frame_times;
    if(!options.frame_times.empty())frame_times.reserve(150000);
    if(!options.uncapped)sdl_loop_start();
    const auto start=SDL_GetTicksNS();
    unsigned ticks=0,stages=0;
    int stage=-1, sampled_stage=-1, sampled_frame=-1;
    u32 final_score=0;
    Uint64 previous_sample=0;
    while(!stopping){
#ifdef __ANDROID__
        if(!pump_android_lifecycle())return 1;
        if(android_lifecycle.IsPaused()){SDL_Delay(10);previous_sample=0;continue;}
#endif
        if(!options.uncapped)wait_for_presentation();
        const auto before=SDL_GetTicksNS();
        const int result=options.uncapped?sdl_loop_tick(&runtime,1./60.,!options.frame_times.empty())
                                           :sdl_desktop_frame(true)?exit_code:2;
        if(!graphics_ok())return 1;
        const auto after=SDL_GetTicksNS();
        const auto timing=last_tick_timing();
        if(!options.uncapped&&!timing.submitted&&!result&&!stopping)continue;
        ++ticks;
        if(!options.frame_times.empty()){
            const auto& app=runtime.app;
            const auto& game=app.game;
            const bool in_game=app.in_game();
            const int frame=in_game?game.playback.stream.frame:-1;
            const bool active=in_game&&frame>0&&!app.loading_game()&&!game.control.state.load_state
                &&!(game.globals.game_flags&0x60)&&!game.paused&&!game.retrying;
            const auto interval=previous_sample?after-previous_sample:0;
            frame_times.push_back({after-before,interval,in_game?int(game.globals.stage):-1,frame,active,timing});
            previous_sample=after;
        }
        if(result){
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Replay ended with runtime status %d at tick %u",result,ticks);
            return 1;
        }
        if(runtime.app.in_game()){
            const int next=runtime.app.game.globals.stage;
            if(next>=0&&next<9&&next!=stage){
                stage=next;
                stages|=1u<<stage;
                std::printf("stage=%d tick=%u\n",stage,ticks);
                std::fflush(stdout);
            }
            const auto& game=runtime.app.game;
            const int frame=game.playback.stream.frame;
            if(trace.is_open()&&frame>0&&runtime.app.supervisor.state.target==2
                &&(game.globals.game_flags&12)==12&&(stage!=sampled_stage||frame!=sampled_frame)){
                write_replay_sample(trace,runtime);
                sampled_stage=stage;
                sampled_frame=frame;
            }
            final_score=runtime.app.session.numbers.score;
        }else if(stages&&runtime.status(0)==1){
            const double seconds=double(SDL_GetTicksNS()-start)/1e9;
            if(trace.is_open())trace.close();
            const bool times_saved=write_frame_times(frame_times);
            if(!times_saved)SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot write frame timing report");
            const bool matches=stages==expected_stages&&final_score==expected_score&&bool(trace)&&times_saved;
            std::printf("%s frames=%u stages=%03x expected_stages=%03x score=%u expected_score=%u seconds=%.3f\n",
                        matches?"complete":"diverged",ticks,stages,expected_stages,final_score,expected_score,seconds);
            return matches?0:1;
        }
    }
    SDL_Log("Replay interrupted at tick %u",ticks);
    return 1;
}
#else
bool prepare_replay(BrowserRuntime& runtime){
    size_t size=0;
    std::unique_ptr<void,decltype(&SDL_free)> bytes(SDL_LoadFile(options.replay.u8string().c_str(),&size),SDL_free);
    return bytes&&size<=64*1024*1024&&runtime.prepare_replay(static_cast<const u8*>(bytes.get()),u32(size),options.stage.value_or(0));
}

bool active_gameplay(const GameApplication& app){
    const auto& game=app.game;
    return app.in_game()&&!app.loading_game()&&!game.paused&&!game.retrying&&
        !game.menus.context.pause_state&&!game.menus.context.show_retry&&!(game.globals.game_flags&0x20);
}

void record_frame(std::vector<FrameMeasurement>& times,Uint64& previous,Uint64 before,Uint64 work,
                  const GameApplication& app,u32 position,bool active){
    times.push_back({work,previous?before-previous:0,int(app.game.globals.stage),
        position==Netplay::INVALID_FRAME?-1:int(position),active,last_tick_timing()});
    previous=before;
}

int run_replay(BrowserRuntime& runtime){
    std::ofstream trace;
    if(!open_replay_trace(trace))return 1;
    u32 sampled=Netplay::INVALID_FRAME;
    std::vector<FrameMeasurement> times;
    if(!options.frame_times.empty())times.reserve(160000);
    const bool profile=!options.frame_times.empty();
    if(!options.uncapped)sdl_loop_start();
    const auto start=SDL_GetTicksNS();
    Uint64 previous=0;
    while(!stopping&&!runtime.ReplayFinished()&&!runtime.replay_archive.Complete()){
        if(!options.uncapped)wait_for_presentation();
        const auto before=SDL_GetTicksNS();
        const int result=options.uncapped?sdl_loop_tick(&runtime,1./60.,profile):sdl_desktop_frame(profile)?exit_code:2;
        const auto work=SDL_GetTicksNS()-before;
        if(!graphics_ok()||result||stopping)return 1;
        const auto frame=runtime.replay_archive.Cursor();
        if(trace.is_open()&&frame>0&&frame!=sampled){
            write_replay_sample(trace,runtime);
            sampled=frame;
        }
        if(!options.frame_times.empty()&&(options.uncapped||last_tick_timing().submitted))
            record_frame(times,previous,before,work,runtime.app,frame,active_gameplay(runtime.app));
    }
    if(trace.is_open())trace.close();
    if(!trace){
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot write the replay trace");
        return 1;
    }
    if(stopping||!write_frame_times(times))return 1;
    std::printf("complete frames=%u recorded=%u seconds=%.3f\n",
        runtime.replay_archive.Cursor(),runtime.replay_archive.Info().frameCount,double(SDL_GetTicksNS()-start)/1e9);
    return 0;
}

int run_room(BrowserRuntime& runtime,const Room& room){
    try{
        const auto& words=room.words;
        const auto& relay=room.relay;
        const auto& viewer=room.viewer;
        if(!sdl_room_preview())return 1;
        if(room.host)eagler::overlay::AttachNativeRoomChat(*room.host,
            (options.content/"unifont.otf").u8string(),eagler::overlay::RoomChatLayout::Cooperative);
        sdl_loop_start();
        const auto deadline=SDL_GetTicks()+10000;
        while(!stopping&&!sdl_room_preview_ready()&&SDL_GetTicks()<deadline){
            wait_for_presentation();
            const bool alive=sdl_desktop_frame();
            if(!graphics_ok()||!alive)break;
        }
        if(stopping)return exit_code;
        if(!sdl_room_preview_ready()||!browser_multiplayer_configure(&runtime,words.data(),u32(words.size()))||
            !(viewer.empty()?runtime.connect_network(relay.c_str()):runtime.connect_spectator(relay.c_str(),viewer.c_str()))){
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot start the th08 room");
            return 1;
        }
        auto& network=runtime.network_driver()->Network();
        u32 traced=0;
        bool traced_results=false;
        std::vector<u8> replay;
        std::vector<FrameMeasurement> times;
        Uint64 previous=0;
        const bool profile=!options.frame_times.empty();
        bool started=false;
        while(!stopping&&!room_return){
#ifdef __ANDROID__
            if(!pump_android_lifecycle())break;
            if(android_lifecycle.IsPaused()){
                // Keep the room and transport alive without drawing, taking
                // local input or advancing the simulation in the background.
                if(room.host)room.host->Pump(runtime.app.session.netplay.CanStart());
                if(!network.Pump(false)){
                    if(!room.host||!started||!network.PeerDisconnected())exit_code=1;
                    break;
                }
                SDL_Delay(10);
                previous=0;
                continue;
            }
#endif
            wait_for_presentation();
            const auto before=profile?SDL_GetTicksNS():0;
            const bool alive=sdl_desktop_frame(profile);
            if(!graphics_ok())break;
            if(room.host&&started&&exit_code&&network.PeerDisconnected()){
                SDL_Log("TH08_PEER_LEFT");
                exit_code=0;
                break;
            }
            if(!alive)break;
            const auto work=profile?SDL_GetTicksNS()-before:0;
            const auto& net=runtime.app.session.netplay;
            if(room.host){
                started=started||net.CanStart();
                room.host->Pump(net.CanStart());
                // Finishing the shared simulation still leaves each player
                // their own score, name and replay menus. Once this player
                // reaches Title, give the room back to the launcher.
                if(net.Retired()&&!net.Spectator()&&runtime.app.supervisor.state.active==i32(Scene::Title))break;
                if(eagler::overlay::TakeRoomReturnRequest()){room_return=true;break;}
            }
            if(!net.Spectator()&&network.CalibrationStatus()[1]==unsigned(Netplay::AdonisStartup::Stage::Unavailable)+1){
                SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Network timing measurement could not complete. Return to the lobby and retry.");
                room_return=true;
                break;
            }
            const auto position=net.Spectator()?network.StagePlayback().Position():net.LastFrame();
            if(profile&&last_tick_timing().submitted)
                record_frame(times,previous,before,work,runtime.app,position,
                    active_gameplay(runtime.app)&&(!net.Spectator()||!network.StagePlayback().Paused()));
            if(profile&&!traced_results&&!net.Spectator()&&net.Retired()&&
               runtime.app.supervisor.state.active==i32(Scene::GameResults)){
                SDL_Log("TH08_ROOM_RESULTS %u",position);
                traced_results=true;
            }
            if(profile&&position!=Netplay::INVALID_FRAME&&position>=traced+60){
                traced=position;
                SDL_Log("TH08_ROOM_FRAME %u %u",position,net.Spectator());
            }
            if(net.Spectator()){
                if(replay.empty())network.TakeSpectatorReplay(replay);
                const auto& playback=network.StagePlayback();
                if(!replay.empty()&&playback.History().Ended()&&!playback.Paused()&&!playback.Seeking()&&
                    playback.Position()>=playback.History().Received()){
                    multiplayer_spectator_result(&runtime,replay.data(),u32(replay.size()));
                    replay.clear();
                }
            }
        }
        if(!write_frame_times(times))return 1;
        if(exit_code)SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"%s",network.Error());
        if(room.host)return exit_code;
        if(room_return||exit_code){
            if(stopping&&exit_code==0)return 0;
            sdl_loop_stop();
            if(!sdl_room_return())return 1;
            if(profile)SDL_Log("TH08_ROOM_RETURN");
            stopping=false;
            exit_code=0;
            sdl_loop_start();
            run_display_loop();
        }
        return exit_code;
    }catch(const std::exception& error){
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot load the th08 room: %s",error.what());
        return 1;
    }
}
#endif
}

void request_stop(){stopping=true;}
#ifdef TH08_NATIVE_ROOM
void request_room_return(){room_return=true;}
#endif
bool practice_enabled(){return options.practice;}
int practice_locale(){return options.practice_language;}
int th08_limit_presentation_to_60(){return options.limit_presentation;}
void th08_frame_finished(int result,double){
    if(result){exit_code=result==2?1:0;request_stop();}
}
bool write_practice_file(const char* filename,const void* data,std::size_t size){
    return SDL_SaveFile((options.save/filename).u8string().c_str(),data,size);
}
std::vector<char> read_practice_file(const char* filename){
    size_t size=0;
    std::unique_ptr<char,decltype(&SDL_free)> bytes(
        static_cast<char*>(SDL_LoadFile((options.save/filename).u8string().c_str(),&size)),SDL_free);
    if(!bytes)return {};
    return {bytes.get(),bytes.get()+size};
}
}

namespace th08 {
std::string sdl_host_path(const char* path){
    const std::string_view name(path);
    if(name.empty()||name.front()!='/')return path;
    if(name=="/game/th08.dat"&&!desktop::options.archive.empty())return desktop::options.archive.u8string();
#ifdef TH08_NATIVE_ROOM
    constexpr std::string_view save_prefix="/savesth08-multiplayer/";
#else
    constexpr std::string_view save_prefix="/savesth08/";
#endif
    if(name.substr(0,save_prefix.size())==save_prefix)
        return (desktop::options.save/std::filesystem::u8path(name.substr(save_prefix.size()))).u8string();
    return (desktop::options.content/std::filesystem::u8path(name.substr(1))).u8string();
}
}

int main(int argc,char** argv){
    using namespace th08;
    using namespace th08::desktop;
    if(argc==2&&std::string_view(argv[1])=="--help"){usage();return 0;}
#ifdef TH08_NATIVE_ROOM
    Room room;
    try{
#ifndef __ANDROID__
        if(argc==2&&std::string_view(argv[1])=="--room-generation"){
            const auto installed=eagler::io::ReadDesktopNativeRuntime("th08mp",EAGLER_NATIVE_TARGET);
            return std::puts(installed.runtimeGeneration.c_str())<0?1:0;
        }
#endif
        if(!parse(argc,argv)){usage();return 2;}
#ifdef __ANDROID__
        const auto installed=eagler::io::ReadAndroidRoomRuntime("th08mp-room-runtime.json");
#else
        const auto installed=eagler::io::ReadDesktopNativeRuntime("th08mp",EAGLER_NATIVE_TARGET);
#endif
        if(installed.OutputAliases(options.frame_times))throw std::runtime_error("Frame-time output refers to a Runtime input");
        if(installed.OutputAliases(options.trace))throw std::runtime_error("Replay trace refers to a Runtime input");
        if(options.hasRoom())room=load_room(installed);
    }catch(const std::exception& error){
        std::fprintf(stderr,"%s\n",error.what());
        return 1;
    }
#else
    if(!parse(argc,argv)){usage();return 2;}
#endif
    std::optional<eagler::presentation::LauncherPresentation> launch;
#ifndef TH08_NATIVE_ROOM
    if(options.replay.empty()){
        launch.emplace();
        if(!launch->Ok())return 1;
    }
#endif
    if(!initialize_paths()){
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot create the save directory: %s",SDL_GetError());
        return 1;
    }
#ifdef EAGLER_NATIVE_TOUCH
#ifdef __ANDROID__
    initialize_android_touch(set_touch_volume);
#endif
    constexpr auto touch_controls=eagler::touch::GameControls{eagler::touch::FireMode::Toggle,false};
    if(!eagler::touch::Configure(options.touch_config.c_str(),touch_controls))return 1;
#ifndef __ANDROID__
    eagler::audio::LauncherVolume::BindTouch<set_touch_volume>();
#endif
    if(!options.replay.empty())eagler::touch::SetReplayMode(true);
#endif
    if(!eagler::presentation::SelectLinkedGlesDriver()){
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot select the linked GLES driver: %s",SDL_GetError());
        return 1;
    }
#ifdef __ANDROID__
    if(!android_lifecycle.Start()){
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot watch Android lifecycle: %s",SDL_GetError());
        return 1;
    }
#endif
    sdl_music_source(options.music=="midi"?2:1);
    sdl_music_enabled(options.music!="none");
    sdl_ogg_decode_mode(options.decode_full);
    SDL_Time current_time=0;
    SDL_GetCurrentTime(&current_time);
    const auto milliseconds=options.uncapped?100000u:th08::u32(SDL_NS_TO_MS(current_time));
    auto* runtime=sdl_game_open(milliseconds);
    if(!runtime){
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot open th08 content or video: %s",SDL_GetError());
        return 1;
    }
    runtime->app.game.always_hitbox=options.always_hitbox;
    if((options.no_vsync||options.uncapped)&&!eagler::presentation::ConfigureSwapSynchronization(true)){
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot disable synchronization: %s",SDL_GetError());
        sdl_game_close();
        return 1;
    }

    int result=1;
#ifdef TH08_NATIVE_ROOM
    if(!options.replay.empty()&&!prepare_replay(*runtime)){
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot open the multiplayer replay");
        sdl_game_close();
        return 1;
    }
#endif
    if(!options.frame_times.empty()){
        const auto* renderer=glGetString(GL_RENDERER);
        const auto* version=glGetString(GL_VERSION);
        SDL_Log("th08 graphics: %s | %s",renderer?reinterpret_cast<const char*>(renderer):"unknown",
                version?reinterpret_cast<const char*>(version):"unknown");
    }
    int actual_interval=0;
    if(!options.frame_times.empty()&&SDL_GL_GetSwapInterval(&actual_interval)){
        SDL_Log("th08 swap interval: %d",actual_interval);
    }
    const auto total=sdl_prepare_total();
    th08::u32 prepared=0;
#ifdef __ANDROID__
    Uint64 next_event_pump=0;
#endif
    for(;prepared<total;++prepared){
#ifdef __ANDROID__
        if(SDL_GetTicks()>=next_event_pump){
            if(!resume_android_loading())break;
            next_event_pump=SDL_GetTicks()+16;
        }
        // Present the loading screen before decoding assets, without ticking
        // the animation or entering the game loop.
        if(!prepared&&(!sdl_prepare_loading()||!sdl_draw_loading(0)||!graphics_ok()))break;
#endif
        if(sdl_prepare_next()<0)break;
    }
#ifdef __ANDROID__
    if(stopping||!resume_android_loading()){
        result=exit_code;
    }else
#endif
    if(prepared!=total||!sdl_game_initialize()){
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot prepare th08 (%u/%u): %s",prepared,total,SDL_GetError());
    }else if(!options.replay.empty()){
        result=run_replay(*runtime);
#ifdef TH08_NATIVE_ROOM
    }else if(options.hasRoom()){
        result=run_room(*runtime,room);
        if(room.host){
            eagler::overlay::DetachRoomChat();
            room.host->Finish();
        }
#endif
    }else{
        sdl_loop_start();
        run_display_loop(launch?&*launch:nullptr);
        result=exit_code;
    }
    const auto* audio=sdl_audio_stats();
    const auto* music=sdl_music_stats();
    SDL_LogDebug(SDL_LOG_CATEGORY_AUDIO,"th08: mixed %u frames, audio error %u, BGM ready %u, BGM pending %u",
                 audio[2],audio[4],music[2],music[3]);
#ifdef __ANDROID__
    android_lifecycle.Stop();
#endif
    sdl_game_close();
    return result;
}
