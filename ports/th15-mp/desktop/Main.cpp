#include <eagler/io/OutputPath.hpp>
#include <eagler/io/NativeRuntime.hpp>
#include <eagler/io/SdlReadFile.hpp>
#include "Host.hpp"
#include "../web/cpp/multiplayer/SessionSetup.hpp"
#include "../web/cpp/game/MultiplayerChapterReward.hpp"
#include "../web/cpp/sdl/RuntimePaths.hpp"

#include <SDL3/SDL.h>
#include <SDL3/SDL_main.h>
#include <eagler/input/LauncherTouch.hpp>
#include <eagler/presentation/SdlSwapInterval.hpp>
#ifdef __ANDROID__
#include <eagler/presentation/SdlAndroidLifecycle.hpp>
#include "../portable/sdl/Renderer.hpp"
#else
#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/presentation/SdlFullscreen.hpp>
#endif
#include <eagler/netplay/CooperativeRoomLaunch.hpp>
#include <eagler/netplay/RoomHost.hpp>
#include <eagler/overlay/RoomChat.hpp>
#include <nlohmann/json.hpp>
#include <algorithm>
#include <array>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <string_view>
#include <vector>

namespace {
using namespace th15;
using Json=nlohmann::json;
bool quitting=false,managed=false;
#ifndef __ANDROID__
eagler::presentation::SdlFullscreen fullscreen;
#endif
SDL_Scancode command=SDL_SCANCODE_UNKNOWN;
std::mutex picker_mutex;
std::string selected_room;
eagler::io::NativeRuntime runtime;

struct Options {
    std::string room,replay,frame_times,touch_config,room_json;
    unsigned scale=2;
    bool uncapped=false,music=true,no_vsync=false;

