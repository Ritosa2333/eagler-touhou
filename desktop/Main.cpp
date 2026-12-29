#include <eagler/io/OutputPath.hpp>
#include <eagler/io/NativeRuntime.hpp>
#include <eagler/netplay/CooperativeRoomLaunch.hpp>
#include <eagler/netplay/RoomHost.hpp>
#include "Host.hpp"
#include "../web/cpp/sdl/HostPaths.hpp"
#include "../web/cpp/multiplayer/SessionSetup.hpp"

#include <SDL3/SDL.h>
#include <SDL3/SDL_main.h>
#include <nlohmann/json.hpp>
#include <cstdio>
#include <fstream>
#include <stdexcept>
#include <string_view>

namespace th11::desktop {
namespace {
namespace fs=std::filesystem;
Options config;
std::string room_json;

void usage(){
    std::puts("th11-mp --content DIRECTORY [--save DIRECTORY] [--touch-config FILE] [--launcher-room | --room FILE | --replay FILE [--uncapped] [--logic-only]]\n"
              "        [--no-music] [--no-vsync] [--always-hitbox] [--limit-presentation-to-60] [--frame-times FILE] [--archive FILE] [--language-pack DIRECTORY] [--music-dir DIRECTORY]");
}

bool parse(int argc,char** argv){
    for(int i=1;i<argc;++i){
        const std::string_view name=argv[i];
        if(name=="--no-vsync"){config.no_vsync=true;continue;}
        if(name=="--logic-only"){config.logic_only=true;continue;}
        if(name=="--always-hitbox"){config.always_hitbox=true;continue;}
        if(name=="--no-music"){config.music=false;continue;}
        if(name=="--uncapped"){config.uncapped=true;continue;}
        if(name=="--limit-presentation-to-60"){config.limit=true;continue;}
#ifndef __ANDROID__
        if(name=="--launcher-room"&&room_json.empty()){
            room_json=eagler::netplay::RoomHost::ReadLaunch();
            continue;
        }
#endif
        if(i+1>=argc)return false;
#ifdef __ANDROID__
        if(name=="--room-json"&&room_json.empty()){
            room_json=argv[++i];
            continue;
        }
#endif
        const auto path=fs::u8path(argv[++i]);
        if(name=="--content")config.content=path;
        else if(name=="--save")config.save=path;
        else if(name=="--room")config.room=path;
        else if(name=="--archive")config.archive=path;
        else if(name=="--touch-config")config.touch_config=path;
        else if(name=="--music-dir")config.music_dir=path;
        else if(name=="--language-pack")config.language=path;
        else if(name=="--replay")config.replay=path;
        else if(name=="--frame-times")config.frame_times=path;
        else return false;
    }
    if(!config.valid_output()){
        std::fputs("Frame-time output refers to an input file\n",stderr);
        return false;
    }
#ifdef __ANDROID__
    if(room_json.empty())return false;
#endif
    if(!room_json.empty()&&(!config.room.empty()||!config.replay.empty()))return false;
    return !config.content.empty()&&(config.room.empty()||config.replay.empty())&&
        (!(config.uncapped||config.logic_only)||!config.replay.empty());
}

}

bool Options::valid_output() const {
    if(frame_times.empty())return true;
    return !eagler::io::OutputAliasesInput(frame_times,{
        replay, room, touch_config, archive.empty()?content/"th11.dat":archive,
        content/"msgothic.ttc", content/"fonts/msgothic.ttc", content/"unifont.otf",
        content/"fonts/codepages.bin", content/"fonts/cp932.bin"});
}

const Options& options(){return config;}

Room load_room(){
    std::ifstream file(config.room,std::ios::binary|std::ios::ate);
    const auto size=file.tellg();
    if(size<=0||size>32*1024)throw std::runtime_error("Cannot read the th11 room file");
    file.seekg(0);
    const auto data=nlohmann::json::parse(file);
    Room room;
    const auto& setup=data.at("setup");
    if(!setup.is_array()||setup.size()!=multiplayer::SessionSetup::Words)
        throw std::runtime_error("Invalid th11 room setup");
    for(const auto& word:setup){
        if(!word.is_number_unsigned()||word.get<std::uint64_t>()>UINT32_MAX)
            throw std::runtime_error("Invalid th11 room setup word");
        room.setup.push_back(word.get<std::uint32_t>());
    }
    multiplayer::SessionSetup session;
    if(!multiplayer::DecodeSessionSetup(session,room.setup.data(),room.setup.size())||session.build!=config.build)
        throw std::runtime_error("th11 room requires the same Runtime build");
    room.relay=data.at("relay").get<std::string>();
    room.spectator=data.value("spectator",std::string{});
    if((room.relay.rfind("ws://",0)!=0&&room.relay.rfind("wss://",0)!=0)||
       room.relay.find_first_of("#\r\n")!=std::string::npos||room.relay.find('\0')!=std::string::npos||
       room.spectator.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_")!=std::string::npos)
        throw std::runtime_error("Invalid th11 room relay or spectator identity");
    return room;
}

Room launcher_room(const eagler::io::NativeRuntime& runtime){
    if(room_json.size()>32768)throw std::runtime_error("Room setup is too large");
    const auto data=nlohmann::json::parse(room_json);
    const eagler::netplay::CooperativeRoomLaunch room(data,"th11mp");
    if(room.generation!=runtime.runtimeGeneration)
        throw std::runtime_error("th11 room requires the prepared Runtime generation");
    const auto& settings=data.at("room");
    multiplayer::SessionSetup setup;
    setup.version=multiplayer::SessionSetup::Version;
    setup.session_id=room.session[0]|(std::uint64_t(room.session[1])<<32);
    setup.player_count=room.count;
    setup.local_player=room.seat;
    setup.difficulty=room.difficulty;
    setup.seed=room.seed;
    setup.selections=room.loadouts;
    setup.mode=room.mode;
    setup.requested_delay=setup.input_delay=room.mode==2&&settings.contains("inputDelay")?
        room.Number(settings.at("inputDelay"),9):room.delay;
    setup.automatic=room.mode==2?settings.value("inputDelayAuto",false):room.automatic;
    setup.prediction_reserve=room.reserve;
    setup.challenge=room.challenge;
    setup.keep_bullets_on_miss=room.keepBullets;
    setup.build=runtime.build;
    if(!setup.valid())throw std::runtime_error("Invalid th11 room gameplay settings");
    const auto words=multiplayer::EncodeSessionSetup(setup);
    return {{words.begin(),words.end()},room.relay,room.spectator?room.client:std::string{},room.client,room.run};
}

int startup(int argc,char** argv){
    std::setvbuf(stdout,nullptr,_IONBF,0);
    if(argc==2&&std::string_view(argv[1])=="--help"){usage();return 0;}
    try{
#ifndef __ANDROID__
        if(argc==2&&std::string_view(argv[1])=="--room-generation"){
            const auto runtime=eagler::io::ReadDesktopNativeRuntime("th11mp",EAGLER_NATIVE_TARGET);
            return std::puts(runtime.runtimeGeneration.c_str())<0?1:0;
        }
#endif
        if(!parse(argc,argv)){usage();return 2;}
#ifdef __ANDROID__
        const auto runtime=eagler::io::ReadAndroidRoomRuntime("th11mp-room-runtime.json");
#else
        const auto runtime=eagler::io::ReadDesktopNativeRuntime("th11mp",EAGLER_NATIVE_TARGET);
#endif
        if(runtime.OutputAliases(config.frame_times))throw std::runtime_error("Frame-time output refers to a Runtime input");
        config.build=runtime.build;
        if(config.save.empty()){
            char* path=SDL_GetPrefPath("Eagler","th11-mp");
            if(!path)return 1;
            config.save=fs::u8path(path);
            SDL_free(path);
        }
        if(room_json.empty())return run(nullptr);
        const auto launch=launcher_room(runtime);
        return run(&launch);
    }
    catch(const std::exception& error){std::fprintf(stderr,"%s\n",error.what());return 1;}
}
}

std::string th11::sdl_host_path(const char* path){
    const std::string_view name(path);
    if(name.empty()||name.front()!='/')return path;
    const auto& config=desktop::options();
    if(name=="/th11.dat"&&!config.archive.empty())return config.archive.u8string();
    constexpr std::string_view music="/music/";
    if(!config.music_dir.empty()&&name.substr(0,music.size())==music)
        return (config.music_dir/std::filesystem::u8path(name.substr(music.size()))).u8string();
    constexpr std::string_view language="/thcrap/th11/";
    if(!config.language.empty()&&name.substr(0,language.size())==language)
        return (config.language/std::filesystem::u8path(name.substr(language.size()))).u8string();
    if(name=="/save")return config.save.u8string();
    constexpr std::string_view prefix="/save/";
    if(name.substr(0,prefix.size())==prefix)
        return (config.save/std::filesystem::u8path(name.substr(prefix.size()))).u8string();
    return (config.content/std::filesystem::u8path(name.substr(1))).u8string();
}
int main(int argc,char** argv){return th11::desktop::startup(argc,argv);}
