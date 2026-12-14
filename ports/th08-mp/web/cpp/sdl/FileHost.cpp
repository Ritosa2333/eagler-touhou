#include <eagler/wasm/Export.hpp>
#ifdef TH_NATIVE_PLATFORM
#include "PlatformHost.hpp"
#include "../platform/PlatformDevices.hpp"
#include <SDL3/SDL.h>
#include <cstdarg>
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif
#include <ctime>
#include <cctype>
#define STB_IMAGE_IMPLEMENTATION
#define STBI_NO_STDIO
#include "../../../portable/sdl/third_party/stb_image.h"
#ifdef __EMSCRIPTEN__
EM_JS(void, th08_save_changed, (), { if(Module['runtimeFileChanged'])Module['runtimeFileChanged'](); });
EM_JS(void, th08_replay_error, (), { if(Module['runtimeNotice'])Module['runtimeNotice']('无法读取这份永夜抄录像。'); });
#else
void th08_save_changed(){}
void th08_replay_error(){SDL_LogError(SDL_LOG_CATEGORY_APPLICATION, "Cannot read th08 replay");}
#endif
namespace th08 {
namespace {
u32 eagler_music_source=1;
#if defined(TH_ENABLE_MULTIPLAYER_GAMEPLAY) && defined(TH_ENABLE_NETPLAY)
constexpr bool multiplayer_storage_build=true;
std::string save_root="/savesth08-multiplayer";
#else
constexpr bool multiplayer_storage_build=false;
std::string save_root="/savesth08";
#endif
}
extern "C" u32 sdl_music_source_mode(){return eagler_music_source;}
extern "C" EAGLER_WASM_EXPORT("sdl_music_source") void sdl_music_source(u32 mode){eagler_music_source=mode==2?2:1;}
extern "C" EAGLER_WASM_EXPORT("sdl_files_variant") u32 sdl_files_variant(u32 multiplayer){
    if(multiplayer>1||(multiplayer!=0)!=multiplayer_storage_build)return 0;
    save_root=multiplayer?"/savesth08-multiplayer":"/savesth08";return 1;
}
namespace {
struct ArchiveFile final:ArchiveSource {
    SDL_IOStream* file=SDL_IOFromFile(sdl_host_path("/game/th08.dat").c_str(),"rb");
    ~ArchiveFile(){if(file)SDL_CloseIO(file);}
    u32 size()const override{const auto n=file?SDL_GetIOSize(file):-1;return n>0&&n<=128*1024*1024?u32(n):0;}
    bool read(u32 offset,u8* bytes,u32 count)override{return file&&SDL_SeekIO(file,offset,SDL_IO_SEEK_SET)==offset&&SDL_ReadIO(file,bytes,count)==count;}
};
bool save_name(const std::string& name){
    if(name=="score.dat"||name=="th08.cfg")return true;
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    if(name.rfind("replay/th8_",0)||name.size()<18||name.size()>22||name.substr(name.size()-5)!=".rpyx")return false;
    const auto id=name.substr(11,name.size()-16);if(id.size()!=2&&(id.size()!=6||id.substr(0,2)!="ud"))return false;
#else
    if(name.rfind("replay/th8_",0)||name.size()<16||name.size()>24||name.substr(name.size()-4)!=".rpy")return false;
    const auto id=name.substr(11,name.size()-15);if(id.size()!=2&&(id.size()!=6||id.substr(0,2)!="ud"))return false;
#endif
    for(char c:id)if(!std::isalnum(static_cast<unsigned char>(c)))return false;return true;
}
}
bool RuntimeHost::ReadFile(const char* name,std::vector<u8>& result){size_t size=0;auto* p=SDL_LoadFile(sdl_host_path(name).c_str(),&size);if(!p)return false;result.assign(static_cast<u8*>(p),static_cast<u8*>(p)+size);SDL_free(p);return true;}
void RuntimeHost::Log(const char* format,...){
    va_list args;va_start(args,format);
    SDL_LogMessageV(SDL_LOG_CATEGORY_APPLICATION,SDL_LOG_PRIORITY_INFO,format,args);
    va_end(args);
}
bool sdl_load_assets(BrowserRuntime& r){
    if(!r.mount_archive(std::make_unique<ArchiveFile>())||!r.native_fonts())return false;
    // OGG replaces the PCM archive, but the original configuration reader
    // still uses this format marker to select its WAV-shaped music owner.
    const u32 music_header[]{fourcc('Z','W','A','V'),1,0x800,0};
    if(!r.put("thbgm.dat",reinterpret_cast<const u8*>(music_header),sizeof(music_header)))return false;
    struct SaveScan {BrowserRuntime& runtime; const char* prefix;};
    for(const char* prefix:{"","replay/"}) {
        SaveScan scan{r,prefix};
        const auto directory=sdl_host_path((save_root+"/"+prefix).c_str());
        SDL_EnumerateDirectory(directory.c_str(),[](void* context,const char* directory,const char* filename){
            auto& scan=*static_cast<SaveScan*>(context);
            const auto name=std::string(scan.prefix)+filename;
            if(!save_name(name))return SDL_ENUM_CONTINUE;
            size_t size=0;
            void* bytes=SDL_LoadFile((std::string(directory)+filename).c_str(),&size);
            if(bytes&&size<=128*1024*1024)scan.runtime.put(name.c_str(),static_cast<u8*>(bytes),u32(size));
            SDL_free(bytes);
            return SDL_ENUM_CONTINUE;
        },&scan);
    }
    GameConfiguration configuration;const auto config=r.read("th08.cfg"),wave=r.read_prefix("thbgm.dat",16);
    if(!load_configuration(configuration,config.data(),config.size(),wave.empty()?nullptr:wave.data(),wave.size()))return false;
    r.app.library.force_16bit=configuration.options&4;return true;
}
bool sdl_prepare_asset(BrowserRuntime& r,u32 index){
    if(index>=r.resources().size())return false;const auto& name=r.resources()[index].name;const auto& bytes=r.file(name.c_str());
    if(bytes.empty()&&r.resources()[index].size)return false;
    const auto dot=name.rfind('.');const auto ext=dot==std::string::npos?"":name.substr(dot);
    // Endings are not expanded into dozens of RGBA images at startup. Their
    // compressed source stays available and is decoded when the scene needs it.
    if(name=="title00.png"||name=="select00.png"||name=="music.jpg"||name=="th08logo.jpg")return sdl_decode_image(r,name.c_str(),bytes);
    if(name=="title01.anm"||name=="resulttext.anm"||name=="result00.anm"||name=="music00.anm")return r.app.library.preload(bytes.data(),bytes.size());
    return true;
}
bool sdl_decode_image(BrowserRuntime& r,const char* name,const std::vector<u8>& bytes){int width=0,height=0,channels=0;auto* rgba=stbi_load_from_memory(bytes.data(),bytes.size(),&width,&height,&channels,4);if(!rgba)return false;
    const bool result=r.put_image(name,width,height,rgba,u32(width)*height*4);stbi_image_free(rgba);return result;}
bool sdl_decode_rgba(const u8* bytes,u32 size,u32& width,u32& height,std::vector<u8>& rgba){if(!bytes||!size)return false;int w=0,h=0,channels=0;auto* pixels=stbi_load_from_memory(bytes,int(size),&w,&h,&channels,4);if(!pixels)return false;
    width=u32(w);height=u32(h);rgba.assign(pixels,pixels+size_t(w)*h*4);stbi_image_free(pixels);return true;}
struct SDLFiles final:FileDevice {
 bool save(const char* path,const u8* bytes,u32 size)override{const auto name=BrowserRuntime::path(path);if(!save_name(name))return false;
    auto* stream=SDL_IOFromFile(sdl_host_path((save_root+"/"+name).c_str()).c_str(),"wb");if(!stream)return false;
    const auto written=SDL_WriteIO(stream,bytes,size);const bool closed=SDL_CloseIO(stream);if(written!=size||!closed)return false;th08_save_changed();return true;}
 void calendar(char* date,char* stamp)override{const auto now=std::time(nullptr);const auto* local=std::localtime(&now);if(!local)return;std::strftime(date,6,"%m/%d",local);std::strftime(stamp,20,"%y/%m/%d %H:%M:%S",local);}
 u32 milliseconds()override{return sdl_game_time();}u16 supplemental_input()override{return 0;}
 void replay_error()override{th08_replay_error();}
};
FileDevice& file_device(){static SDLFiles files;return files;}

}
#endif
