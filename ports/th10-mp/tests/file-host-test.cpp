#define SDL_MAIN_HANDLED
#include <SDL3/SDL.h>
#include <SDL3/SDL_main.h>
#include "game/Types.hpp"
#include <cassert>
#include <filesystem>
#include <fstream>
#include <iterator>
#include <string>

namespace {std::string root;}
namespace th10 {
std::string sdl_host_path(const char* path){
    const std::string name=path,prefix="/savesth10-multiplayer/";
    assert(name.compare(0,prefix.size(),prefix)==0);
    return root+"/"+name.substr(prefix.size());
}
namespace desktop {std::string replay_source(const std::string&){return {};}}
}
extern "C" SDL_IOStream* th10_music_stream(){return nullptr;}
extern "C" th10::u32 browser_replace(const char*,const th10::u8*,th10::u32);

int run(int argc,char** argv){
    // UTF-8 bytes keep this path independent of the compiler's execution encoding.
    assert(argc==2);root=std::string(argv[1])+"/\xe5\x8e\x9f\xe7\x94\x9f \xe5\xad\x98\xe6\xa1\xa3";
    const char* name="replay/\xe8\xb7\xa8\xe5\xb9\xb3\xe5\x8f\xb0.rpy";
    const auto target=std::filesystem::u8path(root+"/jp/"+name);
    const auto replace=[&](const std::string& text){return browser_replace(name,reinterpret_cast<const th10::u8*>(text.data()),static_cast<th10::u32>(text.size()));};
    const auto read=[&](){std::ifstream input(target,std::ios::binary);assert(input);return std::string(std::istreambuf_iterator<char>(input),{});};
    assert(replace("first complete recording")==1);
    assert(read()=="first complete recording");
    assert(replace("replacement")==1);
    assert(read()=="replacement");
    const th10::u8 invalid[]{1};
    assert(browser_replace("../escape",invalid,1)==0);
    assert(browser_replace("replay/nested/file.rpy",invalid,1)==0);
    assert(browser_replace(name,invalid,0)==0);
    assert(read()=="replacement");
    auto pending=target;pending+=".pending";
    assert(!std::filesystem::exists(pending));
    assert(std::filesystem::remove(target));
    for(auto directory=target.parent_path();directory!=std::filesystem::u8path(argv[1]);directory=directory.parent_path())
        assert(std::filesystem::remove(directory));
    assert(std::filesystem::remove(std::filesystem::u8path(argv[1])));
    SDL_Quit();return 0;
}
int main(int argc,char** argv){return SDL_RunApp(argc,argv,run,nullptr);}
