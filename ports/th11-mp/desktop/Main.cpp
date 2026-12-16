#include <eagler/io/OutputPath.hpp>
#include <eagler/io/NativeRuntime.hpp>
#include <eagler/netplay/RoomHost.hpp>
#include "Host.hpp"
#include "../web/cpp/sdl/HostPaths.hpp"
#include "../web/cpp/multiplayer/SessionSetup.hpp"

#include <SDL3/SDL.h>
// Let SDL decode the Windows command line to UTF-8 before fs::u8path.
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

void usage(){
    std::puts("th11-mp --room-generation\n"
              "th11-mp --content DIRECTORY [--save DIRECTORY] [--launcher-room | --room FILE | --replay FILE [--uncapped] [--logic-only]]\n"
              "        [--no-music] [--no-vsync] [--always-hitbox] [--limit-presentation-to-60] [--frame-times FILE] [--archive FILE] [--language-pack DIRECTORY] [--music-dir DIRECTORY]");
}

bool parse(int argc,char** argv,bool& launcher){
    for(int i=1;i<argc;++i){
        const std::string_view name=argv[i];
        if(name=="--launcher-room"){
            if(launcher)return false;
            launcher=true;
            continue;
        }
        if(name=="--no-vsync"){config.no_vsync=true;continue;}
        if(name=="--logic-only"){config.logic_only=true;continue;}
        if(name=="--always-hitbox"){config.always_hitbox=true;continue;}
        if(name=="--no-music"){config.music=false;continue;}
        if(name=="--uncapped"){config.uncapped=true;continue;}
        if(name=="--limit-presentation-to-60"){config.limit=true;continue;}
        if(i+1>=argc)return false;
        const auto path=fs::u8path(argv[++i]);
        if(name=="--content")config.content=path;
        else if(name=="--save")config.save=path;
        else if(name=="--room"&&!path.empty()&&config.room.empty())config.room=path;
        else if(name=="--archive")config.archive=path;
        else if(name=="--music-dir")config.music_dir=path;
        else if(name=="--language-pack")config.language=path;
        else if(name=="--replay"&&!path.empty()&&config.replay.empty())config.replay=path;
        else if(name=="--frame-times")config.frame_times=path;
        else return false;
    }
    if(eagler::io::OutputAliasesInput(config.frame_times,
                                    {config.replay, config.room, config.archive})){
        std::fputs("Frame-time output refers to an input file\n",stderr);
        return false;
    }
    return !config.content.empty()&&(config.room.empty()||config.replay.empty())&&
        (!launcher||(config.room.empty()&&config.replay.empty()))&&
        (!(config.uncapped||config.logic_only)||!config.replay.empty());
}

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

int startup(int argc,char** argv){
    std::setvbuf(stdout,nullptr,_IONBF,0);
    if(argc==2&&std::string_view(argv[1])=="--help"){usage();return 0;}
    const bool generation=argc==2&&std::string_view(argv[1])=="--room-generation";
    bool launcher=false;
    try{
        if(!generation&&!parse(argc,argv,launcher)){usage();return 2;}
        const auto runtime=eagler::io::ReadDesktopNativeRuntime("th11mp",EAGLER_NATIVE_TARGET);
        if(generation)return std::puts(runtime.runtimeGeneration.c_str())<0?1:0;
        if(runtime.OutputAliases(config.frame_times))throw std::runtime_error("Frame-time output refers to a Runtime input");
        config.build=runtime.build;
        Room launch;
        if(launcher)launch=parse_launcher_room(eagler::netplay::RoomHost::ReadLaunch(),runtime);
        if(config.save.empty()){
            char* path=SDL_GetPrefPath("Eagler","th11-mp");
            if(!path)return 1;
            config.save=fs::u8path(path);
            SDL_free(path);
        }
        return run(launcher?&launch:nullptr);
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
