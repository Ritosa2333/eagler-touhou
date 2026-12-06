#include <eagler/io/NativeRuntime.hpp>
#include <eagler/io/OutputPath.hpp>
#include "Host.hpp"
#include "../web/cpp/sdl/RuntimePaths.hpp"

#include <SDL3/SDL.h>
#define SDL_MAIN_HANDLED
#include <SDL3/SDL_main.h>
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
using namespace th17;
using Json=nlohmann::json;
eagler::io::NativeRuntime runtime;
bool quitting=false;
SDL_Scancode command=SDL_SCANCODE_UNKNOWN;
std::mutex picker_mutex;
std::string selected_room;

struct Options {
    std::string room,replay,frame_times;
    unsigned scale=1;
    bool uncapped=false;
};

bool parse(Options& options,int argc,char** argv){
    using namespace sdl;
    if(const char* base=SDL_GetBasePath())paths::assets=std::string(base)+"assets";
    if(auto* prefix=SDL_GetPrefPath("EaglerTouhou","th17-mp")){
        paths::saves=prefix;
        SDL_free(prefix);
    }
    if(const char* windows=SDL_getenv("SystemRoot"))paths::gothic=std::string(windows)+"/Fonts/msgothic.ttc";
    for(int i=1;i<argc;i++){
        const std::string_view option(argv[i]);
        if(option=="--uncapped"){options.uncapped=true;continue;}
        if(++i==argc)return false;
        const std::string_view value(argv[i]);
        if(option=="--data-dir")paths::assets=value;
        else if(option=="--save-dir")paths::saves=value;
        else if(option=="--font")paths::gothic=value;
        else if(option=="--font-map")paths::mapping=value;
        else if(option=="--unifont")paths::unifont=value;
        else if(option=="--room")options.room=value;
        else if(option=="--replay")options.replay=value;
        else if(option=="--frame-times")options.frame_times=value;
        else if(option=="--render-scale"&&(value=="1"||value=="2"))options.scale=unsigned(value[0]-'0');
        else return false;
    }
    if(eagler::io::OutputAliasesInput(std::filesystem::u8path(options.frame_times),
                                    {std::filesystem::u8path(options.replay), std::filesystem::u8path(options.room)})){
        std::fputs("Frame-time output refers to an input file\n",stderr);
        return false;
    }
    if(paths::mapping.empty())paths::mapping=paths::asset("fonts/cp932.bin");
    if(paths::unifont.empty())paths::unifont=paths::asset("unifont.otf");
    return !paths::assets.empty()&&!paths::saves.empty()&&(!options.uncapped||!options.replay.empty());
}

std::vector<unsigned char> read_file(const std::string& path,std::size_t limit){
    std::unique_ptr<SDL_IOStream,decltype(&SDL_CloseIO)> file(SDL_IOFromFile(path.c_str(),"rb"),SDL_CloseIO);
    if(!file)return {};
    const auto size=SDL_GetIOSize(file.get());
    if(size<=0||static_cast<std::uint64_t>(size)>limit)return {};
    std::vector<unsigned char> bytes(static_cast<std::size_t>(size));
    if(SDL_ReadIO(file.get(),bytes.data(),bytes.size())!=bytes.size())return {};
    return bytes;
}

