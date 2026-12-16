// Real host::locate_data scan, without SDL_Init, assets or a window.
#include "Platform.hpp"
#include <SDL3/SDL.h>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <filesystem>
#include <string>
#include <vector>
namespace {
using namespace th12host;
namespace fs=std::filesystem;
void require(bool ok,const char* what){if(!ok){std::fprintf(stderr,"locate_data mismatch: %s\n",what);std::exit(1);}}
void environment(const char* name,const char* value){
    const bool ok=value?SDL_SetEnvironmentVariable(SDL_GetEnvironment(),name,value,true):SDL_UnsetEnvironmentVariable(SDL_GetEnvironment(),name);
    require(ok,SDL_GetError());
}
std::string run(const std::vector<std::string>& args){
    std::vector<char*> argv{const_cast<char*>("touhou12")};
    for(const auto& arg:args)argv.push_back(const_cast<char*>(arg.c_str()));
    argv.push_back(nullptr);
    host::locate_data(int(argv.size())-1,argv.data());
    const auto data=host::paths().data;
    return data;
}
}
int main(){
    const auto root=fs::temp_directory_path()/("th12-locate-data-"+std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()));
    struct Cleanup{fs::path root;~Cleanup(){std::error_code ec;fs::remove_all(root,ec);}} cleanup{root};
    for(const auto* dir:{"data","2","save"})fs::create_directories(root/dir);
    for(const auto* dir:{"data","2"}){std::FILE* file=std::fopen((root/dir/"th12.dat").string().c_str(),"wb");require(file!=nullptr,"fixture");std::fputs("dat",file);std::fclose(file);}
    fs::current_path(root);
    environment("XDG_DATA_HOME",root.string().c_str());
    environment("TH12_DATA_ROOT",nullptr);
    const std::string base=SDL_GetBasePath()?SDL_GetBasePath():"";
    const auto fallback=[&]{return base.empty()?std::string("."):base;};

    require(run({"--render-scale","2","--data-dir","data"})=="data","--render-scale value became the data directory");
    require(run({"2"})=="2","positional data directory");
    require(run({"--data-dir","missing","--content","data"})=="data","later candidate with th12.dat");
    require(run({"--content","data","--save-dir","save"})=="data","--content");
    require(host::paths().save=="save"&&host::exists("save"),"--save-dir");
    for(const auto* option:{"--render-scale","--touch-config","--thprac-locale","--replay","--stage","--frame-times"}){
        require(run({option,"2"})==fallback(),option);
        require(run({option})==fallback(),option);
    }
    require(run({})==fallback(),"no arguments");
    require(host::paths().save.find("EaglerTouhou")!=std::string::npos&&host::exists(host::paths().save),"default save directory");
    require(run({"--music-dir","music","--language-pack","lang","--archive","arc"})==fallback(),"value-taking options");
    require(host::paths().music=="music"&&host::paths().language=="lang"&&host::paths().archive=="arc","stored option values");
    environment("TH12_DATA_ROOT","data");
    require(run({"--render-scale","2"})=="data","TH12_DATA_ROOT");
    require(run({"--data-dir","2"})=="2","explicit directory before TH12_DATA_ROOT");
    environment("TH12_DATA_ROOT",nullptr);
    std::puts("locate_data: option values stay out of the data scan");
    return 0;
}
