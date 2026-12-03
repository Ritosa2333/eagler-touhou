#include <SDL3/SDL.h>
#include "HostPaths.hpp"
#include "../game/RuntimeHost.hpp"
#include <cstdarg>
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#else
#include "Host.hpp"
#ifdef _WIN32
#include <filesystem>
#include <windows.h>
#endif
#endif
#include <algorithm>
#include <cstring>
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
#include <cstdio>
#endif
#include <map>
#include <set>
#include <string>
#include <vector>
#define STB_IMAGE_IMPLEMENTATION
#define STBI_NO_STDIO
#include "../../../portable/sdl/third_party/stb_image.h"
#include "../game/Types.hpp"
using th10::u32;using th10::i32;using th10::u8;
extern "C" SDL_IOStream* th10_music_stream();
#ifdef __EMSCRIPTEN__
EM_JS(void, browser_save_changed, (), { Module['runtimeFileChanged']?.(); });
#else
void browser_save_changed(){}
#endif
namespace {
#if defined(TH_ENABLE_MULTIPLAYER_GAMEPLAY) && defined(TH_ENABLE_NETPLAY)
constexpr bool multiplayer_storage_build=true;
bool multiplayer_storage_runtime=true;
std::string save_root="/savesth10-multiplayer/jp";
#else
constexpr bool multiplayer_storage_build=false;
bool multiplayer_storage_runtime=false;
std::string save_root="/savesth10/jp";
#endif
u32 next=1;
std::map<u32,SDL_IOStream*> handles;
std::set<u32> writers;
std::string normalize(const char* value){
    if(!value||!*value)return {};
    std::string out,part;auto flush=[&](){if(part=="..")return false;if(!part.empty()&&part!="."){if(!out.empty())out+='/';out+=part;}part.clear();return true;};
    for(const auto* p=value;*p;p++){char c=*p;if(c==':')return {};if(c=='/'||c=='\\'){if(!flush())return {};}else part+=c>='A'&&c<='Z'?char(c+32):c;}
    if(!flush())return {};return out;
}
void parents(const std::string& path){
    const auto end=path.rfind('/');
    if(end!=std::string::npos&&end>0)SDL_CreateDirectory(th10::sdl_host_path(path.substr(0,end).c_str()).c_str());
}
bool match(const char* pat,const char* s){
    if(std::strcmp(pat,"*.*")==0)pat="*";
    const char* star=nullptr;const char* retry=nullptr;
    while(*s){if(*pat=='?'||*pat==*s){++pat;++s;}else if(*pat=='*'){star=pat++;retry=s;}else if(star){pat=star+1;s=++retry;}else return false;}
    while(*pat=='*')++pat;return !*pat;
}
}
extern "C" {
__attribute__((export_name("sdl_files_variant"))) u32 sdl_files_variant(u32 multiplayer){
    if(multiplayer>1||(multiplayer!=0)!=multiplayer_storage_build)return 0;
    multiplayer_storage_runtime=multiplayer!=0;
    save_root=multiplayer_storage_runtime?"/savesth10-multiplayer/jp":"/savesth10/jp";
    return 1;
}
__attribute__((export_name("sdl_file_open"))) u32 browser_open(const char* raw,u32 write){const auto name=normalize(raw);if(name.empty())return ~0u;SDL_IOStream* f=nullptr;
    if(write){const auto path=save_root+"/"+name;parents(path);f=SDL_IOFromFile(th10::sdl_host_path(path.c_str()).c_str(),"wb");}
    else if(name=="thbgm.dat")f=th10_music_stream();
    else {
#ifndef __EMSCRIPTEN__
        const auto replay=th10::desktop::replay_source(name);
        if(!replay.empty())f=SDL_IOFromFile(replay.c_str(),"rb");
        else
#endif
        {
            f=SDL_IOFromFile(th10::sdl_host_path((save_root+"/"+name).c_str()).c_str(),"rb");
            if(!f)f=SDL_IOFromFile(th10::sdl_host_path(("/game/"+name).c_str()).c_str(),"rb");
        }
    }
    if(!f)return ~0u;const auto id=next++;handles[id]=f;if(write)writers.insert(id);return id;
}
__attribute__((export_name("sdl_file_close"))) void browser_close(u32 id){auto it=handles.find(id);if(it!=handles.end()){SDL_CloseIO(it->second);handles.erase(it);if(writers.erase(id))browser_save_changed();}}
u32 browser_size(u32 id){auto it=handles.find(id);return it==handles.end()?~0u:u32(SDL_GetIOSize(it->second));}
__attribute__((export_name("sdl_file_seek"))) u32 browser_seek(u32 id,i32 offset,u32 origin){auto it=handles.find(id);return it==handles.end()||origin>2?~0u:u32(SDL_SeekIO(it->second,offset,static_cast<SDL_IOWhence>(origin)));}
__attribute__((export_name("sdl_file_read"))) u32 browser_read(u32 id,u8* out,u32 size){auto it=handles.find(id);return it==handles.end()?0:SDL_ReadIO(it->second,out,size);}
u32 browser_write(u32 id,const u8* in,u32 size){auto it=handles.find(id);return it==handles.end()?0:SDL_WriteIO(it->second,in,size);}
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
u32 browser_replace(const char* raw,const u8* bytes,u32 size){
    const auto name=normalize(raw);
    if(!bytes||!size||size>16u*1024u*1024u||name.compare(0,7,"replay/")!=0||
       name.find('/',7)!=std::string::npos)return 0;
    const auto path=save_root+"/"+name;parents(path);
    const auto target=th10::sdl_host_path(path.c_str()),temporary=target+".pending";
    auto* stream=SDL_IOFromFile(temporary.c_str(),"wb");if(!stream)return 0;
    const bool written=SDL_WriteIO(stream,bytes,size)==size;
    const bool closed=SDL_CloseIO(stream);
    if(written&&closed){
#ifdef _WIN32
        const bool replaced=MoveFileExW(std::filesystem::u8path(temporary).c_str(),
            std::filesystem::u8path(target).c_str(),MOVEFILE_REPLACE_EXISTING|MOVEFILE_WRITE_THROUGH)!=0;
#else
        const bool replaced=std::rename(temporary.c_str(),target.c_str())==0;
#endif
        if(replaced){browser_save_changed();return 1;}
    }
    SDL_RemovePath(temporary.c_str());
    return 0;
}
#endif
u32 browser_list(const char* directory,const char* pattern,u32 index,char* out,u32 capacity){
    const auto dir=normalize(directory);std::vector<std::string> names;
    struct Scan {const char* pattern;std::vector<std::string>& names;};
    Scan scan{pattern,names};
    for(const auto& root:{std::string("/game"),save_root}){
        const auto path=th10::sdl_host_path((root+"/"+dir).c_str());
        SDL_EnumerateDirectory(path.c_str(),[](void* data,const char* parent,const char* name){
            auto& scan=*static_cast<Scan*>(data);
            SDL_PathInfo info{};
            if(match(scan.pattern,name)&&SDL_GetPathInfo((std::string(parent)+name).c_str(),&info)&&info.type==SDL_PATHTYPE_FILE)
                scan.names.emplace_back(name);
            return SDL_ENUM_CONTINUE;
        },&scan);
    }
    std::sort(names.begin(),names.end());names.erase(std::unique(names.begin(),names.end()),names.end());
    if(index>=names.size()||names[index].size()+1>capacity)return 0;std::memcpy(out,names[index].c_str(),names[index].size()+1);return 1;
}
__attribute__((export_name("sdl_files_root"))) void sdl_files_root(u32 chinese){
    const auto base=multiplayer_storage_runtime?"/savesth10-multiplayer":"/savesth10";
    save_root=std::string(base)+(chinese?"/chs":"/jp");parents(save_root+"/replay/");
}
__attribute__((export_name("sdl_file_handles"))) u32 sdl_file_handles(){return handles.size();}
}
namespace th10 {
// Raw virtual files bypass archive bookkeeping and keep host path mapping.
bool RuntimeHost::ReadFile(const char* path,std::vector<u8>& out){
    if(!path||!*path)return false;
    std::size_t size=0;void* bytes=SDL_LoadFile(sdl_host_path(path).c_str(),&size);
    if(!bytes)return false;
    out.assign(static_cast<u8*>(bytes),static_cast<u8*>(bytes)+size);
    SDL_free(bytes);return true;
}
void RuntimeHost::Log(const char* format,...){
    va_list args;va_start(args,format);
    SDL_LogMessageV(SDL_LOG_CATEGORY_APPLICATION,SDL_LOG_PRIORITY_INFO,format,args);
    va_end(args);
}
// Decodes a thcrap texture-override PNG into tightly packed RGBA8. The ANM
// compositor re-encodes it to the surface's format, mirroring th08's port.
bool sdl_decode_rgba(const u8* bytes,u32 size,u32& width,u32& height,std::vector<u8>& rgba){
    if(!bytes||!size)return false;int w=0,h=0,channels=0;
    auto* pixels=stbi_load_from_memory(bytes,int(size),&w,&h,&channels,4);
    if(!pixels)return false;width=static_cast<u32>(w);height=static_cast<u32>(h);
    rgba.assign(pixels,pixels+static_cast<std::size_t>(w)*static_cast<std::size_t>(h)*4);
    stbi_image_free(pixels);return true;
}
}