bool enter(const std::string& path,const std::string& replay){
    try{
        if(path.empty()){
            if(replay.empty())return false;
            const auto archive=read_file(replay,16*1024*1024);
            if(archive.empty())return false;
            return desktop::open_replay(archive.data(),archive.size(),runtime.build.data());
        }
        const auto bytes=read_file(path,65536);
        const auto config=Json::parse(bytes,nullptr,false);
        if(!config.is_object())return false;
        const auto& setup=config.at("setup");
        std::array<unsigned,20> words{};
        if(!setup.is_array()||(setup.size()!=19&&setup.size()!=20))return false;
        for(std::size_t i=0;i<setup.size();++i){
            if(!setup[i].is_number_unsigned()||setup[i].get<std::uint64_t>()>UINT32_MAX)return false;
            words[i]=setup[i].get<unsigned>();
        }
        for(std::size_t i=0;i<runtime.build.size();++i){
            if(words[14+i]!=runtime.build[i]){
                std::fputs("th17 room requires the prepared Runtime build\n",stderr);
                return false;
            }
        }
        if(!replay.empty()){
            const auto archive=read_file(replay,16*1024*1024);
            if(archive.empty())return false;
            return desktop::open_replay(archive.data(),archive.size(),runtime.build.data());
        }
        const auto relay=config.at("relay").get<std::string>();
        const auto viewer=config.value("spectator",std::string{});
        return desktop::open_room(words.data(),unsigned(setup.size()),relay.c_str(),viewer.c_str());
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
    const auto* raw=th17_mp_spectator_state();
    if(!raw)return;
    const auto view=Json::parse(raw,nullptr,false);
    if(!view.is_object())return;
    const auto run=view.value("run",std::string{});
    if(key==SDL_SCANCODE_F10)th17_mp_spectator_control(run.c_str(),view.value("paused",false)?"play":"pause",0);
    if(key==SDL_SCANCODE_F11){
        const auto pos=view.value("position",0u),first=view.value("min",0u);
        th17_mp_spectator_control(run.c_str(),"seek",pos>=first+300?pos-300:first);
    }
    if(key==SDL_SCANCODE_F12)th17_mp_spectator_control(run.c_str(),"live",0);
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
    if(eagler::io::OutputAliasesInput(std::filesystem::u8path(path),
                                    {std::filesystem::u8path(options.replay),std::filesystem::u8path(options.room)}))return false;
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
    th17_render_scale(options.scale);
    if(!th17_initialize()){
        std::fprintf(stderr,"%s\n",th17_error());
        return 1;
    }
    th17_loop_start();
    if(auto* window=SDL_GL_GetCurrentWindow())SDL_SetWindowTitle(window,"th17 Multiplayer | F8 Room | F9 Leave");
    constexpr std::uint64_t interval=1000000000/60;
    const auto start=SDL_GetTicksNS();
    auto next=start,next_service=start;
    std::uint64_t next_view=0;
    unsigned traced_frame=0;
    const bool trace=SDL_getenv("TH17_TEST_ROOM_TRACE")!=nullptr;
    const bool state_trace=SDL_getenv("TH17_TEST_ROOM_STATE")!=nullptr;
    unsigned traced_state=0;
    bool ready_reported=false,ok=true,replay_started=false,replay_completed=false;
    std::string pending=options.room;
    bool pending_replay=options.room.empty()&&!options.replay.empty();
    std::vector<Sample> samples;
    if(!options.frame_times.empty())samples.reserve(150000);
    Sample current;
    for(;;){
        auto state=room_frame();
        if(quitting){
            if(state.open&&!state.spectator&&options.replay.empty())save_replay();
            break;
        }
        if(state.ready&&!ready_reported){
            ready_reported=true;
            if(trace)std::puts("TH17_TITLE_READY");
        }
        if(!state.open){
            if(state.exiting)break;
            if(command==SDL_SCANCODE_F8){
                static constexpr SDL_DialogFileFilter filter{"Room setup","json"};
                SDL_ShowOpenFileDialog(room_selected,nullptr,SDL_GL_GetCurrentWindow(),&filter,1,nullptr,false);
            }
            {
                const std::lock_guard lock(picker_mutex);
                if(!selected_room.empty())pending.swap(selected_room);
                selected_room.clear();
            }
            if(state.ready&&(!pending.empty()||pending_replay)){
                if(!enter(pending,options.replay)){
                    std::fprintf(stderr,"Room or replay rejected. %s\n",th17_error());
                    if(!options.replay.empty()||(!options.room.empty()&&pending==options.room)){ok=false;break;}
                }else{
                    traced_frame=0;
                    traced_state=0;
                    if(state_trace)th17_room_trace(1);
                    next_view=0;
                    replay_started=!options.replay.empty();
                }
                pending.clear();
                pending_replay=false;
                state=room_frame();
            }
        }else if(command==SDL_SCANCODE_F9||(state.exiting&&!state.uploading)){
            if(!state.spectator&&options.replay.empty())save_replay();
            if(trace)std::puts("TH17_ROOM_RETURN");
            if(replay_started){
                replay_completed=state.exiting&&state.replay_complete;
                if(replay_completed)std::printf("TH17_REPLAY_FINISHED %u score=%u recorded_score=%u\n",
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
        if(!service){
            next=(uncapped||now>next+interval?now:next)+interval;
            if(current.calls)samples.push_back(current);
            current={state,{},now-start,0,0,state.active};
        }
        const auto began=SDL_GetTicksNS();
        FrameTiming timing;
        const bool frame_ok=frame(service,options.frame_times.empty()?nullptr:&timing,uncapped);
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
            std::fprintf(stderr,"%s\n",th17_error());
            if(!state.open||replay_started){ok=false;break;}
            if(!state.spectator)save_replay();
            if(!(ok=leave_room()))break;
            if(trace)std::puts("TH17_ROOM_RETURN");
            continue;
        }
        if(state_trace&&after.open){
            const auto emit=[](const RoomState& values){
                std::printf("TH17_ROOM_STATE %s\n",Json(values).dump().c_str());
            };
            if(after.spectator||replay_started){
                const auto values=room_state();
                if(values[0]>traced_state){emit(values);traced_state=values[0];}
            }else while(traced_state<after.confirmed){
                const auto values=room_state(++traced_state);
                if(values[0]==traced_state)emit(values);
            }
        }
        if(trace&&after.open){
            if(after.frame>=traced_frame+120){
                traced_frame=after.frame;
                std::printf("TH17_ROOM_FRAME %u %u %u %u %u\n",after.frame,after.confirmed,
                    after.corrections,after.resimulated,after.delay);
            }
            if(after.spectator&&now>=next_view){
                if(const auto* view=th17_mp_spectator_state())std::printf("TH17_VIEW %s\n",view);
                next_view=now+250000000;
            }
        }
    }
    if(current.calls)samples.push_back(current);
    const bool saved=th17_save_scores();
    shutdown();
    SDL_Quit();
    if(!write_frames(options,samples)){
        std::fputs("Cannot write frame timings\n",stderr);
        return 1;
    }
    return ok&&saved&&(options.replay.empty()||replay_completed)?0:1;
}
}

namespace th17::desktop {
bool event(const SDL_Event& event){
    if(event.type==SDL_EVENT_QUIT||event.type==SDL_EVENT_WINDOW_CLOSE_REQUESTED){
        quitting=true;
        return true;
    }
    if(event.type==SDL_EVENT_DROP_FILE&&event.drop.data){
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

static int app_main(int argc,char** argv){
    std::setvbuf(stdout,nullptr,_IONBF,0);
    Options options;
    if(!parse(options,argc,argv)){
        std::fputs("th17-mp [--data-dir DIR] [--save-dir DIR] [--font TTC] [--font-map FILE] [--unifont FILE] "
            "[--render-scale 1|2] [--room JSON [--replay FILE [--uncapped]]] [--frame-times CSV]\n",stderr);
        return 2;
    }
    try{
        runtime=eagler::io::ReadDesktopNativeRuntime("th17mp",EAGLER_NATIVE_TARGET);
        if(runtime.OutputAliases(std::filesystem::u8path(options.frame_times)))
            throw std::runtime_error("Frame-time output refers to a Runtime input");
        return run(options);
    }catch(const std::exception& error){
        std::fprintf(stderr,"%s\n",error.what());
        return 1;
    }
}

int main(int argc,char** argv){
    return SDL_RunApp(argc,argv,app_main,nullptr);
}