    bool valid_output() const {
        using std::filesystem::u8path;
        return !eagler::io::OutputAliasesInput(u8path(frame_times), {
            u8path(room), u8path(replay), u8path(touch_config), u8path(sdl::paths::archive()),
            u8path(sdl::paths::mapping), u8path(sdl::paths::gothic), u8path(sdl::paths::unifont),
            u8path(sdl::paths::asset("fonts/msgothic.ttc")),
            u8path(sdl::paths::asset("fonts/codepages.bin")), u8path(sdl::paths::asset("fonts/cp932.bin"))});
    }
};

bool parse(Options& options,int argc,char** argv){
    using namespace sdl;
    if(const char* base=SDL_GetBasePath())paths::assets=std::string(base)+"assets";
    if(auto* prefix=SDL_GetPrefPath("EaglerTouhou","th15-mp")){
        paths::saves=prefix;
        SDL_free(prefix);
    }
    if(const char* windows=SDL_getenv("WINDIR"))paths::gothic=std::string(windows)+"/Fonts/msgothic.ttc";
    for(int i=1;i<argc;i++){
        const std::string_view option(argv[i]);
        if(option=="--uncapped"){options.uncapped=true;continue;}
        if(option=="--no-music"){options.music=false;continue;}
        if(option=="--no-vsync"){options.no_vsync=true;continue;}
        if(option=="--always-hitbox"){th15_always_hitbox(1);continue;}
        // The multiplayer host already limits gameplay presentations to 60 Hz.
        if(option=="--limit-presentation-to-60")continue;
#ifndef __ANDROID__
        if(option=="--launcher-room"&&options.room_json.empty()){
            options.room_json=eagler::netplay::RoomHost::ReadLaunch();
            continue;
        }
#endif
        if(++i==argc)return false;
        const std::string_view value(argv[i]);
        if (option == "--data-dir" || option == "--content") paths::assets = value;
        else if (option == "--save-dir" || option == "--save") paths::saves = value;
        else if (option == "--archive") paths::supplied_archive = value;
        else if (option == "--music-dir") paths::music = value;
        else if (option == "--language-pack") paths::language = value;
        else if (option == "--touch-config") options.touch_config = value;
#ifdef __ANDROID__
        else if(option=="--room-json"&&options.room_json.empty())options.room_json=value;
#endif
        else if(option=="--font")paths::gothic=value;
        else if(option=="--font-map")paths::mapping=value;
        else if(option=="--unifont")paths::unifont=value;
        else if(option=="--room")options.room=value;
        else if(option=="--replay")options.replay=value;
        else if(option=="--frame-times")options.frame_times=value;
        else if(option=="--render-scale"&&(value=="1"||value=="2"))options.scale=unsigned(value[0]-'0');
        else return false;
    }
    if(!options.room_json.empty()&&(!options.room.empty()||!options.replay.empty()))return false;
#ifdef __ANDROID__
    if(options.room_json.empty())return false;
#endif
    if (paths::gothic.empty()) paths::gothic = paths::asset("fonts/msgothic.ttc");
    if (paths::unifont.empty()) paths::unifont = paths::asset("unifont.otf");
    if (!options.valid_output()) {
        std::fputs("Frame-time output refers to an input file\n",stderr);
        return false;
    }
    return !paths::assets.empty()&&!paths::saves.empty()&&
        (options.room.empty()||options.replay.empty())&&(!options.uncapped||!options.replay.empty());
}

std::vector<unsigned char> read_file(const std::string& path,std::size_t limit){
    std::vector<unsigned char> bytes;
    if(!eagler::io::ReadSdlFile(path.c_str(),bytes,limit))return {};
    return bytes;
}

bool enter(const std::string& path,const std::string& replay){
    try{
        if(!replay.empty()){
            const auto archive=read_file(replay,16*1024*1024);
            return !archive.empty()&&desktop::open_replay(archive.data(),archive.size(),runtime.build.data());
        }
        const auto bytes=read_file(path,65536);
        const auto config=Json::parse(bytes,nullptr,false);
        if(!config.is_object())return false;
        if(config.contains("runtimeGeneration")&&config.at("runtimeGeneration")!=runtime.runtimeGeneration)return false;
        const auto& setup=config.at("setup");
        std::array<unsigned,multiplayer::SessionSetup::Words> words{};
        if(!setup.is_array()||setup.size()!=words.size())return false;
        for(std::size_t i=0;i<words.size();++i){
            if(!setup[i].is_number_unsigned()||setup[i].get<std::uint64_t>()>UINT32_MAX)return false;
            words[i]=setup[i].get<unsigned>();
        }
        multiplayer::SessionSetup checked;
        if(!multiplayer::DecodeSessionSetup(checked,words.data(),words.size())||checked.build!=runtime.build){
            std::fputs("th15 room requires the prepared Runtime build\n",stderr);
            return false;
        }
        const auto relay=config.at("relay").get<std::string>();
        const auto viewer=config.value("spectator",std::string{});
        return desktop::open_room(words.data(),words.size(),relay.c_str(),viewer.c_str(),config.value("spectatorCount",0u));
    }catch(const Json::exception&){
        return false;
    }
}

void SDLCALL room_selected(void*,const char* const* files,int){
    if(!files||!files[0])return;
    const std::lock_guard lock(picker_mutex);
    selected_room=files[0];
}

void spectator_action(SDL_Scancode key){
    const auto* raw=th15_mp_spectator_state();
    if(!raw)return;
    const auto view=Json::parse(raw,nullptr,false);
    if(!view.is_object())return;
    const auto run=view.value("run",std::string{});
    if(key==SDL_SCANCODE_F10)th15_mp_spectator_control(run.c_str(),view.value("paused",false)?"play":"pause",0);
    if(key==SDL_SCANCODE_F11){
        const auto pos=view.value("position",0u),first=view.value("min",0u);
        th15_mp_spectator_control(run.c_str(),"seek",pos>=first+300?pos-300:first);
    }
    if(key==SDL_SCANCODE_F12)th15_mp_spectator_control(run.c_str(),"live",0);
}

struct Sample{
    desktop::RoomFrame room;
    desktop::FrameTiming timing;
    std::uint64_t elapsed=0,work=0;
    unsigned calls=0;
    bool active=false;
};

bool write_frames(const Options& options,const std::vector<Sample>& samples){
    const auto& path=options.frame_times;
    if(!options.valid_output()||runtime.OutputAliases(std::filesystem::u8path(path)))return false;
    if(path.empty())return true;
    std::ofstream file(std::filesystem::u8path(path));
    file<<"stage,frame,confirmed,elapsed_ns,work_ns,active_gameplay,update_draw_ns,present_ns,audio_ns,corrections,resimulated,calls,score\n";
    for(const auto& s:samples)
        file<<s.room.stage<<','<<s.room.frame<<','<<s.room.confirmed<<','<<s.elapsed<<','<<s.work<<','<<s.active<<','
            <<s.timing.update_draw<<','<<s.timing.present<<','<<s.timing.audio<<','<<s.room.corrections<<','
            <<s.room.resimulated<<','<<s.calls<<','<<s.room.score<<'\n';
    file.close();
    return bool(file);
}

int run(const Options& options){
    using namespace desktop;
    std::unique_ptr<eagler::netplay::RoomHost> host;
    std::array<unsigned,multiplayer::SessionSetup::Words> launch{};
    std::string relay,viewer;
    unsigned spectators=0;
    if(!options.room_json.empty()){
        if(options.room_json.size()>32768)throw std::runtime_error("Room setup is too large");
        const auto data=Json::parse(options.room_json);
        const eagler::netplay::CooperativeRoomLaunch room(data,"th15mp");
        if(room.generation!=runtime.runtimeGeneration)
            throw std::runtime_error("th15 room requires the prepared Runtime generation");
        const auto& settings=data.at("room");
        multiplayer::SessionSetup setup;
        setup.session_id=room.session[0]|(std::uint64_t(room.session[1])<<32);
        setup.player_count=room.count;
        setup.local_player=room.seat;
        setup.difficulty=room.difficulty;
        setup.seed=room.seed;
        setup.selections=room.loadouts;
        setup.mode=room.mode;
        // TH15 also calibrates a delay for its prediction + delay mode.
        setup.requested_delay=setup.input_delay=room.mode==2&&settings.contains("inputDelay")?
            room.Number(settings.at("inputDelay"),9):room.delay;
        setup.automatic=room.mode==2?settings.value("inputDelayAuto",false):room.automatic;
        setup.prediction_reserve=room.reserve;
        setup.challenge=room.challenge;
        setup.keep_bullets_on_miss=room.keepBullets;
        setup.build=runtime.build;
        if(settings.contains("chapterThreshold")){
            setup.chapter_threshold=room.Number(settings.at("chapterThreshold"));
            if(!valid_multiplayer_chapter_threshold(setup.chapter_threshold))
                throw std::runtime_error("Invalid th15 room chapter threshold");
        }
        if(!setup.valid())throw std::runtime_error("Invalid th15 room gameplay settings");
        launch=multiplayer::EncodeSessionSetup(setup);
        relay=room.relay;
        if(room.spectator)viewer=room.client;
        if(settings.contains("spectatorCount"))spectators=room.Number(settings.at("spectatorCount"));
        host=std::make_unique<eagler::netplay::RoomHost>("th15mp",room.relay,room.client,room.run);
        managed=true;
    }
    const bool benchmark = !options.replay.empty();
#ifdef __ANDROID__
    eagler::presentation::SdlAndroidLifecycle lifecycle;
#endif
    if (!eagler::touch::Initialize<th15_set_native_volume>(options.touch_config.c_str())) return 1;
    eagler::touch::SetReplayMode(benchmark);
    th15_render_scale(options.scale);
    th15_music_enabled(options.music);
    if (!th15_initialize()) {
        std::fprintf(stderr,"%s\n",th15_error());
        eagler::touch::Shutdown();
        return 1;
    }
    auto* window = SDL_GL_GetCurrentWindow();
    if ((options.no_vsync || options.uncapped) && eagler::presentation::SwapPacesFrames(window) &&
        !eagler::presentation::ConfigureSwapSynchronization(true)) {
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "Cannot turn off VSync: %s", SDL_GetError());
        shutdown();
        return 1;
    }
#ifdef __ANDROID__
    if (!lifecycle.Start()) {
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "Cannot watch Android lifecycle: %s", SDL_GetError());
        shutdown();
        return 1;
    }
    touhou::sdl::current()->display_timing.SetEnabled(!options.uncapped, true);
