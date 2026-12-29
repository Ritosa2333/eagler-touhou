#include <eagler/io/OutputPath.hpp>
#include "Host.hpp"
#include "../web/cpp/sdl/HostPaths.hpp"
#include <SDL3/SDL.h>
#include <SDL3/SDL_main.h>
#ifdef EAGLER_NATIVE_TOUCH
#include <eagler/input/NativeTouch.hpp>
#endif
#include <charconv>
#include <cstdio>
#include <cstring>
#include <string_view>

namespace th11::desktop {
namespace {
namespace fs=std::filesystem;
Options config;

void usage(){
    std::puts("th11 --content DIRECTORY [--save DIRECTORY] [--no-music] [--no-vsync] [--always-hitbox]\n"
              "     [(--replay FILE [--stage 1..7] | --demo 0..3) [--paced] [--logic-only] [--frame-times FILE]]\n"
              "     [--limit-presentation-to-60] [--no-thprac] [--thprac-locale chs|en|ja]\n"
              "     [--archive FILE] [--language-pack DIRECTORY] [--music-dir DIRECTORY]"
#ifdef EAGLER_NATIVE_TOUCH
              " [--touch-config FILE]"
#endif
    );
}

bool parse(int argc,char** argv){
    for(int i=1;i<argc;++i){
        const std::string_view name=argv[i];
#ifdef __ANDROID__
        if(name=="--adaptive-pacing"){config.adaptive=true;continue;}
#endif
        if(name=="--no-vsync"){config.no_vsync=true;continue;}
        if(name=="--logic-only"){config.logic_only=true;continue;}
        if(name=="--always-hitbox"){config.always_hitbox=true;continue;}
        if(name=="--no-music"){config.music=false;continue;}
        if(name=="--paced"){config.pace_replay=true;continue;}
        if(name=="--no-thprac"){config.practice=false;continue;}
        if(name=="--limit-presentation-to-60"){config.limit=true;continue;}
        if(i+1>=argc)return false;
        const std::string_view value=argv[++i];
        if(name=="--content")config.content=fs::u8path(value);
        else if(name=="--save")config.save=fs::u8path(value);
        else if(name=="--archive")config.archive=fs::u8path(value);
        else if(name=="--music-dir")config.music_dir=fs::u8path(value);
        else if(name=="--language-pack")config.language=fs::u8path(value);
        else if(name=="--touch-config")config.touch_config=fs::u8path(value);
        else if(name=="--replay")config.replay=fs::u8path(value);
        else if(name=="--frame-times")config.frame_times=fs::u8path(value);
        else if(name=="--demo"&&value.size()==1&&value[0]>='0'&&value[0]<='3')config.demo=value[0]-'0';
        else if(name=="--stage"){
            const auto end=value.data()+value.size();
            const auto number=std::from_chars(value.data(),end,config.stage);
            if(number.ec!=std::errc{}||number.ptr!=end||config.stage<1||config.stage>7)return false;
        }else if(name=="--thprac-locale"&&(value=="chs"||value=="en"||value=="ja"))
            config.locale=value=="ja"?2:value=="en"?1:0;
        else return false;
    }
    if(!config.valid_output()){
        std::fputs("Frame-time output refers to an input file\n",stderr);
        return false;
    }
    return !config.content.empty()&&(config.demo<0||config.replay.empty())&&
        (!config.stage||!config.replay.empty())&&(config.playback()||(!config.pace_replay&&!config.logic_only&&config.frame_times.empty()));
}
}

bool Options::valid_output() const {
    if(frame_times.empty())return true;
    return !eagler::io::OutputAliasesInput(frame_times,{
        replay, touch_config, archive.empty()?content/"th11.dat":archive,
        content/"msgothic.ttc", content/"fonts/msgothic.ttc", content/"unifont.otf",
        content/"fonts/codepages.bin", content/"fonts/cp932.bin"});
}

const Options& options(){return config;}
void write_practice_csv(const char* data){
    const auto path=(config.save/"APS.csv").u8string();
    if(!SDL_SaveFile(path.c_str(),data,std::strlen(data)))SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"%s",SDL_GetError());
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

int main(int argc,char** argv){
    using namespace th11::desktop;
    if(argc==2&&std::string_view(argv[1])=="--help"){usage();return 0;}
#ifdef __SWITCH__
    config.content="sdmc:/switch/th11";
    if(argc>0&&argv[0]){
        const auto directory=fs::u8path(argv[0]).parent_path();
        if(!directory.empty()&&SDL_GetPathInfo((directory/"th11.dat").u8string().c_str(),nullptr))
            config.content=directory;
    }
#endif
    if(!parse(argc,argv)){usage();return 2;}
#ifdef __SWITCH__
    if(config.save.empty())config.save=config.content/"save";
#endif
#ifndef EAGLER_NATIVE_TOUCH
    if(!config.touch_config.empty()){
        std::fputs("This host does not use a native touch profile\n",stderr);
        return 2;
    }
#endif
    if(config.save.empty()){
        char* path=SDL_GetPrefPath("Eagler","th11");
        if(!path)return 1;
        config.save=std::filesystem::u8path(path);
        SDL_free(path);
    }
    if(!SDL_CreateDirectory((config.save/"replay").u8string().c_str())){
        SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot create a save directory: %s",SDL_GetError());
        return 1;
    }
    return run();
}