#else
    fullscreen.Remember(window);
    if (window) SDL_SetWindowTitle(window, managed?"th15 Multiplayer | F9 Leave":"th15 Multiplayer | F8 Room | F9 Leave");
#endif
    th15_loop_start();
    if(*th15_error()){
        std::fprintf(stderr,"%s\n",th15_error());
        shutdown();
        return 1;
    }
    constexpr std::uint64_t interval=1000000000/60;
    const auto start=SDL_GetTicksNS();
    auto next=start,previous=start,next_service=start;
    std::uint64_t next_view=0;
    unsigned traced_frame=0;
    const bool trace=SDL_getenv("TH15_TEST_ROOM_TRACE")!=nullptr;
    bool result_reported=false;
    bool ready_reported=false,ok=true,replay_started=false,replay_completed=false;
    std::string pending=options.replay.empty()?options.room:options.replay;
    std::vector<Sample> samples;
    if(!options.frame_times.empty())samples.reserve(150000);
    Sample current;
    for(;;){
#ifdef __ANDROID__
        if(!lifecycle.Pump([&](bool paused){
            previous=next=next_service=SDL_GetTicksNS();
            th15_loop_pause(paused);
            if(paused&&!th15_save_scores())ok=false;
        })||!ok){ok=false;break;}
        if(lifecycle.IsPaused()){SDL_Delay(10);continue;}
#endif
        auto state=room_frame();
        if(host){
            host->Pump(state.connected);
            if(eagler::overlay::TakeRoomReturnRequest()||state.peer_left)quitting=true;
        }
        if(quitting){
            if(state.open&&!state.spectator&&options.replay.empty())save_replay();
            break;
        }
        if(state.ready&&!ready_reported){
            ready_reported=true;
            if(trace)std::puts("TH15_TITLE_READY");
        }
        if(!state.open){
            if(state.exiting)break;
            if(!host&&command==SDL_SCANCODE_F8){
                static constexpr SDL_DialogFileFilter filter{"Room setup","json"};
                SDL_ShowOpenFileDialog(room_selected,nullptr,SDL_GL_GetCurrentWindow(),&filter,1,nullptr,false);
            }
            {
                const std::lock_guard lock(picker_mutex);
                if(!selected_room.empty())pending.swap(selected_room);
                selected_room.clear();
            }
            if(state.ready&&(!pending.empty()||host)){
                const bool opened=host?open_room(launch.data(),unsigned(launch.size()),relay.c_str(),viewer.c_str(),spectators):
                    enter(pending,options.replay);
                if(!opened){
                    std::fprintf(stderr,"Room or replay rejected. %s\n",th15_mp_error());
                    if(host||!options.replay.empty()||(!options.room.empty()&&pending==options.room)){ok=false;break;}
                }else{
                    if(host)attach_room_chat(*host);
                    traced_frame=0;
                    result_reported=false;
                    next_view=0;
                    replay_started=!options.replay.empty();
                }
                pending.clear();
                state=room_frame();
            }
        }else if(state.startup_failed||command==SDL_SCANCODE_F9||(state.exiting&&!state.uploading)){
            if(state.startup_failed)std::fputs("Network timing measurement could not complete. Return to the lobby and retry.\n",stderr);
            if(!state.spectator&&options.replay.empty())save_replay();
            if(trace)std::puts("TH15_ROOM_RETURN");
            if(host){ok=!state.startup_failed;break;}
            if(replay_started){
                replay_completed=state.exiting&&state.replay_complete;
                if(replay_completed)std::printf("TH15_REPLAY_FINISHED %u score=%u recorded_score=%u\n",
                    state.frame,state.score,state.recorded_score);
                break;
            }
            if(!(ok=leave_room()))break;
            state=room_frame();
        }else if(command==SDL_SCANCODE_F7){
            if(!save_replay())std::fputs("No room replay available\n",stderr);
        }else if(state.spectator&&command!=SDL_SCANCODE_UNKNOWN){
            spectator_action(command);
            next_view=0;
        }
        command=SDL_SCANCODE_UNKNOWN;

        const auto now=SDL_GetTicksNS();
        const bool uncapped=options.uncapped&&replay_started&&state.active;
        const bool service=!uncapped&&now<next;
        if(service){
            const bool pending_work=needs_service();
            if(!pending_work||now<next_service){
                SDL_DelayPrecise(pending_work?std::min(next-now,next_service-now):next-now);
                continue;
            }
        }
        double seconds=0;
        if(!service){
            seconds=double(now-previous)/1e9;
            previous=now;
            next=(uncapped||now>next+interval?now:next)+interval;
            if(current.calls)samples.push_back(current);
            current={state,{},now-start,0,0,state.active};
        }
        const auto began=SDL_GetTicksNS();
        FrameTiming timing;
        const bool frame_ok=frame(seconds,service,options.frame_times.empty()?nullptr:&timing);
        next_service=SDL_GetTicksNS()+1000000;
        const auto after=room_frame();
        if(!options.frame_times.empty()&&after.open){
            ++current.calls;
            current.work+=SDL_GetTicksNS()-began;
            current.timing.update_draw+=timing.update_draw;
            current.timing.present+=timing.present;
            current.timing.audio+=timing.audio;
            current.active=current.active&&after.active&&current.room.stage==after.stage;
            current.room=after;
        }
        if(!frame_ok){
            std::fprintf(stderr,"%s\n",state.open?th15_mp_error():th15_error());
            if(host&&after.peer_left){
                if(!state.spectator)save_replay();
                break;
            }
            if(host||!state.open||replay_started){ok=false;break;}
            if(!state.spectator)save_replay();
            if(!(ok=leave_room()))break;
            if(trace)std::puts("TH15_ROOM_RETURN");
            continue;
        }
        if(trace&&after.open){
            if(after.results&&!result_reported){
                std::printf("TH15_ROOM_RESULTS %u score=%u\n",after.frame,after.score);
                result_reported=true;
            }
            if(after.frame>=traced_frame+120){
                traced_frame=after.frame;
                std::printf("TH15_ROOM_FRAME %u %u %u %u %u\n",after.frame,after.confirmed,
                    after.corrections,after.resimulated,after.delay);
            }
            if(after.spectator&&now>=next_view){
                if(const auto* view=th15_mp_spectator_state())std::printf("TH15_VIEW %s\n",view);
                next_view=now+250000000;
            }
        }
    }
    if(current.calls)samples.push_back(current);
#ifdef __ANDROID__
    lifecycle.Stop();
    touhou::sdl::current()->display_timing.SetEnabled(false);
#endif
    if(host){
        host->Finish();
        eagler::overlay::DetachRoomChat();
        host.reset();
    }
    const bool saved=th15_save_scores();
    shutdown();
    SDL_Quit();
    if(!write_frames(options,samples)){
        std::fputs("Cannot write frame timings\n",stderr);
        return 1;
    }
    return ok&&saved&&(options.replay.empty()||replay_completed)?0:1;
}
}

namespace th15::desktop {
bool event(const SDL_Event& event){
#ifndef __ANDROID__
    if (event.type == SDL_EVENT_WINDOW_MOVED || event.type == SDL_EVENT_WINDOW_RESIZED)
        fullscreen.Remember(SDL_GL_GetCurrentWindow());
    if (eagler::input::Keyboard().FullscreenShortcut(event)) {
        if (event.type == SDL_EVENT_KEY_DOWN && !event.key.repeat &&
            fullscreen.Toggle(SDL_GL_GetCurrentWindow()) == eagler::presentation::SdlFullscreen::Change::Failed)
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "Cannot toggle fullscreen: %s", SDL_GetError());
        return true;
    }
#endif
    if(event.type==SDL_EVENT_QUIT||event.type==SDL_EVENT_WINDOW_CLOSE_REQUESTED){
        quitting=true;
        return true;
    }
    if(!managed&&event.type==SDL_EVENT_DROP_FILE&&event.drop.data){
        const std::lock_guard lock(picker_mutex);
        selected_room=event.drop.data;
        return true;
    }
    if(event.type!=SDL_EVENT_KEY_DOWN||event.key.repeat)return false;
    const auto key=event.key.scancode;
    if(key!=SDL_SCANCODE_F7&&(key<SDL_SCANCODE_F8||key>SDL_SCANCODE_F12))return false;
    command=key;
    return true;
}
}

int main(int argc,char** argv){
    std::setvbuf(stdout,nullptr,_IONBF,0);
    try{
#ifndef __ANDROID__
        if(argc==2&&std::string_view(argv[1])=="--room-generation"){
            const auto identity=eagler::io::ReadDesktopNativeRuntime("th15mp",EAGLER_NATIVE_TARGET);
            return std::puts(identity.runtimeGeneration.c_str())<0?1:0;
        }
#endif
        Options options;
        if(!parse(options,argc,argv)){
            std::fputs("th15-mp [--content DIR] [--archive FILE] [--save DIR] [--music-dir DIR] [--language-pack DIR] "
                "[--touch-config FILE] [--no-music] [--no-vsync] [--always-hitbox] [--font TTC] [--font-map FILE] "
                "[--unifont FILE] [--render-scale 1|2] [--launcher-room | --room JSON | --replay FILE [--uncapped]] "
                "[--frame-times CSV]\n",stderr);
            return 2;
        }
#ifdef __ANDROID__
        runtime=eagler::io::ReadAndroidRoomRuntime("th15mp-room-runtime.json");
#else
        runtime=eagler::io::ReadDesktopNativeRuntime("th15mp",EAGLER_NATIVE_TARGET);
#endif
        if(runtime.OutputAliases(std::filesystem::u8path(options.frame_times)))
            throw std::runtime_error("Frame-time output refers to a Runtime input");
        return run(options);
    }catch(const std::exception& error){
        std::fprintf(stderr,"%s\n",error.what());
        return 1;
    }
}
